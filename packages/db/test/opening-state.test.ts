import { describe, expect, test } from "bun:test";

import {
  createFirstAdministrator,
  createUser,
  designateRegisterDevice,
} from "@velkra/core/access";
import {
  createProduct,
  listProducts,
  type NewProductInput,
} from "@velkra/core/catalog";
import { recordCustomer } from "@velkra/core/customers";
import { confirmDailyClose, openDailyClose } from "@velkra/core/daily-close";
import type { Actor } from "@velkra/core/events";
import {
  layawayState,
  listLayaways,
  recordInstallment,
} from "@velkra/core/layaways";
import {
  confirmOpeningState,
  openingState,
  type OpeningStateInput,
} from "@velkra/core/opening-state";
import { reviewList } from "@velkra/core/oversight";
import {
  applySupplierAdvance,
  listPayables,
  listSupplierAdvances,
  payablesOverview,
  recordPurchase,
  recordSupplier,
  recordSupplierPayment,
} from "@velkra/core/purchasing";
import { listSales, recordSale } from "@velkra/core/sales";
import {
  countingProgress,
  listStock,
  recordStockCount,
} from "@velkra/core/stock";

import { businessEvents } from "../src/schema";
import { fixedClock, inMemoryCore, sequentialIds } from "./support";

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

/** Nothing in the Opening State but its cash. */
const nothing: OpeningStateInput = {
  openingCash: 0,
  layaways: [],
  payables: [],
  advances: [],
  unitCosts: [],
};

/**
 * A Store about to adopt Velkra, at 9:00 in Bogota on 15 December 2026: the
 * Administrator Marta, the Seller Beto, the Register Device, a Supplier, a
 * priced fridge and blender, a Serialized TV, and Laura, a Customer with an
 * identity document, beside Pedro, who has none.
 */
async function store() {
  const clock = fixedClock("2026-12-15T14:00:00Z");
  const device = await inMemoryCore(clock);
  const { ports } = device;
  const created = await createFirstAdministrator(ports, "device-a", {
    name: "Marta",
    pin: "4821",
  });
  if (!created.ok) throw new Error("No Administrator.");
  const marta: Actor = {
    userId: created.user.id,
    role: "administrator",
    deviceId: "device-a",
  };
  const seller = await createUser(ports, marta, {
    name: "Beto",
    role: "seller",
    pin: "2580",
  });
  if (!seller.ok) throw new Error("No Seller.");
  const beto: Actor = {
    userId: seller.user.id,
    role: "seller",
    deviceId: "device-a",
  };
  await designateRegisterDevice(ports, marta, {
    deviceId: "device-a",
    receiptPrefix: "A",
  });
  const supplier = await recordSupplier(ports, marta, {
    name: "Distribuidora Andina",
    phone: "310 555 1234",
    nit: "",
    notes: "",
  });
  if (!supplier.ok) throw new Error("No Supplier.");
  const product = async (name: string, extra: Partial<NewProductInput>) => {
    const made = await createProduct(ports, marta, {
      ...blank,
      name,
      ...extra,
    });
    if (!made.ok) throw new Error("No Product.");
    return made.product.id;
  };
  const customer = async (name: string, identityDocument: string) => {
    const recorded = await recordCustomer(ports, beto, {
      name,
      phone: "3001234567",
      address: "",
      identityDocument,
      dataConsent: true,
    });
    if (!recorded.ok) throw new Error("No Customer.");
    return recorded.customer.id;
  };
  return {
    device,
    ports,
    clock,
    marta,
    beto,
    supplierId: supplier.supplier.id,
    fridge: await product("Nevera Haceb 260 L", { referencePrice: 1_500_000 }),
    blender: await product("Licuadora Oster", { referencePrice: 200_000 }),
    tv: await product("Televisor LG 50", {
      referencePrice: 2_000_000,
      serialized: true,
    }),
    laura: await customer("Laura Gómez", "1020304050"),
    pedro: await customer("Pedro Ruiz", ""),
  };
}

type Store = Awaited<ReturnType<typeof store>>;

/** Marta counts what she has counted so far; her count applies at once. */
async function count(
  s: Store,
  counted: Record<string, number>,
  serials: Record<string, string[]> = {},
) {
  const result = await recordStockCount(s.ports, s.marta, {
    lines: Object.entries(counted).map(([productId, quantity]) => ({
      productId,
      counted: quantity,
      notedAt: s.clock.now(),
      serials: serials[productId] ?? [],
    })),
  });
  if (!result.ok) throw new Error(`No count: ${result.error.kind}`);
}

async function confirm(s: Store, input: Partial<OpeningStateInput>) {
  const result = await confirmOpeningState(s.ports, s.marta, {
    ...nothing,
    ...input,
  });
  if (!result.ok) throw new Error(`Not confirmed: ${result.error.kind}`);
  return result.openingState;
}

describe("the Opening State", () => {
  test("is confirmed with no Stock counted: every Product stays uncounted", async () => {
    const s = await store();

    const result = await confirmOpeningState(s.ports, s.marta, {
      ...nothing,
      openingCash: 850_000,
    });

    expect<object>(result).toEqual({
      ok: true,
      openingState: {
        id: expect.any(String),
        confirmedAt: new Date("2026-12-15T14:00:00Z"),
        confirmedBy: s.marta.userId,
        openingCash: 850_000,
        counted: 0,
        uncounted: 3,
        layaways: 0,
        payables: 0,
        advances: 0,
        unitCosts: 0,
      },
    });
    expect(await openingState(s.ports)).toEqual(
      result.ok ? result.openingState : null,
    );
    expect((await listStock(s.ports)).map(({ quantity }) => quantity)).toEqual([
      null,
      null,
      null,
    ]);
  });

  test("keeps the Stock counted so far and counts it in its summary", async () => {
    const s = await store();
    await count(s, { [s.fridge]: 2 });

    const confirmed = await confirm(s, { openingCash: 0 });

    expect(confirmed).toMatchObject({ counted: 1, uncounted: 2 });
    expect(
      (await listStock(s.ports)).find(
        ({ productId }) => productId === s.fridge,
      ),
    ).toMatchObject({ quantity: 2 });
  });

  test("is confirmed only by the Administrator", async () => {
    const s = await store();

    expect(await confirmOpeningState(s.ports, s.beto, nothing)).toEqual({
      ok: false,
      error: { kind: "AdministratorOnly" },
    });
    expect(await openingState(s.ports)).toBeNull();
  });

  test("is confirmed only once; afterwards only ordinary corrections change it", async () => {
    const s = await store();
    await confirm(s, { openingCash: 850_000 });

    expect(
      await confirmOpeningState(s.ports, s.marta, {
        ...nothing,
        openingCash: 900_000,
      }),
    ).toEqual({ ok: false, error: { kind: "AlreadyConfirmed" } });
    expect(await openingState(s.ports)).toMatchObject({ openingCash: 850_000 });
  });

  test("confirmed on two Devices offline keeps both and flags the later one", async () => {
    const s = await store();
    const b = await inMemoryCore(s.clock, sequentialIds(2));
    await exchange(s.device, b);

    await confirm(s, { openingCash: 850_000 });
    s.clock.set("2026-12-15T15:00:00Z");
    const later = await confirmOpeningState(
      b.ports,
      { ...s.marta, deviceId: "device-b" },
      { ...nothing, openingCash: 900_000 },
    );
    if (!later.ok) throw new Error("Device B refused it.");
    await exchange(b, s.device);

    expect(await openingState(s.ports)).toMatchObject({ openingCash: 850_000 });
    expect(
      (await reviewList(s.ports)).filter(
        ({ flag }) => flag.reason === "OpeningStateConfirmedTwice",
      ),
    ).toMatchObject([{ record: { eventId: later.openingState.id } }]);
  });

  test("records nothing when any part of it is wrong", async () => {
    const s = await store();
    const before = (await s.ports.events.all()).length;

    expect(
      await confirmOpeningState(s.ports, s.marta, {
        ...nothing,
        openingCash: 850_000,
        layaways: [
          {
            customerId: s.laura,
            lines: [
              {
                product: { name: "Sofá Roma" },
                quantity: 1,
                heldPrice: 900_000,
              },
            ],
            holdUntil: "2027-03-01",
            paid: 300_000,
          },
        ],
        payables: [{ supplierId: s.supplierId, balance: 0, dueDate: null }],
      }),
    ).toEqual({
      ok: false,
      error: { kind: "Payable", index: 0, problem: "BalanceNotPositivePesos" },
    });
    expect((await s.ports.events.all()).length).toBe(before);
    expect(await openingState(s.ports)).toBeNull();
  });

  test("refuses negative or fractional cash", async () => {
    const s = await store();

    const refused = { ok: false, error: { kind: "CashNotPesos" } } as const;
    expect(
      await confirmOpeningState(s.ports, s.marta, {
        ...nothing,
        openingCash: -1,
      }),
    ).toEqual(refused);
    expect(
      await confirmOpeningState(s.ports, s.marta, {
        ...nothing,
        openingCash: 10.5,
      }),
    ).toEqual(refused);
  });
});

describe("the Opening State's Layaways", () => {
  test("create their Products on the fly as Uncounted Products, reserving no Stock", async () => {
    const s = await store();
    await count(s, { [s.blender]: 4 });

    const confirmed = await confirm(s, {
      layaways: [
        {
          customerId: s.laura,
          lines: [
            { product: { name: "Sofá Roma" }, quantity: 1, heldPrice: 900_000 },
            { product: { id: s.blender }, quantity: 2, heldPrice: 180_000 },
          ],
          holdUntil: "2027-03-01",
          paid: 500_000,
        },
      ],
    });

    const sofa = (await listProducts(s.ports)).find(
      ({ details }) => details.name === "Sofá Roma",
    );
    expect(sofa).toMatchObject({ referencePrice: null });
    const stock = await listStock(s.ports);
    expect(stock.find(({ productId }) => productId === sofa?.id)).toMatchObject(
      {
        quantity: null,
      },
    );
    expect(
      stock.find(({ productId }) => productId === s.blender),
    ).toMatchObject({
      quantity: 4,
    });
    expect(confirmed).toMatchObject({ layaways: 1, counted: 1, uncounted: 3 });
    expect(await countingProgress(s.ports)).toMatchObject({
      counted: 1,
      total: 4,
    });
  });

  test("hold their prices until their agreed date, with what was paid before", async () => {
    const s = await store();
    await confirm(s, {
      layaways: [
        {
          customerId: s.laura,
          lines: [
            { product: { id: s.fridge }, quantity: 1, heldPrice: 1_400_000 },
          ],
          holdUntil: "2027-03-01",
          paid: 500_000,
        },
      ],
    });

    const [layaway] = await listLayaways(s.ports);

    expect(layaway).toMatchObject({
      customerId: s.laura,
      lines: [
        {
          productId: s.fridge,
          quantity: 1,
          referencePrice: 1_500_000,
          heldPrice: 1_400_000,
        },
      ],
      total: 1_400_000,
      holdUntil: "2027-03-01",
      installments: [],
      paid: 500_000,
      openingPaid: 500_000,
      balance: 900_000,
      saleId: null,
    });
    if (!layaway) throw new Error("No Layaway.");
    expect(layawayState(layaway, s.clock.now())).toBe("active");
  });

  test("take Installments toward their balance, while what was paid before stays out of the Daily Close", async () => {
    const s = await store();
    await confirm(s, {
      openingCash: 100_000,
      layaways: [
        {
          customerId: s.laura,
          lines: [
            { product: { id: s.fridge }, quantity: 1, heldPrice: 1_400_000 },
          ],
          holdUntil: "2027-03-01",
          paid: 500_000,
        },
      ],
    });
    const [layaway] = await listLayaways(s.ports);
    if (!layaway) throw new Error("No Layaway.");

    const paid = await recordInstallment(s.ports, s.beto, {
      layawayId: layaway.id,
      payments: [{ method: "cash", amount: 200_000, evidencePhoto: null }],
    });

    expect(paid).toMatchObject({
      ok: true,
      installment: { amount: 200_000, totalPaid: 700_000, balance: 700_000 },
    });
    const open = await openDailyClose(s.ports);
    expect(open.methods[0]).toEqual({
      method: "cash",
      opening: 100_000,
      sources: [{ source: "installments", amount: 200_000 }],
      expected: 300_000,
    });
  });

  test("need a Customer with an identity document", async () => {
    const s = await store();

    expect(
      await confirmOpeningState(s.ports, s.marta, {
        ...nothing,
        layaways: [
          {
            customerId: s.pedro,
            lines: [
              { product: { id: s.fridge }, quantity: 1, heldPrice: 1_000 },
            ],
            holdUntil: "2027-03-01",
            paid: 0,
          },
        ],
      }),
    ).toEqual({
      ok: false,
      error: { kind: "Layaway", index: 0, problem: "IdentityDocumentMissing" },
    });
  });

  test("refuse a payment beyond their total, a date that does not exist, and a lapsed hold", async () => {
    const s = await store();
    const layaway = {
      customerId: s.laura,
      lines: [{ product: { id: s.fridge }, quantity: 1, heldPrice: 1_000_000 }],
      holdUntil: "2027-03-01",
      paid: 0,
    };

    expect(
      await confirmOpeningState(s.ports, s.marta, {
        ...nothing,
        layaways: [layaway, { ...layaway, paid: 1_000_001 }],
      }),
    ).toEqual({
      ok: false,
      error: { kind: "Layaway", index: 1, problem: "PaidBeyondTotal" },
    });
    expect(
      await confirmOpeningState(s.ports, s.marta, {
        ...nothing,
        layaways: [{ ...layaway, holdUntil: "2027-02-30" }],
      }),
    ).toEqual({
      ok: false,
      error: { kind: "Layaway", index: 0, problem: "HoldDateInvalid" },
    });
    expect(
      await confirmOpeningState(s.ports, s.marta, {
        ...nothing,
        layaways: [{ ...layaway, holdUntil: "2026-12-14" }],
      }),
    ).toEqual({
      ok: false,
      error: { kind: "Layaway", index: 0, problem: "HoldDatePassed" },
    });
  });

  test("create one Product for the same new name in several Layaways", async () => {
    const s = await store();
    const sofa = {
      product: { name: "Sofá Roma" },
      quantity: 1,
      heldPrice: 900_000,
    };

    await confirm(s, {
      layaways: [
        {
          customerId: s.laura,
          lines: [sofa],
          holdUntil: "2027-03-01",
          paid: 0,
        },
        {
          customerId: s.laura,
          lines: [{ ...sofa, product: { name: " sofá roma " } }],
          holdUntil: "2027-04-01",
          paid: 0,
        },
      ],
    });

    const sofas = (await listProducts(s.ports)).filter(({ details }) =>
      details.name.toLowerCase().includes("sofá"),
    );
    expect(sofas).toHaveLength(1);
    expect(
      (await listLayaways(s.ports)).map(({ lines }) => lines[0]?.productId),
    ).toEqual([sofas[0]?.id, sofas[0]?.id]);
  });
});

describe("the Opening State's Payables and Supplier Advances", () => {
  test("record each Opening Payable's Supplier, balance, and due date without Purchase lines", async () => {
    const s = await store();

    await confirm(s, {
      payables: [
        { supplierId: s.supplierId, balance: 2_000_000, dueDate: "2027-01-10" },
        { supplierId: s.supplierId, balance: 300_000, dueDate: null },
      ],
    });

    const payables = await listPayables(s.ports);
    expect(payables).toEqual([
      expect.objectContaining({
        purchaseId: null,
        supplierId: s.supplierId,
        amount: 2_000_000,
        balance: 2_000_000,
        dueDate: "2027-01-10",
      }),
      expect.objectContaining({
        purchaseId: null,
        balance: 300_000,
        dueDate: null,
      }),
    ]);
    expect<number>(payablesOverview(payables, [], s.clock.now()).total).toBe(
      2_300_000,
    );
  });

  test("pay an Opening Payable down like any other", async () => {
    const s = await store();
    await confirm(s, {
      payables: [
        { supplierId: s.supplierId, balance: 2_000_000, dueDate: "2027-01-10" },
      ],
    });
    const [payable] = await listPayables(s.ports);
    if (!payable) throw new Error("No Payable.");

    const paid = await recordSupplierPayment(s.ports, s.marta, {
      supplierId: s.supplierId,
      payableId: payable.id,
      amount: 500_000,
      source: { kind: "outside", paidBy: "Marta" },
    });

    expect(paid).toMatchObject({ ok: true, payment: { applied: 500_000 } });
    expect(await listPayables(s.ports)).toEqual([
      expect.objectContaining({
        id: payable.id,
        paid: 500_000,
        balance: 1_500_000,
      }),
    ]);
  });

  test("hold each open Supplier Advance for the Purchase that later receives the products", async () => {
    const s = await store();
    await confirm(s, {
      advances: [{ supplierId: s.supplierId, amount: 400_000 }],
    });

    expect<object[]>(await listSupplierAdvances(s.ports)).toEqual([
      { supplierId: s.supplierId, held: 400_000 },
    ]);
    s.clock.set("2026-12-16T14:00:00Z");
    const purchase = await recordPurchase(s.ports, s.marta, {
      supplierId: s.supplierId,
      dueDate: null,
      lines: [{ product: { id: s.blender }, quantity: 5, unitCost: 100_000 }],
    });
    if (!purchase.ok) throw new Error("No Purchase.");
    expect(
      await applySupplierAdvance(s.ports, s.marta, {
        payableId: purchase.purchase.id,
        amount: 400_000,
      }),
    ).toEqual({ ok: true });
    expect(await listSupplierAdvances(s.ports)).toEqual([]);
    expect(
      (await listPayables(s.ports)).find(
        ({ id }) => id === purchase.purchase.id,
      ),
    ).toMatchObject({ balance: 100_000 });
  });

  test("need a known Supplier and an amount above zero", async () => {
    const s = await store();

    expect(
      await confirmOpeningState(s.ports, s.marta, {
        ...nothing,
        payables: [{ supplierId: "unknown", balance: 1_000, dueDate: null }],
      }),
    ).toEqual({
      ok: false,
      error: { kind: "Payable", index: 0, problem: "SupplierNotFound" },
    });
    expect(
      await confirmOpeningState(s.ports, s.marta, {
        ...nothing,
        advances: [{ supplierId: s.supplierId, amount: 0 }],
      }),
    ).toEqual({
      ok: false,
      error: { kind: "Advance", index: 0, problem: "AmountNotPositivePesos" },
    });
  });
});

describe("the Opening State's unit costs", () => {
  test("give the Stock counted so far a Product Cost; Stock without one stays unknown", async () => {
    const s = await store();
    await count(s, { [s.blender]: 4, [s.fridge]: 1 });
    await confirm(s, {
      unitCosts: [{ productId: s.blender, unitCost: 120_000 }],
    });

    s.clock.set("2026-12-15T15:00:00Z");
    const sale = await recordSale(s.ports, s.beto, {
      lines: [
        { productId: s.blender, quantity: 2, unitPrice: 200_000 },
        { productId: s.fridge, quantity: 1, unitPrice: 1_500_000 },
      ],
      payments: [{ method: "cash", amount: 1_900_000, evidencePhoto: null }],
    });
    if (!sale.ok) throw new Error(`No Sale: ${sale.error.kind}`);

    const [recorded] = await listSales(s.ports);
    expect<(number | null)[] | undefined>(
      recorded?.lines.map(({ productCost }) => productCost),
    ).toEqual([240_000, null]);
  });

  test("give each serialized unit counted so far the cost of its Product", async () => {
    const s = await store();
    await count(s, { [s.tv]: 1 }, { [s.tv]: ["TV50-0091"] });
    await confirm(s, { unitCosts: [{ productId: s.tv, unitCost: 1_300_000 }] });

    s.clock.set("2026-12-15T15:00:00Z");
    const sale = await recordSale(s.ports, s.beto, {
      lines: [
        {
          productId: s.tv,
          quantity: 1,
          unitPrice: 2_000_000,
          serials: ["TV50-0091"],
        },
      ],
      payments: [{ method: "cash", amount: 2_000_000, evidencePhoto: null }],
    });
    if (!sale.ok) throw new Error(`No Sale: ${sale.error.kind}`);

    const [recorded] = await listSales(s.ports);
    expect<number | null | undefined>(recorded?.lines[0]?.productCost).toBe(
      1_300_000,
    );
  });

  test("are only for Products already counted", async () => {
    const s = await store();

    expect(
      await confirmOpeningState(s.ports, s.marta, {
        ...nothing,
        unitCosts: [{ productId: s.fridge, unitCost: 1_000_000 }],
      }),
    ).toEqual({
      ok: false,
      error: {
        kind: "UnitCost",
        productId: s.fridge,
        problem: "ProductNotCounted",
      },
    });
  });
});

describe("the first Daily Close", () => {
  test("opens with the Opening State's cash", async () => {
    const s = await store();
    await confirm(s, { openingCash: 850_000 });

    const open = await openDailyClose(s.ports);

    expect(open.openingCash).toBe(850_000);
    expect(open.methods[0]).toEqual({
      method: "cash",
      opening: 850_000,
      sources: [],
      expected: 850_000,
    });
  });

  test("hands its counted cash to the next one, not the Opening State's", async () => {
    const s = await store();
    await confirm(s, { openingCash: 850_000 });
    const open = await openDailyClose(s.ports);
    const closed = await confirmDailyClose(s.ports, s.marta, {
      entryIds: open.entries.map(({ id }) => id),
      counted: [{ method: "cash", amount: 840_000 }],
      explanation: "Faltó cambio",
    });
    if (!closed.ok) throw new Error(`No close: ${closed.error.kind}`);

    expect((await openDailyClose(s.ports)).openingCash).toBe(840_000);
  });
});

type Device = Awaited<ReturnType<typeof inMemoryCore>>;

/** Copies what one Device recorded to another, as sync would. */
async function exchange(from: Device, to: Device) {
  const have = new Set(
    (await to.db.select().from(businessEvents)).map((row) => row.id),
  );
  const missing = (await from.db.select().from(businessEvents)).filter(
    (row) => !have.has(row.id),
  );
  if (missing.length > 0) await to.db.insert(businessEvents).values(missing);
}
