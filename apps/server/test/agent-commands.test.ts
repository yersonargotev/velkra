import { describe, expect, test } from "bun:test";

import {
  listExpenses,
  recordCashMovement,
  recordExpense,
} from "@velkra/core/cash";
import {
  createCategory,
  createProduct,
  listProducts,
  productSearch,
} from "@velkra/core/catalog";
import { activityHistory } from "@velkra/core/oversight";
import {
  listPayables,
  recordPurchase,
  recordSupplier,
} from "@velkra/core/purchasing";
import { periodReport } from "@velkra/core/reports";
import { listStock, recordStockCount } from "@velkra/core/stock";

import { connected, mcpClient } from "./agent-login";
import type { InProcessApi } from "./support";

/** Every read agents reach, by the name both MCP and REST answer to. */
const READS = [
  "reports_period",
  "reports_payables",
  "reports_layaways",
  "reports_pending_deliveries",
  "reports_stock",
  "reports_daily_closes",
  "catalog_list_products",
  "catalog_list_categories",
  "stock_list",
  "stock_list_counts",
  "stock_counting_progress",
  "purchasing_list_suppliers",
  "purchasing_list_purchases",
  "purchasing_list_payables",
  "purchasing_list_supplier_payments",
  "purchasing_list_supplier_advances",
  "cash_list_expenses",
  "cash_list_cash_movements",
  "cash_list_transfer_accounts",
  "cash_list_expense_categories",
  "oversight_review_list",
  "oversight_activity_history",
];

/** The input each read needs, beyond none. */
const INPUTS: Record<string, Record<string, unknown>> = {
  reports_period: { from: "2026-12-01", to: "2026-12-15" },
};

/**
 * Claude Code connected to a Store whose Administrator, Marta, has recorded
 * on her phone a Category, a Product in it, a Supplier and a Purchase from
 * them, a Stock Count, an Expense, and an Owner Withdrawal.
 */
async function busyStore() {
  const setup = await connected();
  const { api, martaOnA } = setup;
  const ports = api.ports;
  const category = await createCategory(ports, martaOnA, {
    name: "Salas",
    attributes: [],
    serializedByDefault: false,
  });
  if (!category.ok) throw new Error(category.error.kind);
  const sofa = await createProduct(ports, martaOnA, {
    name: "Sofá 3 puestos",
    brand: "Muebles Andes",
    reference: "S3",
    color: "Gris",
    categoryId: category.category.id,
    attributes: [],
    photo: null,
    serialized: null,
    referencePrice: 1_200_000,
  });
  if (!sofa.ok) throw new Error(sofa.error.kind);
  const supplier = await recordSupplier(ports, martaOnA, {
    name: "Muebles Andes",
    phone: "310 555 1234",
    nit: "",
    notes: "",
  });
  if (!supplier.ok) throw new Error(supplier.error.kind);
  const purchase = await recordPurchase(ports, martaOnA, {
    supplierId: supplier.supplier.id,
    dueDate: "2026-12-30",
    lines: [
      { product: { id: sofa.product.id }, quantity: 2, unitCost: 700_000 },
    ],
  });
  if (!purchase.ok) throw new Error(purchase.error.kind);
  // Counted after the Purchase was received.
  api.clock.advanceMinutes(1);
  const count = await recordStockCount(ports, martaOnA, {
    lines: [
      { productId: sofa.product.id, counted: 3, notedAt: ports.clock.now() },
    ],
  });
  if (!count.ok) throw new Error(count.error.kind);
  const expense = await recordExpense(ports, martaOnA, {
    expenseCategoryId: "starting-servicios",
    amount: 85_000,
    description: "Recibo de luz",
    paidWith: "cash",
  });
  if (!expense.ok) throw new Error(expense.error.kind);
  const withdrawal = await recordCashMovement(ports, martaOnA, {
    kind: "ownerWithdrawal",
    amount: 200_000,
    paidWith: "cash",
    description: "",
    evidencePhoto: null,
  });
  if (!withdrawal.ok) throw new Error(withdrawal.error.kind);
  return { ...setup, client: await mcpClient(api, setup.tokens.access_token) };
}

/** A command over REST, with the agent's access token. */
async function rest(
  api: InProcessApi,
  accessToken: string | null,
  name: string,
  input?: unknown,
) {
  const response = await api.fetch(`/api/${name}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
    },
    ...(input === undefined ? {} : { body: JSON.stringify(input) }),
  });
  const text = await response.text();
  return {
    status: response.status,
    // An OAuth challenge has no body.
    body: (text ? JSON.parse(text) : null) as Record<string, unknown> | null,
    challenge: response.headers.get("www-authenticate"),
  };
}

/** A value as JSON carries it: dates as strings. */
function asJson(value: unknown) {
  return JSON.parse(JSON.stringify(value));
}

describe("every back-office read is reachable over MCP and REST by the same name", () => {
  test("MCP lists every read as read-only, with the schema REST validates", async () => {
    const { client } = await busyStore();

    const { tools: all } = await client.listTools();

    const tools = all.filter(({ annotations }) => annotations?.readOnlyHint);
    expect(tools.map(({ name }) => name)).toEqual(READS);
    // Every other tool is one of the catalog's, Stock's, or purchasing's writes.
    expect(
      all
        .filter(({ annotations }) => !annotations?.readOnlyHint)
        .every(({ name }) =>
          /^catalog_(create|edit|set|deactivate)_|^stock_(record_count|confirm_count|discard_count_line|adjust)$|^purchasing_(record_purchase|complete_costs|record_supplier|edit_supplier|record_supplier_payment|apply_supplier_advance|record_supplier_return|void_purchase)$/.test(
            name,
          ),
        ),
    ).toBe(true);
    for (const tool of tools) {
      expect(tool.annotations).toEqual({ readOnlyHint: true });
      expect(tool.inputSchema).toMatchObject({
        type: "object",
        additionalProperties: false,
      });
    }
    expect(
      tools.find(({ name }) => name === "reports_period")?.inputSchema,
    ).toMatchObject({
      properties: {
        from: { type: "string", pattern: expect.any(String) },
        to: { type: "string", pattern: expect.any(String) },
      },
      required: ["from", "to"],
    });
  });

  test("each read answers the same over MCP as over REST", async () => {
    const { api, client, tokens } = await busyStore();

    const answers = await Promise.all(
      READS.map(async (name) => {
        const input = INPUTS[name] ?? {};
        return {
          name,
          overMcp: await client.callTool({ name, arguments: input }),
          overRest: await rest(api, tokens.access_token, name, input),
        };
      }),
    );

    for (const { name, overMcp, overRest } of answers) {
      expect({ name, isError: overMcp.isError }).toEqual({
        name,
        isError: undefined,
      });
      expect({ name, status: overRest.status }).toEqual({ name, status: 200 });
      expect(overMcp.structuredContent).toEqual(overRest.body);
      expect(
        JSON.parse(String((overMcp.content as { text: string }[])[0]?.text)),
      ).toEqual(overRest.body);
    }
  });

  test("a read with no input takes an empty body over REST", async () => {
    const { api, tokens } = await busyStore();

    const read = await rest(api, tokens.access_token, "oversight_review_list");

    expect(read.status).toBe(200);
    expect(read.body).toHaveProperty("items");
  });

  test("REST lists every command as MCP lists its tool, for the CLI", async () => {
    const { api, client, tokens } = await busyStore();

    const listed = await api.fetch("/api", {
      headers: { authorization: `Bearer ${tokens.access_token}` },
    });
    const { tools } = await client.listTools();

    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual({
      commands: tools.map((tool) => ({
        name: tool.name,
        domain: tool.name.split("_")[0],
        title: tool.title,
        description: tool.description,
        writes: tool.annotations?.readOnlyHint === false,
        inputSchema: tool.inputSchema,
      })),
    });
  });
});

describe("a representative read per domain answers what core returns for the same events", () => {
  test("reports: the period Reports", async () => {
    const { api, client, martaOnA } = await busyStore();
    const period = { from: "2026-12-01", to: "2026-12-15" };

    const result = await client.callTool({
      name: "reports_period",
      arguments: period,
    });

    const core = await periodReport(api.ports, martaOnA, period);
    if (!core.ok) throw new Error(core.error.kind);
    expect(result.structuredContent).toEqual(asJson({ report: core.report }));
    expect(result.structuredContent).toMatchObject({
      report: { expenses: { total: 85_000 } },
    });
  });

  test("catalog: a search finds Products as the phone's search box does", async () => {
    const { api, client } = await busyStore();

    const found = await client.callTool({
      name: "catalog_list_products",
      arguments: { query: "sofa gris" },
    });
    const none = await client.callTool({
      name: "catalog_list_products",
      arguments: { query: "nevera" },
    });

    const core = productSearch(await listProducts(api.ports))("sofa gris");
    expect(found.structuredContent).toEqual(
      asJson({ products: core, found: core.length }),
    );
    expect(found.structuredContent).toMatchObject({
      products: [
        {
          details: { name: "Sofá 3 puestos" },
          category: { name: "Salas" },
          referencePrice: 1_200_000,
        },
      ],
      found: 1,
    });
    expect(none.structuredContent).toEqual({ products: [], found: 0 });
  });

  test("stock: each Product's Stock", async () => {
    const { api, client } = await busyStore();

    const result = await client.callTool({ name: "stock_list" });

    expect(result.structuredContent).toEqual(
      asJson({ stock: await listStock(api.ports) }),
    );
    expect(result.structuredContent).toMatchObject({
      stock: [{ quantity: 3 }],
    });
  });

  test("purchasing: the Payables", async () => {
    const { api, client } = await busyStore();

    const result = await client.callTool({ name: "purchasing_list_payables" });

    expect(result.structuredContent).toEqual(
      asJson({ payables: await listPayables(api.ports) }),
    );
    expect(result.structuredContent).toMatchObject({
      payables: [{ balance: 1_400_000, dueDate: "2026-12-30" }],
    });
  });

  test("cash: the Expenses", async () => {
    const { api, client } = await busyStore();

    const result = await client.callTool({ name: "cash_list_expenses" });

    expect(result.structuredContent).toEqual(
      asJson({ expenses: await listExpenses(api.ports) }),
    );
    expect(result.structuredContent).toMatchObject({
      expenses: [
        {
          category: { id: "starting-servicios", name: "Servicios" },
          amount: 85_000,
          description: "Recibo de luz",
        },
      ],
    });
  });

  test("oversight: the Activity History, filtered, newest first", async () => {
    const { api, client, martaOnA, marta } = await busyStore();

    const all = await client.callTool({
      name: "oversight_activity_history",
      arguments: {},
    });
    const expenses = await client.callTool({
      name: "oversight_activity_history",
      arguments: { type: "ExpenseRecorded", userId: marta.id, limit: 5 },
    });

    const core = await activityHistory(api.ports, martaOnA);
    if (!core.ok) throw new Error(core.error.kind);
    expect(all.structuredContent).toEqual(
      asJson({ entries: core.entries, matched: core.entries.length }),
    );
    expect(expenses.structuredContent).toMatchObject({
      entries: [{ type: "ExpenseRecorded", by: { name: "Marta" } }],
      matched: 1,
    });
  });
});

describe("invalid input and refusals answer structured errors", () => {
  test("an invalid field is named, as a tool error over MCP and a 400 over REST", async () => {
    const { api, client, tokens } = await busyStore();
    const input = { from: "15/12/2026", to: "2026-12-15", granularity: "day" };

    const overMcp = await client.callTool({
      name: "reports_period",
      arguments: input,
    });
    const overRest = await rest(
      api,
      tokens.access_token,
      "reports_period",
      input,
    );

    const refusal = {
      error: "InputInvalid",
      issues: [
        { field: "from", message: "A Bogota date, as 2026-12-15" },
        { field: "granularity", message: "Unknown field" },
      ],
    };
    expect(overMcp.isError).toBe(true);
    expect(overMcp.structuredContent).toEqual(refusal);
    expect(overRest).toMatchObject({ status: 400, body: refusal });
  });

  test("a date that is no calendar date is named as the field it is in", async () => {
    const { api, tokens } = await busyStore();

    const period = await rest(api, tokens.access_token, "reports_period", {
      from: "2026-02-31",
      to: "2026-03-01",
    });
    const activity = await rest(
      api,
      tokens.access_token,
      "oversight_activity_history",
      { date: "2026-13-01" },
    );

    expect(period).toMatchObject({
      status: 400,
      body: {
        error: "InputInvalid",
        issues: [{ field: "from", message: "A Bogota date, as 2026-12-15" }],
      },
    });
    expect(activity.body).toMatchObject({
      error: "InputInvalid",
      issues: [{ field: "date" }],
    });
  });

  test("a missing field and an out-of-range limit are named too", async () => {
    const { api, tokens } = await busyStore();

    const missing = await rest(api, tokens.access_token, "reports_period", {
      from: "2026-12-01",
    });
    const limit = await rest(
      api,
      tokens.access_token,
      "catalog_list_products",
      { limit: 0 },
    );
    const notJson = await api.fetch("/api/reports_stock", {
      method: "POST",
      headers: { authorization: `Bearer ${tokens.access_token}` },
      body: "{",
    });

    expect(missing).toMatchObject({
      status: 400,
      body: {
        error: "InputInvalid",
        issues: [{ field: "to", message: expect.any(String) }],
      },
    });
    expect(limit.body).toEqual({
      error: "InputInvalid",
      issues: [{ field: "limit", message: expect.any(String) }],
    });
    expect(notJson.status).toBe(400);
    expect(await notJson.json()).toMatchObject({ error: "InputInvalid" });
  });

  test("core's refusal is answered with its kind", async () => {
    const { api, client, tokens } = await busyStore();
    const backwards = { from: "2026-12-15", to: "2026-12-01" };

    const overMcp = await client.callTool({
      name: "reports_period",
      arguments: backwards,
    });
    const overRest = await rest(
      api,
      tokens.access_token,
      "reports_period",
      backwards,
    );

    expect(overMcp.isError).toBe(true);
    expect(overMcp.structuredContent).toEqual({ error: "PeriodInvalid" });
    expect(overRest).toMatchObject({
      status: 400,
      body: { error: "PeriodInvalid" },
    });
  });

  test("an unknown command is not found", async () => {
    const { api, client, tokens } = await busyStore();

    const overMcp = await client.callTool({ name: "sales_list_sales" });
    const overRest = await rest(api, tokens.access_token, "sales_list_sales");
    const get = await api.fetch("/api/reports_stock", {
      headers: { authorization: `Bearer ${tokens.access_token}` },
    });

    const notFound = { error: "CommandNotFound", name: "sales_list_sales" };
    expect(overMcp.isError).toBe(true);
    expect(overMcp.structuredContent).toEqual(notFound);
    expect(overRest).toMatchObject({ status: 404, body: notFound });
    expect(get.status).toBe(405);
  });
});

describe("only back-office work, and only through an active Agent Connection", () => {
  test("no sales, layaways, daily-close, customers, opening-state, or access command is exposed", async () => {
    const { client } = await busyStore();

    const { tools } = await client.listTools();

    const domains = new Set(
      tools.map(({ name }) => name.slice(0, name.indexOf("_"))),
    );
    expect(domains).toEqual(
      new Set([
        "reports",
        "catalog",
        "stock",
        "purchasing",
        "cash",
        "oversight",
      ]),
    );
  });

  test("REST needs an access token, and refuses a revoked Agent Connection", async () => {
    const { api, a, agentConnectionId, tokens } = await busyStore();

    const anonymous = await rest(api, null, "reports_stock");
    await api.post(`/devices/${agentConnectionId}/revoke`, {}, a.deviceSecret);
    const revoked = await rest(api, tokens.access_token, "reports_stock");

    expect(anonymous.status).toBe(401);
    expect(anonymous.challenge).toContain("resource_metadata=");
    expect(revoked).toMatchObject({
      status: 401,
      body: {
        error: "AgentConnectionRevoked",
        message: expect.stringMatching(/^connection revoked: /),
      },
      challenge: expect.stringContaining('error="invalid_token"'),
    });
  });
});
