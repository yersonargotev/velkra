import { describe, expect, test } from "bun:test";

import { createProduct, type NewProductInput } from "@velkra/core/catalog";
import type { Ports } from "@velkra/core/events";
import type { Pesos } from "@velkra/core/money";
import {
  completePurchaseCosts,
  recordPurchase,
  recordPurchaseWithoutCosts,
  recordSupplier,
  recordSupplierReturn,
  voidPurchase,
} from "@velkra/core/purchasing";
import {
  estimatedMargin,
  listSales,
  recordLayawaySale,
  recordSale,
  type SaleLineInput,
} from "@velkra/core/sales";
import { adjustStock, listStock, recordStockCount } from "@velkra/core/stock";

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
  referencePrice: null,
};

/** A Store with a Supplier, a priced blender, and a priced Serialized TV, at 9:00 in Bogota. */
async function store() {
  const clock = fixedClock("2026-12-15T14:00:00Z");
  const { ports } = await inMemoryCore(clock);
  const product = async (name: string, extra: Partial<NewProductInput>) => {
    const created = await createProduct(ports, administrator, {
      ...blank,
      name,
      ...extra,
    });
    if (!created.ok) throw new Error("No Product.");
    return created.product.id;
  };
  const supplier = await recordSupplier(ports, administrator, {
    name: "Distribuidora Andina",
    phone: "310 555 1234",
    nit: "",
    notes: "",
  });
  if (!supplier.ok) throw new Error("No Supplier.");
  const supplierId = supplier.supplier.id;
  let minute = 0;
  /** Moves the clock a minute on, so each record follows the one before. */
  const tick = () =>
    clock.set(
      new Date(
        Date.parse("2026-12-15T14:00:00Z") + ++minute * 60_000,
      ).toISOString(),
    );
  return {
    ports,
    clock,
    tick,
    supplierId,
    blender: await product("Licuadora Oster", { referencePrice: 200_000 }),
    tv: await product("Televisor LG 50", {
      referencePrice: 2_000_000,
      serialized: true,
    }),
    /** The Administrator receives units at a unit cost. */
    buy: async (
      productId: string,
      quantity: number,
      unitCost: number,
      serials?: string[],
    ) => {
      tick();
      const result = await recordPurchase(ports, administrator, {
        supplierId,
        dueDate: null,
        lines: [
          {
            product: { id: productId },
            quantity,
            unitCost,
            ...(serials ? { serials } : {}),
          },
        ],
      });
      if (!result.ok) throw new Error(`No Purchase: ${result.error.kind}`);
      return result.purchase.id;
    },
    /** A Seller receives units without costs. */
    receive: async (
      productId: string,
      quantity: number,
      serials?: string[],
    ) => {
      tick();
      const result = await recordPurchaseWithoutCosts(ports, seller, {
        supplierId,
        lines: [
          {
            product: { id: productId },
            quantity,
            ...(serials ? { serials } : {}),
          },
        ],
      });
      if (!result.ok) throw new Error(`No receipt: ${result.error.kind}`);
      return result.purchase.id;
    },
    /** Sells one line in cash at its agreed price; the Sale's id. */
    sell: async (line: SaleLineInput) => {
      tick();
      const result = await recordSale(ports, administrator, {
        lines: [line],
        payments: [
          {
            method: "cash",
            amount: line.quantity * line.unitPrice,
            evidencePhoto: null,
          },
        ],
      });
      if (!result.ok) throw new Error(`No Sale: ${result.error.kind}`);
      return result.sale.id;
    },
  };
}

/** The Product Cost of the Sale's only line, as the Sale list reads it now. */
async function productCostOf(
  ports: Ports,
  saleId: string,
): Promise<number | null | undefined> {
  const sale = (await listSales(ports)).find(({ id }) => id === saleId);
  if (!sale) throw new Error("No Sale.");
  return sale.lines[0]?.productCost;
}

describe("Product Cost", () => {
  test("of a serialized unit is the exact cost of the Purchase that received it", async () => {
    const { ports, tv, buy, sell } = await store();
    await buy(tv, 1, 1_000_000, ["TV50-0091"]);
    await buy(tv, 1, 1_100_000, ["TV50-0777"]);

    const first = await sell({
      productId: tv,
      quantity: 1,
      unitPrice: 2_000_000,
      serials: ["TV50-0777"],
    });
    const both = await sell({
      productId: tv,
      quantity: 1,
      unitPrice: 2_000_000,
      serials: ["TV50-0091"],
    });

    expect(await productCostOf(ports, first)).toBe(1_100_000);
    expect(await productCostOf(ports, both)).toBe(1_000_000);
  });

  test("of a line with several serialized units adds each unit's exact cost", async () => {
    const { ports, tv, buy, sell } = await store();
    await buy(tv, 1, 1_000_000, ["TV50-0091"]);
    await buy(tv, 1, 1_100_000, ["TV50-0777"]);

    const sale = await sell({
      productId: tv,
      quantity: 2,
      unitPrice: 2_000_000,
      serials: ["TV50-0091", "TV50-0777"],
    });

    expect(await productCostOf(ports, sale)).toBe(2_100_000);
  });

  test("of other Products is the weighted average of the units in Stock with a known cost", async () => {
    const { ports, blender, buy, receive, sell } = await store();
    await buy(blender, 2, 100_000);
    await buy(blender, 2, 130_000);
    // Units received without costs take no part in the average.
    await receive(blender, 5);

    const sale = await sell({
      productId: blender,
      quantity: 2,
      unitPrice: 200_000,
    });

    expect(await productCostOf(ports, sale)).toBe(230_000);
  });

  test("weighs what is left in Stock after Sales against what is received next", async () => {
    const { ports, blender, buy, sell } = await store();
    await buy(blender, 4, 100_000);
    await sell({ productId: blender, quantity: 3, unitPrice: 200_000 });
    await buy(blender, 3, 140_000);

    const sale = await sell({
      productId: blender,
      quantity: 1,
      unitPrice: 200_000,
    });

    // One unit at 100.000 and three at 140.000.
    expect(await productCostOf(ports, sale)).toBe(130_000);
  });

  test("restarts the average from the next Purchase once Stock reaches zero", async () => {
    const { ports, blender, buy, sell } = await store();
    await buy(blender, 2, 100_000);
    await sell({ productId: blender, quantity: 2, unitPrice: 200_000 });
    await buy(blender, 1, 160_000);

    const sale = await sell({
      productId: blender,
      quantity: 1,
      unitPrice: 200_000,
    });

    expect(await productCostOf(ports, sale)).toBe(160_000);
  });

  test("restarts the average from the next Purchase once Stock goes negative", async () => {
    const { ports, blender, buy, sell } = await store();
    await buy(blender, 1, 100_000);
    const below = await sell({
      productId: blender,
      quantity: 2,
      unitPrice: 200_000,
    });
    await buy(blender, 3, 130_000);

    const sale = await sell({
      productId: blender,
      quantity: 1,
      unitPrice: 200_000,
    });

    // Until the next Purchase, the last average still stands.
    expect(await productCostOf(ports, below)).toBe(200_000);
    expect(await productCostOf(ports, sale)).toBe(130_000);
  });

  test("ignores Stock Adjustments", async () => {
    const { ports, blender, buy, sell, tick } = await store();
    tick();
    await recordStockCount(ports, administrator, {
      lines: [
        {
          productId: blender,
          counted: 0,
          notedAt: new Date("2026-12-15T14:00:30Z"),
        },
      ],
    });
    await buy(blender, 2, 100_000);
    tick();
    const adjusted = await adjustStock(ports, administrator, {
      productId: blender,
      units: -1,
      reason: "Llegó rota",
    });
    expect(adjusted.ok).toBe(true);
    await buy(blender, 2, 130_000);

    const sale = await sell({
      productId: blender,
      quantity: 1,
      unitPrice: 200_000,
    });

    expect(await productCostOf(ports, sale)).toBe(115_000);
  });

  test("leaves out a voided Purchase, while Sales before the void keep their cost", async () => {
    const { ports, blender, buy, sell, tick } = await store();
    await buy(blender, 2, 100_000);
    const mistaken = await buy(blender, 2, 300_000);
    const before = await sell({
      productId: blender,
      quantity: 1,
      unitPrice: 250_000,
    });
    tick();
    const voided = await voidPurchase(
      ports,
      administrator,
      { purchaseId: mistaken, reason: "Costo mal escrito" },
      () => listStock(ports),
    );
    expect(voided.ok).toBe(true);

    const after = await sell({
      productId: blender,
      quantity: 1,
      unitPrice: 250_000,
    });

    expect(await productCostOf(ports, before)).toBe(200_000);
    expect(await productCostOf(ports, after)).toBe(100_000);
  });

  test("draws units returned to the Supplier out of the average, as Sales do", async () => {
    const { ports, blender, buy, sell, tick } = await store();
    const first = await buy(blender, 2, 100_000);
    tick();
    const returned = await recordSupplierReturn(
      ports,
      administrator,
      { purchaseId: first, lines: [{ productId: blender, quantity: 2 }] },
      () => listStock(ports),
    );
    expect(returned.ok).toBe(true);
    // With every unit gone, the next Purchase restarts the average.
    await buy(blender, 1, 160_000);

    const sale = await sell({
      productId: blender,
      quantity: 1,
      unitPrice: 200_000,
    });

    expect(await productCostOf(ports, sale)).toBe(160_000);
  });

  test("rounds an average to whole pesos", async () => {
    const { ports, blender, buy, sell } = await store();
    await buy(blender, 1, 100_000);
    await buy(blender, 2, 100_001);

    const sale = await sell({
      productId: blender,
      quantity: 1,
      unitPrice: 200_000,
    });

    expect(await productCostOf(ports, sale)).toBe(100_001);
  });

  test("of a serialized unit stays exact while the average waits for a Purchase pending costs", async () => {
    const { ports, tv, buy, receive, sell } = await store();
    await buy(tv, 1, 1_000_000, ["TV50-0091"]);
    // A unit whose serial was left pending at receipt takes Stock to zero.
    await sell({
      productId: tv,
      quantity: 1,
      unitPrice: 2_000_000,
      serials: ["TV50-0500"],
    });
    await receive(tv, 1, ["TV50-0777"]);

    const sale = await sell({
      productId: tv,
      quantity: 1,
      unitPrice: 2_000_000,
      serials: ["TV50-0091"],
    });

    expect(await productCostOf(ports, sale)).toBe(1_000_000);
  });

  test("is unknown for units no Purchase gave a cost", async () => {
    const { ports, blender, tv, buy, sell } = await store();
    await buy(tv, 1, 1_000_000, ["TV50-0091"]);

    const blenderSale = await sell({
      productId: blender,
      quantity: 1,
      unitPrice: 200_000,
    });
    const tvSale = await sell({
      productId: tv,
      quantity: 1,
      unitPrice: 2_000_000,
      serials: ["TV50-9999"],
    });

    expect(await productCostOf(ports, blenderSale)).toBeNull();
    // A serial no Purchase received, as one left pending at receipt, takes
    // the Product's average.
    expect(await productCostOf(ports, tvSale)).toBe(1_000_000);
  });

  test("is fixed on the Sale Line: later Purchases never change it", async () => {
    const { ports, clock, blender, buy, sell, supplierId } = await store();
    await buy(blender, 2, 100_000);
    const sale = await sell({
      productId: blender,
      quantity: 1,
      unitPrice: 200_000,
    });
    await buy(blender, 2, 200_000);
    // A Purchase another phone made earlier, synced only now.
    clock.set("2026-12-15T14:00:30Z");
    await recordPurchase(ports, administrator, {
      supplierId,
      dueDate: null,
      lines: [{ product: { id: blender }, quantity: 10, unitCost: 50_000 }],
    });

    expect(await productCostOf(ports, sale)).toBe(100_000);
  });

  test("of units received without costs is filled once the Administrator completes them", async () => {
    const { ports, blender, tv, receive, buy, sell, tick } = await store();
    const blenders = await receive(blender, 3);
    const tvs = await receive(tv, 1, ["TV50-0091"]);
    const blenderSale = await sell({
      productId: blender,
      quantity: 2,
      unitPrice: 200_000,
    });
    const tvSale = await sell({
      productId: tv,
      quantity: 1,
      unitPrice: 2_000_000,
      serials: ["TV50-0091"],
    });
    expect(await productCostOf(ports, blenderSale)).toBeNull();
    expect(await productCostOf(ports, tvSale)).toBeNull();

    tick();
    expect(
      await completePurchaseCosts(ports, administrator, {
        purchaseId: blenders,
        dueDate: null,
        lines: [{ productId: blender, unitCost: 90_000 }],
      }),
    ).toEqual({ ok: true });
    expect(
      await completePurchaseCosts(ports, administrator, {
        purchaseId: tvs,
        dueDate: null,
        lines: [{ productId: tv, unitCost: 1_200_000 }],
      }),
    ).toEqual({ ok: true });

    expect(await productCostOf(ports, blenderSale)).toBe(180_000);
    expect(await productCostOf(ports, tvSale)).toBe(1_200_000);
    // The completed cost joins the average from then on.
    await buy(blender, 1, 120_000);
    const later = await sell({
      productId: blender,
      quantity: 1,
      unitPrice: 200_000,
    });
    expect(await productCostOf(ports, later)).toBe(105_000);
    expect(await productCostOf(ports, blenderSale)).toBe(180_000);
  });

  test("of a Sale after Stock ran out waits for the next Purchase's cost, even one received without it", async () => {
    const { ports, blender, buy, receive, sell, tick } = await store();
    await buy(blender, 1, 100_000);
    await sell({ productId: blender, quantity: 1, unitPrice: 200_000 });
    const pending = await receive(blender, 2);

    const sale = await sell({
      productId: blender,
      quantity: 1,
      unitPrice: 200_000,
    });
    expect(await productCostOf(ports, sale)).toBeNull();

    tick();
    await completePurchaseCosts(ports, administrator, {
      purchaseId: pending,
      dueDate: null,
      lines: [{ productId: blender, unitCost: 150_000 }],
    });
    expect(await productCostOf(ports, sale)).toBe(150_000);
  });
});

test("of a Layaway converted into a Sale is fixed the same way", async () => {
  const { ports, blender, buy, tick } = await store();
  await buy(blender, 2, 100_000);
  tick();

  const result = await recordLayawaySale(ports, administrator, {
    layawayId: "layaway-1",
    customerId: "customer-1",
    lines: [
      {
        productId: blender,
        quantity: 1,
        referencePrice: 200_000 as Pesos,
        unitPrice: 190_000 as Pesos,
      },
    ],
  });

  if (!result.ok) throw new Error("No Sale.");
  expect(await productCostOf(ports, result.sale.id)).toBe(100_000);
});

describe("Estimated Margin", () => {
  test("is the line's agreed price less its Product Cost, before any other cost", async () => {
    const { ports, blender, buy, sell } = await store();
    await buy(blender, 2, 120_000);
    await sell({ productId: blender, quantity: 2, unitPrice: 180_000 });

    const [sale] = await listSales(ports);
    const line = sale?.lines[0];
    if (!line) throw new Error("No line.");

    const margin = estimatedMargin(line);
    expect(margin).toMatchObject({ amount: 120_000 });
    expect(margin?.percent).toBeCloseTo(33.33, 2);
  });

  test("is unknown when the Product Cost is", async () => {
    const { ports, blender, sell } = await store();
    await sell({ productId: blender, quantity: 1, unitPrice: 200_000 });

    const [sale] = await listSales(ports);
    const line = sale?.lines[0];
    if (!line) throw new Error("No line.");

    expect(line.productCost).toBeNull();
    expect(estimatedMargin(line)).toBeNull();
  });
});
