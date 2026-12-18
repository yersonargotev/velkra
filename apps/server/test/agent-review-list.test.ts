import { describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import { recordPurchaseWithoutCosts } from "@velkra/core/purchasing";
import { recordSale, reverseSale } from "@velkra/core/sales";
import { recordStockCount } from "@velkra/core/stock";

import { connectedAgent } from "./agent-login";

type Item = {
  id: string;
  flag: { reason: string };
  record: { eventId: string };
  reviewed: { by: string; at: string } | null;
};

/**
 * Claude Code connected to Marta's Store, which keeps a supplier, Muebles
 * Andinos, and an Expense Threshold of $ 300.000.
 */
async function agent() {
  const setup = await connectedAgent();
  const { call, api, beto, b } = setup;
  const seller = {
    userId: beto.id,
    role: "seller" as const,
    deviceId: b.deviceId,
  };

  /** A write's first event's id, a minute apart from what comes before and after. */
  async function recorded(name: string, input: Record<string, unknown>) {
    api.clock.advanceMinutes(1);
    const result = await call(name, input);
    if (result.isError) throw new Error(JSON.stringify(result.body));
    api.clock.advanceMinutes(1);
    return String(result.body.events[0].id);
  }

  const andinos = await recorded("purchasing_record_supplier", {
    name: "Muebles Andinos",
    phone: "310 555 1234",
  });
  await recorded("oversight_set_expense_threshold", { amount: 300_000 });
  const { body } = await call("cash_list_expense_categories", {});
  const transporte = String(
    body.expenseCategories.find(
      ({ name }: { name: string }) => name === "Transporte",
    ).id,
  );

  /** A Product the agent creates, priced unless the price is null. */
  const product = (name: string, referencePrice: number | null = 500_000) =>
    recorded("catalog_create_product", {
      name,
      ...(referencePrice === null ? {} : { referencePrice }),
    });

  /** An Expense the agent records above the threshold. */
  const bigExpense = (description: string) =>
    recorded("cash_record_expense", {
      expenseCategoryId: transporte,
      amount: 350_000,
      description,
      paidWith: "cash",
    });

  /** Beto's work on his phone, a minute apart from what comes before and after. */
  async function onBetosPhone<T>(work: () => Promise<T>) {
    api.clock.advanceMinutes(1);
    const done = await work();
    api.clock.advanceMinutes(1);
    return done;
  }

  /** Beto counts on his phone: blind, so each difference awaits Marta. */
  const betoCounts = (lines: { productId: string; counted: number }[]) =>
    onBetosPhone(async () => {
      const counted = await recordStockCount(api.ports, seller, {
        lines: lines.map((line) => ({ ...line, notedAt: api.clock.now() })),
      });
      if (!counted.ok) throw new Error(counted.error.kind);
      return counted.countId;
    });

  /** Beto sells units in cash at the Product's price. */
  const betoSells = (productId: string, quantity: number) =>
    onBetosPhone(async () => {
      const sold = await recordSale(api.ports, seller, {
        lines: [{ productId, quantity, unitPrice: 500_000 }],
        payments: [
          { method: "cash", amount: 500_000 * quantity, evidencePhoto: null },
        ],
      });
      if (!sold.ok) throw new Error(sold.error.kind);
      return sold.sale.id;
    });

  /** Beto receives units from Muebles Andinos without their costs. */
  const betoReceives = (productId: string, quantity: number) =>
    onBetosPhone(async () => {
      const received = await recordPurchaseWithoutCosts(api.ports, seller, {
        supplierId: andinos,
        lines: [{ product: { id: productId }, quantity }],
      });
      if (!received.ok) throw new Error(received.error.kind);
      return received.purchase.id;
    });

  /** The Review List as the agent reads it. */
  async function items(): Promise<Item[]> {
    return (await call("oversight_review_list", {})).body.items;
  }

  /** The items still awaiting Marta, each as its reason and record. */
  async function awaiting() {
    return (await items())
      .filter(({ reviewed }) => reviewed === null)
      .map(({ flag, record }) => [flag.reason, record.eventId]);
  }

  return {
    ...setup,
    seller,
    recorded,
    product,
    bigExpense,
    betoCounts,
    betoSells,
    betoReceives,
    items,
    awaiting,
  };
}

describe("marking a Review List item reviewed is an MCP tool that is not read-only", () => {
  test("it is listed with its dry run and request id, and is not destructive", async () => {
    const { client } = await agent();

    const { tools } = await client.listTools();

    const tool = tools.find(({ name }) => name === "oversight_mark_reviewed");
    expect(tool?.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
    });
    expect(tool?.inputSchema).toMatchObject({
      additionalProperties: false,
      required: ["itemId"],
      properties: {
        itemId: { type: "string" },
        dryRun: { type: "boolean", default: false },
        requestId: { type: "string", format: "uuid" },
      },
    });
  });
});

describe("the Administrator marks Review List items reviewed through her agent", () => {
  test("over MCP and REST, each leaves the items awaiting her, its record unchanged", async () => {
    const {
      call,
      rest,
      bigExpense,
      items,
      awaiting,
      stored,
      marta,
      agentConnectionId,
    } = await agent();
    const flete = await bigExpense("Flete del sofá");
    const acarreo = await bigExpense("Acarreo de la nevera");
    const [fleteItem, acarreoItem] = await items();
    const expensesBefore = (await call("cash_list_expenses", {})).body;
    const before = await stored();

    const overMcp = await call("oversight_mark_reviewed", {
      itemId: fleteItem?.id,
    });
    const overRest = await rest("oversight_mark_reviewed", {
      itemId: acarreoItem?.id,
    });

    expect(overMcp).toMatchObject({
      isError: false,
      body: {
        dryRun: false,
        events: [
          {
            type: "ReviewItemReviewed",
            payload: { itemId: `ExpenseAboveThreshold:${flete}` },
            userId: marta.id,
            deviceId: agentConnectionId,
          },
        ],
      },
    });
    expect(overRest).toMatchObject({
      status: 200,
      body: {
        events: [
          {
            type: "ReviewItemReviewed",
            payload: { itemId: `ExpenseAboveThreshold:${acarreo}` },
          },
        ],
      },
    });
    expect(await awaiting()).toEqual([]);
    expect(await items()).toMatchObject([
      { id: fleteItem?.id, reviewed: { by: marta.id } },
      { id: acarreoItem?.id, reviewed: { by: marta.id } },
    ]);
    // The flagged Expenses are as recorded; only the two marks were added.
    expect((await call("cash_list_expenses", {})).body).toEqual(expensesBefore);
    const added = (await stored()).slice(before.length);
    expect(added.map(({ type }) => type)).toEqual([
      "ReviewItemReviewed",
      "ReviewItemReviewed",
    ]);
  });

  test("a dry run marks nothing, a request id marks once, and a second mark is refused", async () => {
    const { call, rest, bigExpense, items, stored } = await agent();
    await bigExpense("Flete del sofá");
    const [item] = await items();
    const itemId = item?.id;
    const before = await stored();

    const dry = await call("oversight_mark_reviewed", { itemId, dryRun: true });

    expect(dry).toMatchObject({
      isError: false,
      body: { dryRun: true, events: [{ type: "ReviewItemReviewed" }] },
    });
    expect(await stored()).toEqual(before);
    expect((await items())[0]?.reviewed).toBeNull();

    const requestId = randomUUID();
    const first = await call("oversight_mark_reviewed", { itemId, requestId });
    const retried = await call("oversight_mark_reviewed", {
      itemId,
      requestId,
    });

    expect(first.body.events[0].id).toBe(requestId);
    expect(retried.body).toEqual({ ...first.body, repeated: true });
    expect(await rest("oversight_mark_reviewed", { itemId })).toEqual({
      status: 400,
      body: { error: "AlreadyReviewed" },
    });
    expect(
      await rest("oversight_mark_reviewed", { itemId: "nothing-flagged" }),
    ).toEqual({ status: 400, body: { error: "ReviewItemNotFound" } });
    expect(await rest("oversight_mark_reviewed", {})).toMatchObject({
      status: 400,
      body: { error: "InputInvalid", issues: [{ field: "itemId" }] },
    });
    expect((await stored()).length).toBe(before.length + 1);
  });
});

describe("the agent empties the Review List through the commands that resolve each item", () => {
  test("a missing price, a Seller's count, negative Stock, and Purchases pending costs leave it", async () => {
    const {
      call,
      recorded,
      product,
      betoCounts,
      betoSells,
      betoReceives,
      awaiting,
    } = await agent();
    // A Product without a Reference Price.
    const banco = await product("Banco de madera", null);
    // A Seller's Stock Count whose two lines differ from Stock.
    const sofa = await product("Sofá 3 puestos");
    const mesa = await product("Mesa de centro");
    await recorded("stock_record_count", {
      lines: [
        { productId: sofa, counted: 2 },
        { productId: mesa, counted: 2 },
      ],
    });
    const count = await betoCounts([
      { productId: sofa, counted: 3 },
      { productId: mesa, counted: 1 },
    ]);
    // Two Products whose Stock Beto's Sales took below zero.
    const lampara = await product("Lámpara de pie");
    const silla = await product("Silla Rimax");
    await recorded("stock_record_count", {
      lines: [
        { productId: lampara, counted: 1 },
        { productId: silla, counted: 0 },
      ],
    });
    const lamparaSale = await betoSells(lampara, 2);
    const sillaSale = await betoSells(silla, 1);
    // Two Purchases Beto received without costs, of Uncounted Products.
    const nevera = await product("Nevera 300 L");
    const comedor = await product("Comedor 4 puestos");
    const neveras = await betoReceives(nevera, 2);
    const comedores = await betoReceives(comedor, 1);

    expect(new Set(await awaiting())).toEqual(
      new Set([
        ["ProductWithoutReferencePrice", banco],
        ["StockCountToConfirm", count],
        ["NegativeStock", lamparaSale],
        ["NegativeStock", sillaSale],
        ["PurchasePendingCosts", neveras],
        ["PurchasePendingCosts", comedores],
      ]),
    );
    // None of these is cleared by marking it reviewed.
    const refusals = await Promise.all(
      (await call("oversight_review_list", {})).body.items.map(
        async ({ id }: { id: string }) =>
          (await call("oversight_mark_reviewed", { itemId: id })).body.error,
      ),
    );
    expect(new Set(refusals)).toEqual(
      new Set([
        "SetReferencePriceInstead",
        "ConfirmOrDiscardCountInstead",
        "CountOrAdjustStockInstead",
        "CompleteCostsInstead",
      ]),
    );

    await recorded("catalog_set_reference_price", {
      productId: banco,
      price: 180_000,
    });
    await recorded("stock_discard_count_line", {
      countId: count,
      productId: mesa,
      reason: "Beto no vio la mesa de la vitrina",
    });
    await recorded("stock_confirm_count", { countId: count });
    await recorded("stock_adjust", {
      productId: lampara,
      units: 2,
      reason: "Llegaron dos de la bodega",
    });
    await recorded("stock_record_count", {
      lines: [{ productId: silla, counted: 4 }],
    });
    await recorded("purchasing_complete_costs", {
      purchaseId: neveras,
      dueDate: "2027-02-01",
      lines: [{ productId: nevera, unitCost: 1_100_000 }],
    });
    await recorded("purchasing_void_purchase", {
      purchaseId: comedores,
      reason: "El comedor llegó rayado y se devolvió",
    });

    expect(await awaiting()).toEqual([]);
    const { body } = await call("stock_list", {});
    const stock = new Map(
      body.stock.map((s: { productId: string; quantity: number | null }) => [
        s.productId,
        s.quantity,
      ]),
    );
    expect(stock.get(sofa)).toBe(3);
    expect(stock.get(mesa)).toBe(2);
    expect(stock.get(lampara)).toBe(1);
    expect(stock.get(silla)).toBe(4);
  });
});

describe("a pending Refund is paid only on the phone", () => {
  test("it stays listed: marking it reviewed is refused, and no agent command pays it", async () => {
    const {
      api,
      call,
      rest,
      client,
      recorded,
      product,
      betoSells,
      awaiting,
      martaOnA,
    } = await agent();
    const lampara = await product("Lámpara de pie");
    await recorded("stock_record_count", {
      lines: [{ productId: lampara, counted: 2 }],
    });
    const sold = await betoSells(lampara, 1);
    // Marta reverses the Sale on her phone: the Customer is owed $ 500.000.
    const reversed = await reverseSale(api.ports, martaOnA, {
      saleId: sold,
      reason: "La lámpara no prendió",
      lines: [{ line: 0, restock: true }],
    });
    if (!reversed.ok) throw new Error(reversed.error.kind);
    const reversalId = reversed.reversal.id;
    api.clock.advanceMinutes(1);
    expect(await awaiting()).toEqual([["RefundPending", reversalId]]);
    const itemId = `RefundPending:${reversalId}`;

    const overMcp = await call("oversight_mark_reviewed", { itemId });
    const overRest = await rest("oversight_mark_reviewed", { itemId });

    expect(overMcp).toEqual({
      isError: true,
      body: { error: "PayRefundInstead" },
    });
    expect(overRest).toEqual({
      status: 400,
      body: { error: "PayRefundInstead" },
    });
    const { tools } = await client.listTools();
    expect(tools.filter(({ name }) => /refund/i.test(name))).toEqual([]);
    expect(
      await rest("sales_pay_refund", { reversalId, method: "cash" }),
    ).toEqual({
      status: 404,
      body: { error: "CommandNotFound", name: "sales_pay_refund" },
    });
    expect(await awaiting()).toEqual([["RefundPending", reversalId]]);
  });
});
