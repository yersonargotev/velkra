import { describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import { openDailyClose } from "@velkra/core/daily-close";
import { recordPurchaseWithoutCosts } from "@velkra/core/purchasing";

import { connectedAgent } from "./agent-login";

/** Every purchasing write agents reach, by the name both MCP and REST answer to. */
const WRITES = [
  "purchasing_record_purchase",
  "purchasing_complete_costs",
  "purchasing_record_supplier",
  "purchasing_edit_supplier",
  "purchasing_record_supplier_payment",
  "purchasing_apply_supplier_advance",
  "purchasing_record_supplier_return",
  "purchasing_void_purchase",
];

const DESTRUCTIVE = new Set([
  "purchasing_record_supplier_return",
  "purchasing_void_purchase",
]);

const CASH = { kind: "register", method: "cash" };

/**
 * Claude Code connected to Marta's Store, which buys from Muebles Andinos
 * and sells a sofa nobody has counted yet.
 */
async function agent() {
  const setup = await connectedAgent();
  const { call, api } = setup;
  const recorded = await call("purchasing_record_supplier", {
    name: "Muebles Andinos",
    phone: "300 123 4567",
  });
  const andinos = String(recorded.body.events[0].id);
  const created = await call("catalog_create_product", {
    name: "Sofá 3 puestos",
  });
  const sofa = String(created.body.events[0].id);

  /** The agent records a Purchase of sofas at 800.000 each, and answers its id. */
  async function buySofas(
    quantity: number,
    extra: Record<string, unknown> = {},
  ) {
    api.clock.advanceMinutes(1);
    const bought = await call("purchasing_record_purchase", {
      supplierId: andinos,
      lines: [{ product: { id: sofa }, quantity, unitCost: 800_000 }],
      ...extra,
    });
    if (bought.isError) throw new Error(JSON.stringify(bought.body));
    api.clock.advanceMinutes(1);
    return String(bought.body.events[0].id);
  }

  /** A read an agent gets, as its list by id. */
  async function byId(name: string, list: string) {
    const { body } = await call(name, {});
    // Tests read the items' fields directly.
    // oxlint-disable-next-line typescript/no-explicit-any
    return new Map<string, any>(
      // oxlint-disable-next-line typescript/no-explicit-any
      body[list].map((item: any) => [item.id, item]),
    );
  }
  const purchases = () => byId("purchasing_list_purchases", "purchases");
  const payables = () => byId("purchasing_list_payables", "payables");

  /** The Stock an agent reads for one Product. */
  async function stockOf(productId: string) {
    const { body } = await call("stock_list", {});
    return body.stock.find(
      (s: { productId: string }) => s.productId === productId,
    )?.quantity;
  }

  return { ...setup, andinos, sofa, buySofas, purchases, payables, stockOf };
}

describe("purchasing's writes are MCP tools that are not read-only", () => {
  test("each is listed with its dry run and request id, destructive where it returns or voids", async () => {
    const { client } = await agent();

    const { tools } = await client.listTools();

    const writes = tools.filter(
      ({ name, annotations }) =>
        annotations?.readOnlyHint === false && name.startsWith("purchasing_"),
    );
    expect(writes.map(({ name }) => name)).toEqual(WRITES);
    for (const tool of writes) {
      expect(tool.annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: DESTRUCTIVE.has(tool.name),
      });
      expect(tool.inputSchema).toMatchObject({
        additionalProperties: false,
        properties: {
          dryRun: { type: "boolean", default: false },
          requestId: { type: "string", format: "uuid" },
        },
      });
    }
  });
});

describe("the Administrator records and edits Suppliers through her agent", () => {
  test("a recorded Supplier is listed, and an edit replaces only the fields given", async () => {
    const { call, rest, andinos, marta } = await agent();

    const edited = await rest("purchasing_edit_supplier", {
      supplierId: andinos,
      nit: "900123456-7",
    });

    expect(edited).toMatchObject({
      status: 200,
      body: { events: [{ type: "SupplierEdited", userId: marta.id }] },
    });
    const { body } = await call("purchasing_list_suppliers", {});
    expect(body.suppliers).toMatchObject([
      {
        id: andinos,
        details: {
          name: "Muebles Andinos",
          phone: "3001234567",
          nit: "900123456-7",
          notes: null,
        },
        history: [{ change: "recorded" }, { change: "edited" }],
      },
    ]);
  });
});

describe("the Administrator records a Purchase from an invoice through her agent", () => {
  test("its lines, serials, due date, and payments are read back through Purchases and Payables", async () => {
    const {
      call,
      api,
      andinos,
      sofa,
      purchases,
      payables,
      stockOf,
      agentConnectionId,
    } = await agent();
    await call("stock_record_count", {
      lines: [{ productId: sofa, counted: 1 }],
    });
    api.clock.advanceMinutes(1);

    const bought = await call("purchasing_record_purchase", {
      supplierId: andinos,
      dueDate: "2027-01-15",
      lines: [
        {
          product: { id: sofa },
          quantity: 2,
          unitCost: 800_000,
          referencePrice: 1_400_000,
        },
        {
          product: { name: "Nevera 300 L", serialized: true },
          quantity: 2,
          unitCost: 1_200_000,
          serials: ["NV-001"],
        },
      ],
      payments: [
        { amount: 1_000_000, source: CASH },
        { amount: 500_000, source: { kind: "outside", paidBy: "Marta" } },
      ],
    });

    expect(bought.isError).toBe(false);
    const types: string[] = bought.body.events.map(
      ({ type }: { type: string }) => type,
    );
    expect(types).toEqual([
      "ReferencePriceSet",
      "ProductCreated",
      "PurchaseRecorded",
      "SupplierPaymentRecorded",
      "SupplierPaymentRecorded",
    ]);
    for (const event of bought.body.events)
      expect(event.deviceId).toBe(agentConnectionId);
    const purchaseId = String(
      bought.body.events.find(
        ({ type }: { type: string }) => type === "PurchaseRecorded",
      ).id,
    );
    const purchase = (await purchases()).get(purchaseId);
    const nevera = purchase.lines[1].productId;
    expect(purchase).toMatchObject({
      supplierId: andinos,
      dueDate: "2027-01-15",
      pendingCosts: false,
      total: 4_000_000,
      lines: [
        { productId: sofa, quantity: 2, unitCost: 800_000, newProduct: false },
        {
          quantity: 2,
          unitCost: 1_200_000,
          serials: ["NV-001"],
          newProduct: true,
        },
      ],
    });
    expect((await payables()).get(purchaseId)).toMatchObject({
      purchaseId,
      supplierId: andinos,
      amount: 4_000_000,
      paid: 1_500_000,
      balance: 2_500_000,
      dueDate: "2027-01-15",
      // Recorded in the same instant, so in no particular order.
      payments: expect.arrayContaining([
        expect.objectContaining({
          amount: 1_000_000,
          source: { kind: "register", method: "cash" },
        }),
        expect.objectContaining({
          amount: 500_000,
          source: { kind: "outside", paidBy: "Marta" },
        }),
      ]),
    });
    expect(await stockOf(sofa)).toBe(3);
    const { body } = await call("catalog_list_products", {});
    expect(
      body.products.find((p: { id: string }) => p.id === sofa).referencePrice,
    ).toBe(1_400_000);
    expect(
      body.products.find((p: { id: string }) => p.id === nevera),
    ).toMatchObject({ details: { name: "Nevera 300 L" }, serialized: true });
  });

  test("a payment refused records neither the Purchase nor the payments before it", async () => {
    const { rest, andinos, sofa, stored } = await agent();
    const before = await stored();

    const refused = await rest("purchasing_record_purchase", {
      supplierId: andinos,
      lines: [{ product: { id: sofa }, quantity: 1, unitCost: 800_000 }],
      payments: [
        { amount: 300_000, source: CASH },
        { amount: 100_000, source: { kind: "outside", paidBy: " " } },
      ],
    });

    expect(refused).toEqual({
      status: 400,
      body: { error: "PaidByMissing", payment: 1 },
    });
    expect(await stored()).toEqual(before);
  });

  test("a payment beyond the Purchase's total is held as a Supplier Advance", async () => {
    const { call, andinos, buySofas, payables } = await agent();

    const purchaseId = await buySofas(1, {
      payments: [{ amount: 1_000_000, source: CASH }],
    });

    expect((await payables()).get(purchaseId)).toMatchObject({
      paid: 800_000,
      balance: 0,
    });
    const { body } = await call("purchasing_list_supplier_advances", {});
    expect(body.supplierAdvances).toEqual([
      { supplierId: andinos, held: 200_000 },
    ]);
  });
});

describe("the Administrator completes the costs of a Seller's receipt through her agent", () => {
  test("its costs complete, its Payable appears, and it leaves the Review List", async () => {
    const { call, api, beto, b, andinos, sofa, purchases, payables } =
      await agent();
    const received = await recordPurchaseWithoutCosts(
      api.ports,
      { userId: beto.id, role: "seller", deviceId: b.deviceId },
      {
        supplierId: andinos,
        lines: [{ product: { id: sofa }, quantity: 3 }],
      },
    );
    if (!received.ok) throw new Error(received.error.kind);
    const purchaseId = received.purchase.id;
    api.clock.advanceMinutes(1);
    const pending = async () =>
      (await call("oversight_review_list", {})).body.items.filter(
        (item: { flag: { reason: string } }) =>
          item.flag.reason === "PurchasePendingCosts",
      );
    expect(await pending()).toHaveLength(1);
    expect((await payables()).has(purchaseId)).toBe(false);

    const completed = await call("purchasing_complete_costs", {
      purchaseId,
      dueDate: "2027-02-01",
      lines: [{ productId: sofa, unitCost: 750_000 }],
    });

    expect(completed).toMatchObject({
      isError: false,
      body: { events: [{ type: "PurchaseCostsCompleted" }] },
    });
    expect((await purchases()).get(purchaseId)).toMatchObject({
      pendingCosts: false,
      total: 2_250_000,
      lines: [{ productId: sofa, unitCost: 750_000 }],
    });
    expect((await payables()).get(purchaseId)).toMatchObject({
      amount: 2_250_000,
      balance: 2_250_000,
      dueDate: "2027-02-01",
    });
    expect(await pending()).toEqual([]);
  });
});

describe("the Administrator pays Suppliers through her agent", () => {
  test("a payment toward a Payable brings its balance down", async () => {
    const { call, andinos, buySofas, payables } = await agent();
    const purchaseId = await buySofas(2);

    const paid = await call("purchasing_record_supplier_payment", {
      supplierId: andinos,
      payableId: purchaseId,
      amount: 600_000,
      source: { kind: "outside", paidBy: "Marta, de su cuenta" },
    });

    expect(paid).toMatchObject({
      isError: false,
      body: { events: [{ type: "SupplierPaymentRecorded" }] },
    });
    expect((await payables()).get(purchaseId)).toMatchObject({
      paid: 600_000,
      balance: 1_000_000,
    });
    const { body } = await call("purchasing_list_supplier_payments", {});
    expect(body.supplierPayments).toMatchObject([
      {
        payableId: purchaseId,
        amount: 600_000,
        applied: 600_000,
        advance: 0,
        source: { kind: "outside", paidBy: "Marta, de su cuenta" },
      },
    ]);
  });

  test("a Supplier Advance is held, then applied to a Purchase that arrives", async () => {
    const { call, rest, andinos, buySofas, payables } = await agent();
    const advances = async () =>
      (await call("purchasing_list_supplier_advances", {})).body
        .supplierAdvances;

    const advanced = await rest("purchasing_record_supplier_payment", {
      supplierId: andinos,
      amount: 500_000,
      source: CASH,
    });
    expect(advanced.status).toBe(200);
    expect(await advances()).toEqual([{ supplierId: andinos, held: 500_000 }]);
    const purchaseId = await buySofas(1);

    const applied = await call("purchasing_apply_supplier_advance", {
      payableId: purchaseId,
      amount: 300_000,
    });

    expect(applied).toMatchObject({
      isError: false,
      body: { events: [{ type: "SupplierAdvanceApplied" }] },
    });
    expect((await payables()).get(purchaseId)).toMatchObject({
      paid: 300_000,
      balance: 500_000,
      payments: [{ amount: 300_000, source: { kind: "advance" } }],
    });
    expect(await advances()).toEqual([{ supplierId: andinos, held: 200_000 }]);
  });

  test("a payment from the Register counts in the next Daily Close a phone computes after sync", async () => {
    const { call, api, andinos, buySofas } = await agent();
    const purchaseId = await buySofas(1);

    const paid = await call("purchasing_record_supplier_payment", {
      supplierId: andinos,
      payableId: purchaseId,
      amount: 800_000,
      source: CASH,
    });
    const outside = await call("purchasing_record_supplier_payment", {
      supplierId: andinos,
      amount: 100_000,
      source: { kind: "outside", paidBy: "Marta" },
    });

    // The phone's database holds what the agent recorded once it syncs.
    const close = await openDailyClose(api.ports);
    const supplierPayments = close.entries.filter(
      ({ source }) => source === "supplierPayments",
    );
    expect(supplierPayments).toMatchObject([
      {
        id: paid.body.events[0].id,
        amounts: [{ method: "cash", amount: -800_000 }],
      },
    ]);
    expect(
      close.entries.some(({ id }) => id === outside.body.events[0].id),
    ).toBe(false);
    expect(close.methods[0]).toMatchObject({
      method: "cash",
      sources: [{ source: "supplierPayments", amount: -800_000 }],
    });
  });
});

describe("the Administrator returns products and voids Purchases through her agent", () => {
  test("a Supplier Return takes units out of Stock and its cost off the Payable", async () => {
    const { call, sofa, buySofas, purchases, payables, stockOf } =
      await agent();
    await call("stock_record_count", {
      lines: [{ productId: sofa, counted: 0 }],
    });
    const purchaseId = await buySofas(3);

    const returned = await call("purchasing_record_supplier_return", {
      purchaseId,
      lines: [{ productId: sofa, quantity: 1 }],
    });

    expect(returned).toMatchObject({
      isError: false,
      body: { events: [{ type: "SupplierReturnRecorded" }] },
    });
    expect((await purchases()).get(purchaseId).returns).toMatchObject([
      { lines: [{ productId: sofa, quantity: 1 }] },
    ]);
    expect((await payables()).get(purchaseId)).toMatchObject({
      returned: 800_000,
      balance: 1_600_000,
    });
    expect(await stockOf(sofa)).toBe(2);
  });

  test("a void with a reason takes its units out and cancels its Payable", async () => {
    const { rest, call, sofa, buySofas, purchases, payables, stockOf } =
      await agent();
    await call("stock_record_count", {
      lines: [{ productId: sofa, counted: 0 }],
    });
    const purchaseId = await buySofas(2);

    const voided = await rest("purchasing_void_purchase", {
      purchaseId,
      reason: "  Se registró dos veces  ",
    });

    expect(voided).toMatchObject({
      status: 200,
      body: {
        events: [
          {
            type: "PurchaseVoided",
            corrects: purchaseId,
            payload: { reason: "Se registró dos veces" },
          },
        ],
      },
    });
    expect((await purchases()).get(purchaseId).voided).toMatchObject({
      reason: "Se registró dos veces",
      lines: [{ productId: sofa, quantity: 2 }],
    });
    expect((await payables()).get(purchaseId)).toMatchObject({ balance: 0 });
    expect(await stockOf(sofa)).toBe(0);
  });
});

describe("purchasing's refusals come back structured, as on the phone", () => {
  test("a void that would take known Stock below zero is refused with its Products", async () => {
    const { call, rest, api, sofa, buySofas, stored } = await agent();
    await call("stock_record_count", {
      lines: [{ productId: sofa, counted: 0 }],
    });
    const purchaseId = await buySofas(2);
    await call("stock_adjust", {
      productId: sofa,
      units: -2,
      reason: "Llegaron rotos",
    });
    api.clock.advanceMinutes(1);
    const before = await stored();

    const refused = await rest("purchasing_void_purchase", {
      purchaseId,
      reason: "Error",
    });

    expect(refused).toEqual({
      status: 400,
      body: {
        error: "StockWouldGoNegative",
        products: [{ productId: sofa, stock: 0, removing: 2 }],
      },
    });
    expect(await stored()).toEqual(before);
  });

  test("each write refuses as core does", async () => {
    const { call, rest, andinos, sofa, buySofas, stored } = await agent();
    const purchaseId = await buySofas(1);
    const settled = await buySofas(1, {
      payments: [{ amount: 800_000, source: CASH }],
    });
    const missing = randomUUID();
    const line = { product: { id: sofa }, quantity: 1, unitCost: 800_000 };
    const before = await stored();

    const refusals = await Promise.all([
      rest("purchasing_record_purchase", {
        supplierId: missing,
        lines: [line],
      }),
      rest("purchasing_record_purchase", { supplierId: andinos, lines: [] }),
      rest("purchasing_record_purchase", {
        supplierId: andinos,
        lines: [{ ...line, quantity: 1.5 }],
      }),
      rest("purchasing_record_purchase", {
        supplierId: andinos,
        lines: [{ ...line, unitCost: 0 }],
      }),
      rest("purchasing_record_purchase", {
        supplierId: andinos,
        lines: [{ ...line, product: { id: missing } }],
      }),
      rest("purchasing_record_purchase", {
        supplierId: andinos,
        dueDate: "mañana",
        lines: [line],
      }),
      rest("purchasing_complete_costs", {
        purchaseId,
        lines: [{ productId: sofa, unitCost: 800_000 }],
      }),
      rest("purchasing_record_supplier", { name: " ", phone: "3001234567" }),
      rest("purchasing_record_supplier", { name: "Otro", phone: "12" }),
      rest("purchasing_edit_supplier", { supplierId: andinos }),
      rest("purchasing_edit_supplier", { supplierId: missing, name: "X" }),
      rest("purchasing_record_supplier_payment", {
        supplierId: andinos,
        payableId: settled,
        amount: 1,
        source: CASH,
      }),
      rest("purchasing_record_supplier_payment", {
        supplierId: andinos,
        payableId: purchaseId,
        amount: 0,
        source: CASH,
      }),
      rest("purchasing_record_supplier_payment", {
        supplierId: andinos,
        amount: 1000,
        source: { kind: "register", method: { transferAccountId: missing } },
      }),
      rest("purchasing_apply_supplier_advance", {
        payableId: purchaseId,
        amount: 1000,
      }),
      rest("purchasing_record_supplier_return", {
        purchaseId,
        lines: [{ productId: sofa, quantity: 2 }],
      }),
      rest("purchasing_void_purchase", { purchaseId, reason: " " }),
      rest("purchasing_void_purchase", { purchaseId: missing, reason: "X" }),
    ]);

    expect(refusals.map(({ body }) => body.error)).toEqual([
      "SupplierNotFound",
      "NothingReceived",
      "QuantityNotWholeNumber",
      "UnitCostMissing",
      "ProductNotFound",
      "DueDateInvalid",
      "CostsAlreadyComplete",
      "NameMissing",
      "PhoneInvalid",
      "NothingChanged",
      "SupplierNotFound",
      "PayableSettled",
      "AmountNotPositivePesos",
      "TransferAccountUnavailable",
      "AmountAboveAdvance",
      "MoreThanReceived",
      "ReasonMissing",
      "PurchaseNotFound",
    ]);
    for (const { status } of refusals) expect(status).toBe(400);
    expect(await stored()).toEqual(before);

    const overMcp = await call("purchasing_void_purchase", {
      purchaseId: missing,
      reason: "X",
    });
    expect(overMcp).toEqual({
      isError: true,
      body: { error: "PurchaseNotFound" },
    });
  });

  test("an invalid input names its field", async () => {
    const { rest, andinos } = await agent();

    const invalid = await rest("purchasing_record_supplier_payment", {
      supplierId: andinos,
      amount: 1000,
      source: { kind: "card" },
    });

    expect(invalid).toMatchObject({
      status: 400,
      body: { error: "InputInvalid", issues: [{ field: "source" }] },
    });
  });
});

describe("purchasing's writes take dry runs and request ids as the catalog's do", () => {
  test("a Purchase's dry run answers it and its payments, and records nothing", async () => {
    const { call, rest, andinos, sofa, stored, purchases } = await agent();
    const requestId = randomUUID();
    const input = {
      supplierId: andinos,
      lines: [{ product: { id: sofa }, quantity: 1, unitCost: 800_000 }],
      payments: [{ amount: 200_000, source: CASH }],
      requestId,
    };
    const before = await stored();

    const dry = await call("purchasing_record_purchase", {
      ...input,
      dryRun: true,
    });

    expect(dry.body).toMatchObject({
      dryRun: true,
      events: [
        { id: requestId, type: "PurchaseRecorded" },
        {
          type: "SupplierPaymentRecorded",
          payload: { payableId: requestId, amount: 200_000 },
        },
      ],
    });
    expect(await stored()).toEqual(before);
    expect((await purchases()).size).toBe(0);

    const real = await rest("purchasing_record_purchase", input);
    const again = await rest("purchasing_record_purchase", input);

    expect(real.body).toEqual({ ...dry.body, dryRun: false });
    expect(again.body).toEqual({ ...real.body, repeated: true });
    expect(await stored()).toHaveLength(before.length + 2);
    expect((await purchases()).size).toBe(1);
  });

  test("every other write dry-runs, and records once per request id", async () => {
    const { call, rest, api, andinos, sofa, buySofas, stored } = await agent();
    await call("stock_record_count", {
      lines: [{ productId: sofa, counted: 0 }],
    });
    const toPay = await buySofas(3);
    const toVoid = await buySofas(1);
    /** A write's dry run records nothing, and its request id records once. */
    async function oncePerRequest(
      name: string,
      input: Record<string, unknown>,
      type: string,
    ) {
      const requestId = randomUUID();
      const before = await stored();

      const dry = await rest(name, { ...input, requestId, dryRun: true });
      expect(await stored()).toEqual(before);
      const real = await rest(name, { ...input, requestId });
      const again = await call(name, { ...input, requestId });

      expect(dry.body).toMatchObject({
        dryRun: true,
        events: [{ id: requestId, type }],
      });
      expect(real.body).toEqual({ ...dry.body, dryRun: false });
      expect(again).toEqual({
        isError: false,
        body: { ...real.body, repeated: true },
      });
      expect(await stored()).toHaveLength(before.length + 1);
      api.clock.advanceMinutes(1);
    }

    await oncePerRequest(
      "purchasing_record_supplier",
      { name: "Hogar Sur", phone: "3109876543" },
      "SupplierRecorded",
    );
    await oncePerRequest(
      "purchasing_edit_supplier",
      { supplierId: andinos, notes: "Entrega los martes" },
      "SupplierEdited",
    );
    await oncePerRequest(
      "purchasing_record_supplier_payment",
      { supplierId: andinos, amount: 400_000, source: CASH },
      "SupplierPaymentRecorded",
    );
    await oncePerRequest(
      "purchasing_apply_supplier_advance",
      { payableId: toPay, amount: 400_000 },
      "SupplierAdvanceApplied",
    );
    await oncePerRequest(
      "purchasing_record_supplier_return",
      { purchaseId: toPay, lines: [{ productId: sofa, quantity: 1 }] },
      "SupplierReturnRecorded",
    );
    await oncePerRequest(
      "purchasing_void_purchase",
      { purchaseId: toVoid, reason: "Repetida" },
      "PurchaseVoided",
    );
  });

  test("a dry run answers the refusal a real call would get", async () => {
    const { rest, buySofas, stored } = await agent();
    const purchaseId = await buySofas(1);
    const before = await stored();

    const dry = await rest("purchasing_apply_supplier_advance", {
      payableId: purchaseId,
      amount: 1000,
      dryRun: true,
    });

    expect(dry).toEqual({
      status: 400,
      body: { error: "AmountAboveAdvance", held: 0 },
    });
    expect(await stored()).toEqual(before);
  });
});
