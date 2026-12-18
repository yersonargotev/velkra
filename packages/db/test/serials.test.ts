import { describe, expect, test } from "bun:test";

import {
  createCategory,
  createProduct,
  type NewProductInput,
} from "@velkra/core/catalog";
import type { Ports } from "@velkra/core/events";
import {
  findSoldSerials,
  listSales,
  recordSale,
  type SaleLineInput,
} from "@velkra/core/sales";
import {
  confirmStockCount,
  listStock,
  listStockCounts,
  recordStockCount,
  serialsByProduct,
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
  referencePrice: 1_500_000,
};

/**
 * A Store with a serialized fridge, through its Category, and a sofa sold by
 * quantity, at 9:00 in Bogota.
 */
async function store() {
  const clock = fixedClock("2026-12-15T14:00:00Z");
  const { ports } = await inMemoryCore(clock);
  const fridges = await createCategory(ports, administrator, {
    name: "Neveras",
    attributes: [],
    serializedByDefault: true,
  });
  if (!fridges.ok) throw new Error("No Category.");
  const product = async (input: Partial<NewProductInput>) => {
    const created = await createProduct(ports, administrator, {
      ...blank,
      ...input,
    });
    if (!created.ok) throw new Error("No Product.");
    return created.product.id;
  };
  return {
    ports,
    clock,
    fridge: await product({
      name: "Nevera LG 300 L",
      categoryId: fridges.category.id,
    }),
    sofa: await product({ name: "Sofá Roma", referencePrice: 900_000 }),
  };
}

async function stockOf(ports: Ports, productId: string) {
  return (await listStock(ports)).find((s) => s.productId === productId);
}

function sell(ports: Ports, line: SaleLineInput) {
  return recordSale(ports, seller, {
    lines: [line],
    payments: [
      {
        method: "cash",
        amount: line.quantity * line.unitPrice,
        evidencePhoto: null,
      },
    ],
  });
}

describe("a Stock Count of a Serialized Product", () => {
  test("records the serial of each unit, or leaves it pending", async () => {
    const { ports, clock, fridge } = await store();

    const result = await recordStockCount(ports, administrator, {
      lines: [
        {
          productId: fridge,
          counted: 3,
          serials: [" lg300-4412 ", "LG300-4415", ""],
          notedAt: clock.now(),
        },
      ],
    });

    expect(result.ok).toBe(true);
    const [count] = await listStockCounts(ports);
    expect(count?.lines[0]).toMatchObject({
      counted: 3,
      serials: ["LG300-4412", "LG300-4415"],
    });
    expect(await stockOf(ports, fridge)).toEqual({
      productId: fridge,
      quantity: 3,
      negativeSince: null,
      serials: ["LG300-4412", "LG300-4415"],
      pendingSerials: 1,
    });
  });

  test("keeps a Seller's serials until the Administrator confirms the count", async () => {
    const { ports, clock, fridge } = await store();

    const recorded = await recordStockCount(ports, seller, {
      lines: [
        {
          productId: fridge,
          counted: 2,
          serials: ["LG300-4412"],
          notedAt: clock.now(),
        },
      ],
    });
    expect((await stockOf(ports, fridge))?.serials).toEqual([]);
    if (!recorded.ok) throw new Error("No count.");
    await confirmStockCount(ports, administrator, {
      countId: recorded.countId,
    });

    expect(await stockOf(ports, fridge)).toMatchObject({
      quantity: 2,
      serials: ["LG300-4412"],
      pendingSerials: 1,
    });
  });

  test("a recount of the same units fills in their pending serials", async () => {
    const { ports, clock, fridge } = await store();
    const count = (serials: string[]) =>
      recordStockCount(ports, administrator, {
        lines: [
          { productId: fridge, counted: 2, serials, notedAt: clock.now() },
        ],
      });
    await count(["LG300-4412"]);
    clock.set("2026-12-15T15:00:00Z");

    expect(await count(["LG300-4412", "LG300-4415"])).toMatchObject({
      ok: true,
      adjustments: 1,
    });
    expect(await stockOf(ports, fridge)).toMatchObject({
      quantity: 2,
      serials: ["LG300-4412", "LG300-4415"],
      pendingSerials: 0,
    });
    clock.set("2026-12-15T16:00:00Z");
    // Naming only serials Stock knows changes nothing.
    expect(await count(["LG300-4415"])).toMatchObject({ adjustments: 0 });
  });

  test("refuses more serials than units, a repeated serial, or serials on a Product sold by quantity", async () => {
    const { ports, clock, fridge, sofa } = await store();
    const count = (productId: string, counted: number, serials: string[]) =>
      recordStockCount(ports, administrator, {
        lines: [{ productId, counted, serials, notedAt: clock.now() }],
      });

    expect(await count(fridge, 1, ["A1", "A2"])).toEqual({
      ok: false,
      error: { kind: "MoreSerialsThanUnits", productId: fridge },
    });
    expect(await count(fridge, 2, ["A1", "a1"])).toEqual({
      ok: false,
      error: { kind: "SerialRepeated", serial: "A1" },
    });
    expect(await count(sofa, 1, ["S1"])).toEqual({
      ok: false,
      error: { kind: "ProductNotSerialized", productId: sofa },
    });
    expect(await listStockCounts(ports)).toEqual([]);
  });
});

describe("a Sale of a Serialized Product", () => {
  test("cannot confirm without the serial of each unit", async () => {
    const { ports, fridge } = await store();

    const refusals = await Promise.all(
      [undefined, [], [""], ["LG300-4412"]].map((serials) =>
        sell(ports, {
          productId: fridge,
          quantity: 2,
          unitPrice: 1_500_000,
          serials,
        }),
      ),
    );

    for (const refusal of refusals)
      expect(refusal).toEqual({
        ok: false,
        error: { kind: "SerialRequired", productId: fridge },
      });
    expect(await listSales(ports)).toEqual([]);
  });

  test("records each unit's serial and takes it out of Stock", async () => {
    const { ports, clock, fridge } = await store();
    await recordStockCount(ports, administrator, {
      lines: [
        {
          productId: fridge,
          counted: 3,
          serials: ["LG300-4412", "LG300-4415"],
          notedAt: clock.now(),
        },
      ],
    });

    const sold = await sell(ports, {
      productId: fridge,
      quantity: 2,
      unitPrice: 1_500_000,
      serials: ["lg300-4415", "LG300-9001"],
    });

    expect(sold.ok && sold.sale.lines[0]?.serials).toEqual([
      "LG300-4415",
      "LG300-9001",
    ]);
    // The new serial was a unit whose serial was pending.
    expect(await stockOf(ports, fridge)).toMatchObject({
      quantity: 1,
      serials: ["LG300-4412"],
      pendingSerials: 0,
    });
  });

  test("leaves out of Stock the serials sold after a count was noted and before it applied", async () => {
    const { ports, clock, fridge } = await store();
    const recorded = await recordStockCount(ports, seller, {
      lines: [
        {
          productId: fridge,
          counted: 2,
          serials: ["LG300-4412", "LG300-4415"],
          notedAt: clock.now(),
        },
      ],
    });
    clock.set("2026-12-15T15:00:00Z");
    await sell(ports, {
      productId: fridge,
      quantity: 1,
      unitPrice: 1_500_000,
      serials: ["LG300-4412"],
    });
    if (!recorded.ok) throw new Error("No count.");
    await confirmStockCount(ports, administrator, {
      countId: recorded.countId,
    });

    expect(await stockOf(ports, fridge)).toMatchObject({
      quantity: 1,
      serials: ["LG300-4415"],
      pendingSerials: 0,
    });
  });

  test("refuses a serial repeated in the Sale, or one this Device already sold", async () => {
    const { ports, fridge } = await store();
    const line = { productId: fridge, unitPrice: 1_500_000 };

    expect(
      await sell(ports, { ...line, quantity: 2, serials: ["X1", "x1"] }),
    ).toEqual({ ok: false, error: { kind: "SerialRepeated", serial: "X1" } });
    expect(
      (await sell(ports, { ...line, quantity: 1, serials: ["X1"] })).ok,
    ).toBe(true);
    expect(
      await sell(ports, { ...line, quantity: 1, serials: ["X1"] }),
    ).toEqual({
      ok: false,
      error: { kind: "SerialAlreadySold", serial: "X1" },
    });
  });

  test("a Product sold by quantity takes no serial", async () => {
    const { ports, sofa } = await store();

    expect(
      await sell(ports, {
        productId: sofa,
        quantity: 1,
        unitPrice: 900_000,
        serials: ["S1"],
      }),
    ).toEqual({
      ok: false,
      error: { kind: "ProductNotSerialized", productId: sofa },
    });
    const sold = await sell(ports, {
      productId: sofa,
      quantity: 1,
      unitPrice: 900_000,
    });
    expect(sold.ok && sold.sale.lines[0]?.serials).toEqual([]);
  });
});

describe("a sold serial", () => {
  test("finds its Sale by any part of the serial", async () => {
    const { ports, fridge, sofa } = await store();
    const sold = await sell(ports, {
      productId: fridge,
      quantity: 1,
      unitPrice: 1_500_000,
      serials: ["LG300-4412"],
    });
    await sell(ports, { productId: sofa, quantity: 1, unitPrice: 900_000 });
    if (!sold.ok) throw new Error("No Sale.");
    const sales = await listSales(ports);

    expect(findSoldSerials(sales, " lg300-4412")).toEqual([
      { serial: "LG300-4412", productId: fridge, sale: sold.sale },
    ]);
    expect(findSoldSerials(sales, "4412")).toHaveLength(1);
    expect(findSoldSerials(sales, "99")).toEqual([]);
    // Too short to tell one serial from another.
    expect(findSoldSerials(sales, "44")).toEqual([]);
  });

  test("still finds its Product in the catalog's search", async () => {
    const { ports, fridge, sofa } = await store();
    await sell(ports, {
      productId: fridge,
      quantity: 1,
      unitPrice: 1_500_000,
      serials: ["LG300-4412"],
    });
    const serials = serialsByProduct(
      await listStock(ports),
      await listSales(ports),
    );

    expect(serials.get(fridge)).toContain("LG300-4412");
    expect(serials.get(sofa)).toEqual([]);
  });
});
