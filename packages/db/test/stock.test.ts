import { describe, expect, test } from "bun:test";

import { createProduct, type NewProductInput } from "@velkra/core/catalog";
import type { Actor, Ports } from "@velkra/core/events";
import { markReviewed, reviewList } from "@velkra/core/oversight";
import {
  adjustStock,
  type AdjustStockError,
  confirmStockCount,
  countingProgress,
  type CountLineInput,
  discardCountLine,
  listStock,
  listStockCounts,
  recordStockCount,
  type RecordStockCountError,
} from "@velkra/core/stock";

import { administrator, fixedClock, inMemoryCore, seller } from "./support";

const blank: NewProductInput = {
  name: "",
  brand: "",
  reference: "",
  color: "",
  categoryId: null,
  attributes: [],
  photo: null,
  serialized: null,
  referencePrice: 1_000_000,
};

/** A Store with two Products, at 9:00 in Bogota. */
async function store() {
  const clock = fixedClock("2026-12-15T14:00:00Z");
  const { ports } = await inMemoryCore(clock);
  const product = async (name: string) => {
    const created = await createProduct(ports, administrator, {
      ...blank,
      name,
    });
    if (!created.ok) throw new Error("No Product.");
    return created.product.id;
  };
  return {
    ports,
    clock,
    fridge: await product("Nevera Haceb 260 L"),
    blender: await product("Licuadora Oster"),
  };
}

async function stockOf(ports: Ports, productId: string) {
  return (await listStock(ports)).find((s) => s.productId === productId)
    ?.quantity;
}

/** A count noted and recorded now. */
function lines(clock: { now(): Date }, counted: Record<string, number>) {
  return {
    lines: Object.entries(counted).map(([productId, quantity]) => ({
      productId,
      counted: quantity,
      notedAt: clock.now(),
    })),
  };
}

async function reasons(ports: Ports) {
  return (await reviewList(ports)).map((item) => item.flag.reason);
}

describe("an Uncounted Product", () => {
  test("has unknown Stock, never zero, until its first confirmed count", async () => {
    const { ports, fridge, blender } = await store();

    const unknown = { quantity: null, negativeSince: null };
    expect(await listStock(ports)).toMatchObject([
      { productId: blender, ...unknown },
      { productId: fridge, ...unknown },
    ]);
    expect(await countingProgress(ports)).toEqual({
      counted: 0,
      total: 2,
      suggested: [],
    });
  });

  test("cannot be adjusted: it is counted instead", async () => {
    const { ports, fridge } = await store();

    expect(
      await adjustStock(ports, administrator, {
        productId: fridge,
        units: -1,
        reason: "Rota",
      }),
    ).toEqual({ ok: false, error: { kind: "ProductUncounted" } });
  });
});

describe("the Administrator's own count", () => {
  test("applies at once, and counts toward the catalog's progress", async () => {
    const { ports, clock, fridge } = await store();

    const result = await recordStockCount(
      ports,
      administrator,
      lines(clock, { [fridge]: 3 }),
    );

    expect(result).toEqual({
      ok: true,
      countId: expect.any(String),
      adjustments: 1,
    });
    expect(await stockOf(ports, fridge)).toBe(3);
    expect((await countingProgress(ports)).counted).toBe(1);
    const [count] = await listStockCounts(ports);
    expect(count?.lines).toEqual([
      {
        productId: fridge,
        counted: 3,
        serials: [],
        recorded: null,
        notedAt: new Date("2026-12-15T14:00:00Z"),
        status: { state: "applied", stock: 3 },
      },
    ]);
    expect(count?.confirmed).toEqual({
      by: administrator.userId,
      at: new Date("2026-12-15T14:00:00Z"),
    });
    expect(await reasons(ports)).toEqual([]);
  });
});

describe("a Seller's count", () => {
  test("keeps the Stock recorded when each line was noted, and changes nothing until confirmed", async () => {
    const { ports, clock, fridge, blender } = await store();
    await recordStockCount(ports, administrator, lines(clock, { [fridge]: 3 }));

    clock.set("2026-12-15T15:00:00Z");
    const result = await recordStockCount(
      ports,
      seller,
      lines(clock, { [fridge]: 2, [blender]: 5 }),
    );

    expect(result).toEqual({
      ok: true,
      countId: expect.any(String),
      adjustments: 2,
    });
    expect(await stockOf(ports, fridge)).toBe(3);
    expect(await stockOf(ports, blender)).toBeNull();
    const count = (await listStockCounts(ports))[1];
    expect(count?.confirmed).toBeNull();
    expect(
      count?.lines.map(({ productId, counted, recorded, status }) => ({
        productId,
        counted,
        recorded,
        status,
      })),
    ).toEqual([
      {
        productId: fridge,
        counted: 2,
        recorded: 3,
        status: { state: "proposed", movedSinceNoted: 0 },
      },
      {
        productId: blender,
        counted: 5,
        recorded: null,
        status: { state: "proposed", movedSinceNoted: 0 },
      },
    ]);
  });

  test("enters the Review List until the Administrator confirms it", async () => {
    const { ports, clock, fridge, blender } = await store();
    const { countId } = (await recordStockCount(
      ports,
      seller,
      lines(clock, { [fridge]: 2, [blender]: 5 }),
    )) as { countId: string };

    const [item] = await reviewList(ports);
    expect(item?.flag).toEqual({
      reason: "StockCountToConfirm",
      adjustments: 2,
    });
    expect(item?.stockCount?.id).toBe(countId);
    expect(
      await markReviewed(ports, administrator, { itemId: item?.id ?? "" }),
    ).toEqual({ ok: false, error: { kind: "ConfirmOrDiscardCountInstead" } });
    expect(await confirmStockCount(ports, seller, { countId })).toEqual({
      ok: false,
      error: { kind: "AdministratorOnly" },
    });

    clock.set("2026-12-15T16:00:00Z");
    expect(await confirmStockCount(ports, administrator, { countId })).toEqual({
      ok: true,
      applied: 2,
    });

    expect(await stockOf(ports, fridge)).toBe(2);
    expect(await stockOf(ports, blender)).toBe(5);
    expect(await reasons(ports)).toEqual([]);
    expect(await confirmStockCount(ports, administrator, { countId })).toEqual({
      ok: false,
      error: { kind: "NothingToConfirm" },
    });
  });

  test("that matches recorded Stock proposes nothing and needs no review", async () => {
    const { ports, clock, fridge } = await store();
    await recordStockCount(ports, administrator, lines(clock, { [fridge]: 3 }));

    const result = await recordStockCount(
      ports,
      seller,
      lines(clock, { [fridge]: 3 }),
    );

    expect(result).toMatchObject({ ok: true, adjustments: 0 });
    expect((await listStockCounts(ports))[1]?.lines[0]?.status).toEqual({
      state: "matched",
    });
    expect(await reasons(ports)).toEqual([]);
  });

  test("loses a line the Administrator discards with a reason; she confirms the rest", async () => {
    const { ports, clock, fridge, blender } = await store();
    const { countId } = (await recordStockCount(
      ports,
      seller,
      lines(clock, { [fridge]: 2, [blender]: 5 }),
    )) as { countId: string };
    const discard = {
      countId,
      productId: fridge,
      reason: " Estaba en bodega ",
    };

    expect(
      await discardCountLine(ports, administrator, { ...discard, reason: " " }),
    ).toEqual({ ok: false, error: { kind: "ReasonMissing" } });
    expect(await discardCountLine(ports, seller, discard)).toEqual({
      ok: false,
      error: { kind: "AdministratorOnly" },
    });
    expect(await discardCountLine(ports, administrator, discard)).toEqual({
      ok: true,
    });
    expect(await discardCountLine(ports, administrator, discard)).toEqual({
      ok: false,
      error: { kind: "LineNotProposed" },
    });
    expect((await reviewList(ports))[0]?.flag).toEqual({
      reason: "StockCountToConfirm",
      adjustments: 1,
    });

    await confirmStockCount(ports, administrator, { countId });

    expect(await stockOf(ports, fridge)).toBeNull();
    expect(await stockOf(ports, blender)).toBe(5);
    expect((await listStockCounts(ports))[0]?.lines[0]?.status).toEqual({
      state: "discarded",
      reason: "Estaba en bodega",
      by: administrator.userId,
      at: new Date("2026-12-15T14:00:00Z"),
    });
  });

  test("leaves the Review List once every line is discarded", async () => {
    const { ports, clock, fridge } = await store();
    const { countId } = (await recordStockCount(
      ports,
      seller,
      lines(clock, { [fridge]: 2 }),
    )) as { countId: string };

    await discardCountLine(ports, administrator, {
      countId,
      productId: fridge,
      reason: "Error al anotar",
    });

    expect(await reasons(ports)).toEqual([]);
  });

  test.each<
    [
      string,
      { lines: CountLineInput[] },
      Exclude<
        RecordStockCountError,
        { serial: string } | { productId: string }
      >["kind"],
    ]
  >([
    ["nothing counted", { lines: [] }, "NothingCounted"],
    [
      "a count that is not a whole number",
      { lines: [{ productId: "p", counted: 1.5, notedAt: new Date() }] },
      "CountNotWholeNumber",
    ],
    [
      "a negative count",
      { lines: [{ productId: "p", counted: -1, notedAt: new Date() }] },
      "CountNotWholeNumber",
    ],
    [
      "an unknown Product",
      { lines: [{ productId: "p", counted: 1, notedAt: new Date() }] },
      "ProductNotFound",
    ],
  ])("is refused with %s", async (_, input, kind) => {
    const { ports } = await store();

    expect(await recordStockCount(ports, seller, input)).toEqual({
      ok: false,
      error: { kind },
    });
    expect(await listStockCounts(ports)).toEqual([]);
  });

  test("is refused when it counts one Product twice", async () => {
    const { ports, clock, fridge } = await store();

    expect(
      await recordStockCount(ports, seller, {
        lines: [
          { productId: fridge, counted: 1, notedAt: clock.now() },
          { productId: fridge, counted: 2, notedAt: clock.now() },
        ],
      }),
    ).toEqual({ ok: false, error: { kind: "ProductCountedTwice" } });
  });
});

describe("a count applied after it was noted", () => {
  test("replaces an adjustment recorded in between: the count is what was there", async () => {
    const { ports, clock, fridge } = await store();
    await recordStockCount(ports, administrator, lines(clock, { [fridge]: 5 }));
    clock.set("2026-12-15T15:00:00Z");
    const notedAt = clock.now();
    clock.set("2026-12-15T15:10:00Z");
    const { countId } = (await recordStockCount(ports, seller, {
      lines: [{ productId: fridge, counted: 7, notedAt }],
    })) as { countId: string };
    clock.set("2026-12-15T15:30:00Z");
    await adjustStock(ports, administrator, {
      productId: fridge,
      units: -2,
      reason: "Faltan",
    });

    const [line] = (await listStockCounts(ports))[1]?.lines ?? [];
    expect(line?.recorded).toBe(5);
    expect(line?.notedAt).toEqual(new Date("2026-12-15T15:00:00Z"));

    clock.set("2026-12-15T16:00:00Z");
    await confirmStockCount(ports, administrator, { countId });

    expect(await stockOf(ports, fridge)).toBe(7);
  });

  test("never overrides a count noted after it", async () => {
    const { ports, clock, fridge } = await store();
    const { countId } = (await recordStockCount(
      ports,
      seller,
      lines(clock, { [fridge]: 5 }),
    )) as { countId: string };
    clock.set("2026-12-15T15:00:00Z");
    await recordStockCount(ports, administrator, lines(clock, { [fridge]: 6 }));

    clock.set("2026-12-15T16:00:00Z");
    expect(await confirmStockCount(ports, administrator, { countId })).toEqual({
      ok: true,
      applied: 1,
    });

    expect(await stockOf(ports, fridge)).toBe(6);
    expect((await listStockCounts(ports))[0]?.lines[0]?.status).toEqual({
      state: "superseded",
    });
    expect(await reasons(ports)).toEqual([]);
  });
});

describe("a Stock Adjustment", () => {
  test("the Administrator corrects recorded Stock with a reason", async () => {
    const { ports, clock, fridge } = await store();
    await recordStockCount(ports, administrator, lines(clock, { [fridge]: 3 }));

    expect(
      await adjustStock(ports, administrator, {
        productId: fridge,
        units: -1,
        reason: " Llegó rota ",
      }),
    ).toEqual({ ok: true, stock: 2 });
    expect(await stockOf(ports, fridge)).toBe(2);
  });

  test.each<
    [
      string,
      Partial<{
        by: Actor;
        productId: string;
        units: number;
        reason: string;
      }>,
      AdjustStockError["kind"],
    ]
  >([
    ["by a Seller", { by: seller }, "AdministratorOnly"],
    ["of zero units", { units: 0 }, "UnitsNotWholeNumber"],
    ["of part of a unit", { units: 0.5 }, "UnitsNotWholeNumber"],
    ["without a reason", { reason: " " }, "ReasonMissing"],
    ["of an unknown Product", { productId: "nowhere" }, "ProductNotFound"],
  ])("is refused %s", async (_, change, kind) => {
    const { ports, clock, fridge } = await store();
    await recordStockCount(ports, administrator, lines(clock, { [fridge]: 3 }));
    const { by = administrator, ...input } = {
      productId: fridge,
      units: -1,
      reason: "Rota",
      ...change,
    };

    expect(await adjustStock(ports, by, input)).toEqual({
      ok: false,
      error: { kind },
    });
    expect(await stockOf(ports, fridge)).toBe(3);
  });
});

describe("negative Stock", () => {
  test("enters the Review List until a count raises it", async () => {
    const { ports, clock, fridge } = await store();
    await recordStockCount(ports, administrator, lines(clock, { [fridge]: 1 }));
    clock.set("2026-12-15T15:00:00Z");
    await adjustStock(ports, administrator, {
      productId: fridge,
      units: -3,
      reason: "Faltan",
    });

    expect(
      (await listStock(ports)).find((s) => s.productId === fridge),
    ).toMatchObject({ quantity: -2, negativeSince: expect.any(String) });
    const [item] = await reviewList(ports);
    expect(item?.flag).toEqual({ reason: "NegativeStock", quantity: -2 });
    expect(item?.product?.id).toBe(fridge);
    expect(item?.record.type).toBe("StockAdjusted");
    expect(
      await markReviewed(ports, administrator, { itemId: item?.id ?? "" }),
    ).toEqual({ ok: false, error: { kind: "CountOrAdjustStockInstead" } });

    clock.set("2026-12-15T16:00:00Z");
    await recordStockCount(ports, administrator, lines(clock, { [fridge]: 0 }));

    expect(await stockOf(ports, fridge)).toBe(0);
    expect(await reasons(ports)).toEqual([]);
  });
});
