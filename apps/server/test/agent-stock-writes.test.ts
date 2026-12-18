import { describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import { recordStockCount } from "@velkra/core/stock";

import { connectedAgent } from "./agent-login";

/** Every Stock write agents reach, by the name both MCP and REST answer to. */
const WRITES = [
  "stock_record_count",
  "stock_confirm_count",
  "stock_discard_count_line",
  "stock_adjust",
];

/** Claude Code connected to Marta's Store, which sells a sofa and a table nobody has counted yet. */
async function agent() {
  const setup = await connectedAgent();
  const { call, api, beto, b } = setup;
  const created = async (name: string) =>
    String((await call("catalog_create_product", { name })).body.events[0].id);
  const sofa = await created("Sofá 3 puestos");
  const mesa = await created("Mesa de centro");

  /**
   * Beto counts on his phone: blind, so each difference awaits Marta. A
   * minute passes before and after, as the Store's clock fixes the order.
   */
  async function betoCounts(lines: { productId: string; counted: number }[]) {
    api.clock.advanceMinutes(1);
    const counted = await recordStockCount(
      api.ports,
      { userId: beto.id, role: "seller", deviceId: b.deviceId },
      { lines: lines.map((line) => ({ ...line, notedAt: api.clock.now() })) },
    );
    if (!counted.ok) throw new Error(counted.error.kind);
    api.clock.advanceMinutes(1);
    return counted.countId;
  }

  /** The Stock read an agent gets: each Product's quantity, by its id. */
  async function stock() {
    const { body } = await call("stock_list", {});
    return new Map(
      body.stock.map((s: { productId: string; quantity: number | null }) => [
        s.productId,
        s.quantity,
      ]),
    );
  }

  /** The Stock Counts read an agent gets, by their ids. */
  async function counts() {
    const { body } = await call("stock_list_counts", {});
    // oxlint-disable-next-line typescript/no-explicit-any
    return new Map(body.counts.map((count: any) => [count.id, count]));
  }

  return { ...setup, sofa, mesa, betoCounts, stock, counts };
}

describe("Stock's writes are MCP tools that are not read-only", () => {
  test("each is listed with its dry run and request id, destructive only where it discards", async () => {
    const { client } = await agent();

    const { tools } = await client.listTools();

    const writes = tools.filter(
      ({ name, annotations }) =>
        annotations?.readOnlyHint === false && name.startsWith("stock_"),
    );
    expect(writes.map(({ name }) => name)).toEqual(WRITES);
    for (const tool of writes) {
      expect(tool.annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: tool.name === "stock_discard_count_line",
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

describe("the Administrator's count, through her agent, applies at once as hers does", () => {
  test("a count sets the Stock of Uncounted Products, and a matching recount changes nothing", async () => {
    const { call, rest, sofa, mesa, stock, counts, agentConnectionId, marta } =
      await agent();
    expect(await stock()).toEqual(
      new Map([
        [sofa, null],
        [mesa, null],
      ]),
    );

    const counted = await call("stock_record_count", {
      lines: [
        { productId: sofa, counted: 4 },
        { productId: mesa, counted: 0 },
      ],
    });

    expect(counted).toMatchObject({
      isError: false,
      body: {
        dryRun: false,
        events: [
          { type: "StockCountRecorded", userId: marta.id },
          { type: "StockCountConfirmed", deviceId: agentConnectionId },
        ],
      },
    });
    const countId = counted.body.events[0].id;
    expect(counted.body.events[1].payload).toEqual({ countId });
    expect(await stock()).toEqual(
      new Map([
        [sofa, 4],
        [mesa, 0],
      ]),
    );
    expect((await counts()).get(countId)).toMatchObject({
      recordedBy: marta.id,
      confirmed: { by: marta.id },
      lines: [
        {
          productId: sofa,
          counted: 4,
          recorded: null,
          status: { state: "applied", stock: 4 },
        },
        {
          productId: mesa,
          counted: 0,
          recorded: null,
          status: { state: "applied", stock: 0 },
        },
      ],
    });

    const recount = await rest("stock_record_count", {
      lines: [{ productId: sofa, counted: 4 }],
    });

    expect(recount.status).toBe(200);
    expect(
      recount.body.events.map(({ type }: { type: string }) => type),
    ).toEqual(["StockCountRecorded"]);
    expect((await stock()).get(sofa)).toBe(4);
  });

  test("a line keeps when it was noted, which may be earlier than the call", async () => {
    const { call, api, sofa, stock } = await agent();
    const notedAt = api.clock.now().toISOString();
    api.clock.advanceMinutes(30);

    await call("stock_record_count", {
      lines: [{ productId: sofa, counted: 3, notedAt }],
    });

    const { body } = await call("stock_list_counts", {});
    expect(body.counts[0].lines[0]).toMatchObject({
      notedAt,
      status: { state: "applied", stock: 3 },
    });
    expect((await stock()).get(sofa)).toBe(3);
  });
});

describe("the Administrator settles a Seller's proposed Stock Adjustments through her agent", () => {
  test("confirming applies each proposed adjustment", async () => {
    const { call, sofa, mesa, betoCounts, stock, counts, marta } =
      await agent();
    const countId = await betoCounts([
      { productId: sofa, counted: 2 },
      { productId: mesa, counted: 1 },
    ]);
    expect((await counts()).get(countId)).toMatchObject({
      confirmed: null,
      lines: [
        { status: { state: "proposed" } },
        { status: { state: "proposed" } },
      ],
    });
    expect((await stock()).get(sofa)).toBeNull();

    const confirmed = await call("stock_confirm_count", { countId });

    expect(confirmed).toMatchObject({
      isError: false,
      body: {
        events: [{ type: "StockCountConfirmed", payload: { countId } }],
      },
    });
    expect(await stock()).toEqual(
      new Map([
        [sofa, 2],
        [mesa, 1],
      ]),
    );
    expect((await counts()).get(countId)).toMatchObject({
      confirmed: { by: marta.id },
      lines: [
        { status: { state: "applied", stock: 2 } },
        { status: { state: "applied", stock: 1 } },
      ],
    });
  });

  test("discarding one keeps the Stock, and confirming applies the rest", async () => {
    const { call, rest, api, sofa, mesa, betoCounts, stock, counts, marta } =
      await agent();
    await call("stock_record_count", {
      lines: [
        { productId: sofa, counted: 5 },
        { productId: mesa, counted: 2 },
      ],
    });
    const countId = await betoCounts([
      { productId: sofa, counted: 3 },
      { productId: mesa, counted: 1 },
    ]);

    const discarded = await rest("stock_discard_count_line", {
      countId,
      productId: sofa,
      reason: "  Contó solo la bodega  ",
    });

    expect(discarded).toMatchObject({
      status: 200,
      body: {
        events: [
          {
            type: "StockCountLineDiscarded",
            payload: {
              countId,
              productId: sofa,
              reason: "Contó solo la bodega",
            },
            corrects: countId,
          },
        ],
      },
    });
    expect((await stock()).get(sofa)).toBe(5);
    api.clock.advanceMinutes(1);
    expect((await counts()).get(countId)).toMatchObject({
      lines: [
        {
          productId: sofa,
          status: {
            state: "discarded",
            reason: "Contó solo la bodega",
            by: marta.id,
          },
        },
        { productId: mesa, status: { state: "proposed" } },
      ],
    });

    await call("stock_confirm_count", { countId });

    expect(await stock()).toEqual(
      new Map([
        [sofa, 5],
        [mesa, 1],
      ]),
    );
  });
});

describe("the Administrator records a reasoned Stock Adjustment through her agent", () => {
  test("an adjustment moves a counted Product's Stock by its units", async () => {
    const { call, api, sofa, stock } = await agent();
    await call("stock_record_count", {
      lines: [{ productId: sofa, counted: 4 }],
    });
    api.clock.advanceMinutes(1);

    const adjusted = await call("stock_adjust", {
      productId: sofa,
      units: -1,
      reason: "Llegó con el brazo roto",
    });

    expect(adjusted).toMatchObject({
      isError: false,
      body: {
        events: [
          {
            type: "StockAdjusted",
            payload: {
              productId: sofa,
              units: -1,
              reason: "Llegó con el brazo roto",
            },
          },
        ],
      },
    });
    expect((await stock()).get(sofa)).toBe(3);
  });
});

describe("Stock's refusals come back structured, as on the phone", () => {
  test("a count, a confirmation, a discard, and an adjustment each refuse as core does", async () => {
    const { call, rest, sofa, mesa, betoCounts, stored } = await agent();
    await call("stock_record_count", {
      lines: [{ productId: sofa, counted: 4 }],
    });
    const countId = await betoCounts([{ productId: sofa, counted: 3 }]);
    const matched = await betoCounts([{ productId: sofa, counted: 4 }]);
    const before = await stored();

    const refusals = await Promise.all([
      rest("stock_record_count", { lines: [] }),
      rest("stock_record_count", {
        lines: [{ productId: sofa, counted: 1.5 }],
      }),
      rest("stock_record_count", { lines: [{ productId: sofa, counted: -1 }] }),
      rest("stock_record_count", {
        lines: [
          { productId: sofa, counted: 1 },
          { productId: sofa, counted: 2 },
        ],
      }),
      rest("stock_record_count", {
        lines: [{ productId: randomUUID(), counted: 1 }],
      }),
      rest("stock_confirm_count", { countId: randomUUID() }),
      rest("stock_confirm_count", { countId: matched }),
      rest("stock_discard_count_line", {
        countId,
        productId: sofa,
        reason: " ",
      }),
      rest("stock_discard_count_line", {
        countId,
        productId: mesa,
        reason: "No la contó",
      }),
      rest("stock_adjust", { productId: sofa, units: 0, reason: "Nada" }),
      rest("stock_adjust", { productId: sofa, units: 0.5, reason: "Media" }),
      rest("stock_adjust", { productId: sofa, units: 1, reason: "" }),
      rest("stock_adjust", { productId: mesa, units: 1, reason: "Apareció" }),
      rest("stock_adjust", { productId: randomUUID(), units: 1, reason: "?" }),
    ]);

    expect(refusals.map(({ body }) => body.error)).toEqual([
      "NothingCounted",
      "CountNotWholeNumber",
      "CountNotWholeNumber",
      "ProductCountedTwice",
      "ProductNotFound",
      "StockCountNotFound",
      "NothingToConfirm",
      "ReasonMissing",
      "LineNotProposed",
      "UnitsNotWholeNumber",
      "UnitsNotWholeNumber",
      "ReasonMissing",
      "ProductUncounted",
      "ProductNotFound",
    ]);
    for (const { status } of refusals) expect(status).toBe(400);
    expect(await stored()).toEqual(before);

    const overMcp = await call("stock_adjust", {
      productId: mesa,
      units: 1,
      reason: "Apareció",
    });
    expect(overMcp).toEqual({
      isError: true,
      body: { error: "ProductUncounted" },
    });
  });

  test("an invalid input names its field", async () => {
    const { rest, sofa } = await agent();

    const invalid = await rest("stock_record_count", {
      lines: [{ productId: sofa, counted: 1, notedAt: "ayer" }],
    });

    expect(invalid).toMatchObject({
      status: 400,
      body: { error: "InputInvalid", issues: [{ field: "lines.0.notedAt" }] },
    });
  });
});

describe("Stock's writes take dry runs and request ids as the catalog's do", () => {
  test("a count's dry run answers both events it would record, and records nothing", async () => {
    const { call, rest, sofa, stored, stock } = await agent();
    const requestId = randomUUID();
    const before = await stored();

    const dry = await call("stock_record_count", {
      lines: [{ productId: sofa, counted: 4 }],
      requestId,
      dryRun: true,
    });

    expect(dry.body).toMatchObject({
      dryRun: true,
      events: [
        { id: requestId, type: "StockCountRecorded" },
        { type: "StockCountConfirmed", payload: { countId: requestId } },
      ],
    });
    expect(await stored()).toEqual(before);
    expect((await stock()).get(sofa)).toBeNull();

    const real = await rest("stock_record_count", {
      lines: [{ productId: sofa, counted: 4 }],
      requestId,
    });
    const again = await rest("stock_record_count", {
      lines: [{ productId: sofa, counted: 4 }],
      requestId,
    });

    expect(real.body).toEqual({ ...dry.body, dryRun: false });
    expect(again.body).toEqual({ ...real.body, repeated: true });
    expect(await stored()).toHaveLength(before.length + 2);
    expect((await stock()).get(sofa)).toBe(4);
  });

  test("a confirmation, a discard, and an adjustment each dry-run, and record once per request id", async () => {
    const { call, rest, api, sofa, mesa, betoCounts, stored, stock } =
      await agent();
    await call("stock_record_count", {
      lines: [{ productId: sofa, counted: 4 }],
    });
    const toConfirm = await betoCounts([{ productId: sofa, counted: 2 }]);
    const toDiscard = await betoCounts([{ productId: mesa, counted: 7 }]);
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
      "stock_confirm_count",
      { countId: toConfirm },
      "StockCountConfirmed",
    );
    await oncePerRequest(
      "stock_discard_count_line",
      { countId: toDiscard, productId: mesa, reason: "Repetido" },
      "StockCountLineDiscarded",
    );
    await oncePerRequest(
      "stock_adjust",
      { productId: sofa, units: 3, reason: "Devolución del proveedor" },
      "StockAdjusted",
    );
    expect(await stock()).toEqual(
      new Map([
        [sofa, 5],
        [mesa, null],
      ]),
    );
  });

  test("a dry run answers the refusal a real call would get", async () => {
    const { rest, mesa, stored } = await agent();
    const before = await stored();

    const dry = await rest("stock_adjust", {
      productId: mesa,
      units: 1,
      reason: "Apareció",
      dryRun: true,
    });

    expect(dry).toEqual({ status: 400, body: { error: "ProductUncounted" } });
    expect(await stored()).toEqual(before);
  });
});
