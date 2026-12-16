import { describe, expect, test } from "bun:test";

import {
  createTransferAccount,
  deactivateTransferAccount,
} from "@velkra/core/cash";
import { createProduct, type NewProductInput } from "@velkra/core/catalog";
import type { Ports } from "@velkra/core/events";
import { readPhoto } from "@velkra/core/photos";
import {
  discountPercent,
  listSales,
  recordSale,
  type RecordSaleError,
  type SaleInput,
} from "@velkra/core/sales";
import {
  confirmStockCount,
  countingProgress,
  listStock,
  listStockCounts,
  recordStockCount,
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
  referencePrice: null,
};

const PHOTO = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

/** A Store with a priced fridge and blender, an unpriced sofa, and Nequi, at 9:00 in Bogota. */
async function store() {
  const clock = fixedClock("2026-12-15T14:00:00Z");
  const { ports } = await inMemoryCore(clock);
  const product = async (name: string, referencePrice: number | null) => {
    const created = await createProduct(ports, administrator, {
      ...blank,
      name,
      referencePrice,
    });
    if (!created.ok) throw new Error("No Product.");
    return created.product.id;
  };
  const nequi = await createTransferAccount(ports, administrator, {
    name: "Nequi",
  });
  if (!nequi.ok) throw new Error("No Nequi.");
  return {
    ports,
    clock,
    fridge: await product("Nevera Haceb 260 L", 1_500_000),
    blender: await product("Licuadora Oster", 200_000),
    sofa: await product("Sofá Roma", null),
    nequi: nequi.item.id,
  };
}

async function stockOf(ports: Ports, productId: string) {
  return (await listStock(ports)).find((s) => s.productId === productId)
    ?.quantity;
}

function cash(amount: number) {
  return { method: "cash", amount, evidencePhoto: null } as const;
}

describe("a Sale", () => {
  test("records each line's quantity, Reference Price, and agreed unit price", async () => {
    const { ports, fridge, blender } = await store();

    const result = await recordSale(ports, seller, {
      lines: [
        { productId: fridge, quantity: 1, unitPrice: 1_350_000 },
        { productId: blender, quantity: 2, unitPrice: 200_000 },
      ],
      payments: [cash(1_750_000)],
    });

    const sales = await listSales(ports);
    expect(sales).toHaveLength(1);
    expect(sales[0]).toMatchObject({
      id: expect.any(String),
      lines: [
        {
          productId: fridge,
          quantity: 1,
          referencePrice: 1_500_000,
          unitPrice: 1_350_000,
        },
        {
          productId: blender,
          quantity: 2,
          referencePrice: 200_000,
          unitPrice: 200_000,
        },
      ],
      payments: [{ method: "cash", amount: 1_750_000, evidencePhotoId: null }],
      total: 1_750_000,
      recordedAt: new Date("2026-12-15T14:00:00Z"),
      recordedBy: seller.userId,
      deviceId: seller.deviceId,
    });
    if (!result.ok) throw new Error("The Sale was refused.");
    expect(sales).toEqual([result.sale]);
  });

  test("shows each Discount as a percentage of the Reference Price", () => {
    expect(discountPercent(1_500_000, 1_350_000)).toBe(10);
    expect(discountPercent(200_000, 200_000)).toBe(0);
    expect(discountPercent(200_000, 210_000)).toBe(-5);
  });

  test("may agree a price above the Reference Price", async () => {
    const { ports, blender } = await store();

    const result = await recordSale(ports, seller, {
      lines: [{ productId: blender, quantity: 1, unitPrice: 230_000 }],
      payments: [cash(230_000)],
    });

    expect(result.ok && result.sale.lines[0]).toMatchObject({
      referencePrice: 200_000,
      unitPrice: 230_000,
    });
  });

  test("splits its payment across cash and Transfer Accounts, a transfer with its evidence", async () => {
    const { ports, fridge, nequi } = await store();

    const result = await recordSale(ports, seller, {
      lines: [{ productId: fridge, quantity: 1, unitPrice: 1_500_000 }],
      payments: [
        cash(500_000),
        {
          method: { transferAccountId: nequi },
          amount: 1_000_000,
          evidencePhoto: PHOTO,
        },
      ],
    });

    const [sale] = await listSales(ports);
    expect(result.ok).toBe(true);
    expect(
      await readPhoto(ports, sale?.payments[1]?.evidencePhotoId ?? ""),
    ).toBe(PHOTO);
    expect(sale?.payments).toMatchObject([
      { method: "cash", amount: 500_000, evidencePhotoId: null },
      {
        method: { id: nequi, name: "Nequi" },
        amount: 1_000_000,
        evidencePhotoId: expect.any(String),
      },
    ]);
  });

  test("confirms only when the payments exactly equal the total", async () => {
    const { ports, blender, nequi } = await store();
    const line = { productId: blender, quantity: 1, unitPrice: 200_000 };
    const transfer = (amount: number) => ({
      method: { transferAccountId: nequi },
      amount,
      evidencePhoto: null,
    });

    expect(
      await recordSale(ports, seller, {
        lines: [line],
        payments: [cash(50_000), transfer(100_000)],
      }),
    ).toMatchObject({
      ok: false,
      error: { kind: "PaymentsDoNotMatchTotal", total: 200_000, paid: 150_000 },
    });
    expect(
      await recordSale(ports, seller, {
        lines: [line],
        payments: [cash(250_000)],
      }),
    ).toMatchObject({
      ok: false,
      error: { kind: "PaymentsDoNotMatchTotal", total: 200_000, paid: 250_000 },
    });
    expect(await listSales(ports)).toEqual([]);
  });

  test("of a Product without a Reference Price is refused until the Administrator sets it", async () => {
    const { ports, sofa } = await store();
    const input: SaleInput = {
      lines: [{ productId: sofa, quantity: 1, unitPrice: 900_000 }],
      payments: [cash(900_000)],
    };

    expect(await recordSale(ports, administrator, input)).toEqual({
      ok: false,
      error: { kind: "ReferencePriceMissing", productId: sofa },
    });
    expect(await listSales(ports)).toEqual([]);
  });

  test.each<
    [
      string,
      (s: Awaited<ReturnType<typeof store>>) => SaleInput,
      RecordSaleError["kind"],
    ]
  >([
    ["without lines", () => ({ lines: [], payments: [cash(1)] }), "NoLines"],
    [
      "with a quantity of zero",
      ({ blender }) => ({
        lines: [{ productId: blender, quantity: 0, unitPrice: 200_000 }],
        payments: [cash(200_000)],
      }),
      "QuantityNotWholeNumber",
    ],
    [
      "with part of a unit",
      ({ blender }) => ({
        lines: [{ productId: blender, quantity: 1.5, unitPrice: 200_000 }],
        payments: [cash(300_000)],
      }),
      "QuantityNotWholeNumber",
    ],
    [
      "with a price of zero",
      ({ blender }) => ({
        lines: [{ productId: blender, quantity: 1, unitPrice: 0 }],
        payments: [cash(1)],
      }),
      "PriceNotPositivePesos",
    ],
    [
      "with an unknown Product",
      () => ({
        lines: [{ productId: "nowhere", quantity: 1, unitPrice: 1 }],
        payments: [cash(1)],
      }),
      "ProductNotFound",
    ],
    [
      "without payments",
      ({ blender }) => ({
        lines: [{ productId: blender, quantity: 1, unitPrice: 200_000 }],
        payments: [],
      }),
      "NoPayments",
    ],
    [
      "with a payment of zero",
      ({ blender }) => ({
        lines: [{ productId: blender, quantity: 1, unitPrice: 200_000 }],
        payments: [cash(200_000), cash(0)],
      }),
      "PaymentNotPositivePesos",
    ],
    [
      "paying cash twice",
      ({ blender }) => ({
        lines: [{ productId: blender, quantity: 1, unitPrice: 200_000 }],
        payments: [cash(100_000), cash(100_000)],
      }),
      "PaymentMethodRepeated",
    ],
    [
      "with an unknown Transfer Account",
      ({ blender }) => ({
        lines: [{ productId: blender, quantity: 1, unitPrice: 200_000 }],
        payments: [
          {
            method: { transferAccountId: "nowhere" },
            amount: 200_000,
            evidencePhoto: null,
          },
        ],
      }),
      "TransferAccountUnavailable",
    ],
    [
      "with evidence on cash",
      ({ blender }) => ({
        lines: [{ productId: blender, quantity: 1, unitPrice: 200_000 }],
        payments: [{ method: "cash", amount: 200_000, evidencePhoto: PHOTO }],
      }),
      "EvidenceOnCash",
    ],
    [
      "with evidence that is not a photo",
      ({ blender, nequi }) => ({
        lines: [{ productId: blender, quantity: 1, unitPrice: 200_000 }],
        payments: [
          {
            method: { transferAccountId: nequi },
            amount: 200_000,
            evidencePhoto: "not a photo",
          },
        ],
      }),
      "PhotoInvalid",
    ],
  ])("is refused %s, recording nothing", async (_, input, kind) => {
    const s = await store();

    const result = await recordSale(s.ports, seller, input(s));

    expect(result).toMatchObject({ ok: false, error: { kind } });
    expect(await listSales(s.ports)).toEqual([]);
  });

  test("is refused through a deactivated Transfer Account", async () => {
    const { ports, blender, nequi } = await store();
    await deactivateTransferAccount(ports, administrator, { id: nequi });

    expect(
      await recordSale(ports, seller, {
        lines: [{ productId: blender, quantity: 1, unitPrice: 200_000 }],
        payments: [
          {
            method: { transferAccountId: nequi },
            amount: 200_000,
            evidencePhoto: null,
          },
        ],
      }),
    ).toEqual({ ok: false, error: { kind: "TransferAccountUnavailable" } });
  });
});

describe("selling", () => {
  test("decrements known Stock and never blocks, even below zero", async () => {
    const { ports, clock, fridge } = await store();
    await recordStockCount(ports, administrator, {
      lines: [{ productId: fridge, counted: 1, notedAt: clock.now() }],
    });

    clock.set("2026-12-15T15:00:00Z");
    const sold = await recordSale(ports, seller, {
      lines: [{ productId: fridge, quantity: 2, unitPrice: 1_500_000 }],
      payments: [cash(3_000_000)],
    });

    expect(sold.ok).toBe(true);
    expect(await stockOf(ports, fridge)).toBe(-1);
  });

  test("leaves an Uncounted Product unknown, and suggests counting it", async () => {
    const { ports, blender } = await store();

    await recordSale(ports, seller, {
      lines: [{ productId: blender, quantity: 3, unitPrice: 200_000 }],
      payments: [cash(600_000)],
    });

    expect(await stockOf(ports, blender)).toBeNull();
    expect((await countingProgress(ports)).suggested).toEqual([
      { productId: blender, moved: 3 },
    ]);
  });

  test("after a count was noted is taken off when the count is applied", async () => {
    const { ports, clock, blender } = await store();
    const { countId } = (await recordStockCount(ports, seller, {
      lines: [{ productId: blender, counted: 5, notedAt: clock.now() }],
    })) as { countId: string };
    clock.set("2026-12-15T15:00:00Z");
    await recordSale(ports, seller, {
      lines: [{ productId: blender, quantity: 2, unitPrice: 200_000 }],
      payments: [cash(400_000)],
    });

    clock.set("2026-12-15T16:00:00Z");
    await confirmStockCount(ports, administrator, { countId });

    expect(await stockOf(ports, blender)).toBe(3);
    expect((await listStockCounts(ports))[0]?.lines[0]?.status).toEqual({
      state: "applied",
      stock: 3,
    });
  });
});
