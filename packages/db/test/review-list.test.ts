import { describe, expect, test } from "bun:test";

import {
  createFirstAdministrator,
  createUser,
  recordDeviceRevocation,
  removeUser,
} from "@velkra/core/access";
import { listExpenses, recordExpense, voidExpense } from "@velkra/core/cash";
import {
  createProduct,
  listProducts,
  type NewProductInput,
  setReferencePrice,
} from "@velkra/core/catalog";
import type { Actor } from "@velkra/core/events";
import {
  expenseThreshold,
  markReviewed,
  reviewList,
  setExpenseThreshold,
} from "@velkra/core/oversight";
import {
  completePurchaseCosts,
  recordPurchaseWithoutCosts,
  recordSupplier,
} from "@velkra/core/purchasing";

import { businessEvents } from "../src/schema";
import { fixedClock, inMemoryCore, sequentialIds } from "./support";

type Device = Awaited<ReturnType<typeof inMemoryCore>>;

/** Device A, where the Administrator Marta works, with the Seller Beto. */
async function store() {
  const clock = fixedClock("2026-12-15T13:00:00Z");
  const a = await inMemoryCore(clock, sequentialIds(1));
  const created = await createFirstAdministrator(a.ports, "device-a", {
    name: "Marta",
    pin: "4821",
  });
  if (!created.ok) throw new Error("No Administrator.");
  const marta: Actor = {
    userId: created.user.id,
    role: "administrator",
    deviceId: "device-a",
  };
  const beto = await createUser(a.ports, marta, {
    name: "Beto",
    role: "seller",
    pin: "1357",
  });
  if (!beto.ok) throw new Error("No Seller.");
  const betoOnA: Actor = {
    userId: beto.user.id,
    role: "seller",
    deviceId: "device-a",
  };
  return { a, clock, marta, beto: betoOnA };
}

/** Device B, which has synced everything Device A recorded so far. */
async function secondDevice(a: Device, clock: ReturnType<typeof fixedClock>) {
  const b = await inMemoryCore(clock, sequentialIds(2));
  await exchange(a, b);
  return b;
}

/** One direction of a sync: `to` receives the Business Events it lacks. */
async function exchange(from: Device, to: Device) {
  const have = new Set(
    (await to.db.select().from(businessEvents)).map((row) => row.id),
  );
  const missing = (await from.db.select().from(businessEvents)).filter(
    (row) => !have.has(row.id),
  );
  if (missing.length > 0) await to.db.insert(businessEvents).values(missing);
}

const taxi = {
  expenseCategoryId: "starting-transporte",
  amount: 12_000,
  description: "Taxi al banco",
  paidWith: "cash",
} as const;

const fridgeRepair = {
  expenseCategoryId: "starting-servicios",
  amount: 450_000,
  description: "Arreglo de la nevera",
  paidWith: "cash",
} as const;

describe("the Expense threshold", () => {
  test("Expenses above it are recorded, never refused, and flagged", async () => {
    const { a, clock, marta, beto } = await store();
    clock.set("2026-12-15T14:00:00Z");
    expect(
      await setExpenseThreshold(a.ports, marta, { amount: 100_000 }),
    ).toEqual({ ok: true });

    clock.set("2026-12-15T15:00:00Z");
    const repair = await recordExpense(a.ports, beto, fridgeRepair);
    await recordExpense(a.ports, beto, taxi);
    await recordExpense(a.ports, beto, { ...taxi, amount: 100_000 });

    expect(repair.ok).toBe(true);
    expect(await listExpenses(a.ports)).toHaveLength(3);
    const items: unknown = await reviewList(a.ports);
    expect(items).toEqual([
      {
        id: `ExpenseAboveThreshold:${repair.ok ? repair.expense.id : ""}`,
        flag: { reason: "ExpenseAboveThreshold", threshold: 100_000 },
        record: {
          eventId: repair.ok ? repair.expense.id : "",
          type: "ExpenseRecorded",
          recordedAt: new Date("2026-12-15T15:00:00Z"),
          recordedBy: beto.userId,
          recordedByName: "Beto",
          deviceId: "device-a",
        },
        expense: repair.ok ? repair.expense : null,
        product: null,
        stockCount: null,
        sale: null,
        layaway: null,
        purchase: null,
        reviewed: null,
      },
    ]);
  });

  test("flags only Expenses recorded while it is in effect", async () => {
    const { a, clock, marta, beto } = await store();
    clock.set("2026-12-15T14:00:00Z");
    await recordExpense(a.ports, beto, fridgeRepair);
    clock.set("2026-12-15T15:00:00Z");
    await setExpenseThreshold(a.ports, marta, { amount: 100_000 });
    clock.set("2026-12-15T16:00:00Z");
    await recordExpense(a.ports, beto, { ...fridgeRepair, amount: 200_000 });
    clock.set("2026-12-15T17:00:00Z");
    await setExpenseThreshold(a.ports, marta, { amount: 500_000 });
    clock.set("2026-12-15T18:00:00Z");
    await recordExpense(a.ports, beto, { ...fridgeRepair, amount: 300_000 });

    const threshold: unknown = await expenseThreshold(a.ports);
    expect(threshold).toBe(500_000);
    const flags: unknown = (await reviewList(a.ports)).map((item) => [
      item.expense?.amount,
      item.flag,
    ]);
    expect(flags).toEqual([
      [200_000, { reason: "ExpenseAboveThreshold", threshold: 100_000 }],
    ]);
  });

  test("is unset until the Administrator sets it, and nothing is flagged", async () => {
    const { a, beto } = await store();

    await recordExpense(a.ports, beto, fridgeRepair);

    expect(await expenseThreshold(a.ports)).toBeNull();
    expect(await reviewList(a.ports)).toEqual([]);
  });

  test("only the Administrator sets it, to a positive amount of pesos", async () => {
    const { a, marta, beto } = await store();

    expect(await setExpenseThreshold(a.ports, beto, { amount: 1_000 })).toEqual(
      { ok: false, error: { kind: "AdministratorOnly" } },
    );
    expect(await setExpenseThreshold(a.ports, marta, { amount: 0 })).toEqual({
      ok: false,
      error: { kind: "AmountNotPositivePesos" },
    });
    expect(
      await setExpenseThreshold(a.ports, marta, { amount: 1_000.5 }),
    ).toEqual({ ok: false, error: { kind: "AmountNotPositivePesos" } });
    expect(await expenseThreshold(a.ports)).toBeNull();
  });
});

describe("voided Expenses", () => {
  test("a Seller's void of her own Expense is flagged with its reason", async () => {
    const { a, clock, beto } = await store();
    clock.set("2026-12-15T15:00:00Z");
    const taxiRide = await recordExpense(a.ports, beto, taxi);
    const expenseId = taxiRide.ok ? taxiRide.expense.id : "";
    clock.set("2026-12-15T15:10:00Z");

    const voided = await voidExpense(a.ports, beto, {
      expenseId,
      reason: "Lo registré dos veces",
    });

    const voidId = voided.ok ? voided.expense.voided?.id : "";
    expect(await reviewList(a.ports)).toEqual([
      {
        id: `ExpenseVoidedBySeller:${voidId}`,
        flag: {
          reason: "ExpenseVoidedBySeller",
          voidReason: "Lo registré dos veces",
        },
        record: {
          eventId: voidId ?? "",
          type: "ExpenseVoided",
          recordedAt: new Date("2026-12-15T15:10:00Z"),
          recordedBy: beto.userId,
          recordedByName: "Beto",
          deviceId: "device-a",
        },
        expense: voided.ok ? voided.expense : null,
        product: null,
        stockCount: null,
        sale: null,
        layaway: null,
        purchase: null,
        reviewed: null,
      },
    ]);
  });

  test("the Administrator's own voids are not flagged", async () => {
    const { a, marta, beto } = await store();
    const taxiRide = await recordExpense(a.ports, beto, taxi);

    await voidExpense(a.ports, marta, {
      expenseId: taxiRide.ok ? taxiRide.expense.id : "",
      reason: "Repetido",
    });

    expect(await reviewList(a.ports)).toEqual([]);
  });
});

describe("records from removed Users and revoked Devices", () => {
  test("what a removed User records before their Device syncs the removal is kept and flagged", async () => {
    const { a, clock, marta, beto } = await store();
    const b = await secondDevice(a, clock);
    const betoOnB: Actor = { ...beto, deviceId: "device-b" };
    clock.set("2026-12-15T14:00:00Z");
    await recordExpense(b.ports, betoOnB, { ...taxi, description: "Antes" });
    clock.set("2026-12-15T15:00:00Z");
    await removeUser(a.ports, marta, { userId: beto.userId });
    // Device B is offline and has not learned of the removal.
    clock.set("2026-12-15T15:30:00Z");
    await recordExpense(b.ports, betoOnB, { ...taxi, description: "Después" });

    await exchange(b, a);

    expect(
      (await listExpenses(a.ports)).map((expense) => expense.description),
    ).toEqual(["Antes", "Después"]);
    const items = await reviewList(a.ports);
    expect(items).toEqual([
      expect.objectContaining({
        flag: {
          reason: "RecordedAfterUserRemoved",
          removedAt: new Date("2026-12-15T15:00:00Z"),
        },
        record: expect.objectContaining({
          type: "ExpenseRecorded",
          recordedAt: new Date("2026-12-15T15:30:00Z"),
          recordedByName: "Beto",
          deviceId: "device-b",
        }),
        expense: expect.objectContaining({ description: "Después" }),
      }),
    ]);
  });

  test("what a revoked Device records before its next sync is kept and flagged", async () => {
    const { a, clock, marta, beto } = await store();
    const b = await secondDevice(a, clock);
    const betoOnB: Actor = { ...beto, deviceId: "device-b" };
    clock.set("2026-12-15T14:50:00Z");
    await recordExpense(b.ports, betoOnB, { ...taxi, description: "Antes" });
    clock.set("2026-12-15T15:05:00Z");
    // The API revoked Device B at 15:00; Device A records it once it answers.
    await recordDeviceRevocation(a.ports, marta, {
      deviceId: "device-b",
      receiptPrefix: "B",
      revokedAt: new Date("2026-12-15T15:00:00Z"),
    });
    clock.set("2026-12-15T15:10:00Z");
    await recordExpense(b.ports, betoOnB, { ...taxi, description: "Después" });

    await exchange(b, a);

    const items = await reviewList(a.ports);
    expect(items.map((item) => [item.flag, item.expense?.description])).toEqual(
      [
        [
          {
            reason: "RecordedAfterDeviceRevoked",
            receiptPrefix: "B",
            revokedAt: new Date("2026-12-15T15:00:00Z"),
          },
          "Después",
        ],
      ],
    );
  });

  test("only an Administrator records a Device's revocation", async () => {
    const { a, beto } = await store();

    expect(
      await recordDeviceRevocation(a.ports, beto, {
        deviceId: "device-b",
        receiptPrefix: "B",
        revokedAt: new Date("2026-12-15T15:00:00Z"),
      }),
    ).toEqual({ ok: false, error: { kind: "AdministratorOnly" } });
    expect(await reviewList(a.ports)).toEqual([]);
  });
});

/** A Store with one flagged Expense, an hour before the Administrator reviews it. */
async function flagged() {
  const s = await store();
  s.clock.set("2026-12-15T14:00:00Z");
  await setExpenseThreshold(s.a.ports, s.marta, { amount: 100_000 });
  s.clock.set("2026-12-15T15:00:00Z");
  await recordExpense(s.a.ports, s.beto, fridgeRepair);
  const [item] = await reviewList(s.a.ports);
  if (!item) throw new Error("Nothing flagged.");
  s.clock.set("2026-12-15T16:00:00Z");
  return { ...s, item };
}

describe("marking an item reviewed", () => {
  test("keeps the item, marked with who reviewed it and when", async () => {
    const { a, marta, item } = await flagged();

    expect(await markReviewed(a.ports, marta, { itemId: item.id })).toEqual({
      ok: true,
    });

    expect(await reviewList(a.ports)).toEqual([
      {
        ...item,
        reviewed: { by: marta.userId, at: new Date("2026-12-15T16:00:00Z") },
      },
    ]);
  });

  test("never changes the record", async () => {
    const { a, marta, item } = await flagged();
    const rows = await a.db.select().from(businessEvents);
    const expenses = await listExpenses(a.ports);

    await markReviewed(a.ports, marta, { itemId: item.id });

    const after = await a.db.select().from(businessEvents);
    expect(after.slice(0, rows.length)).toEqual(rows);
    expect(after.at(-1)).toMatchObject({
      type: "ReviewItemReviewed",
      domain: "oversight",
      payload: { itemId: item.id },
      corrects: null,
    });
    expect(await listExpenses(a.ports)).toEqual(expenses);
  });

  test("Sellers cannot mark items reviewed", async () => {
    const { a, beto, item } = await flagged();

    expect(await markReviewed(a.ports, beto, { itemId: item.id })).toEqual({
      ok: false,
      error: { kind: "AdministratorOnly" },
    });
    expect((await reviewList(a.ports))[0]?.reviewed).toBeNull();
  });

  test("an unknown or already reviewed item is refused", async () => {
    const { a, marta, item } = await flagged();
    await markReviewed(a.ports, marta, { itemId: item.id });

    expect(await markReviewed(a.ports, marta, { itemId: item.id })).toEqual({
      ok: false,
      error: { kind: "AlreadyReviewed" },
    });
    expect(await markReviewed(a.ports, marta, { itemId: "nope" })).toEqual({
      ok: false,
      error: { kind: "ReviewItemNotFound" },
    });
  });
});

const sofa: NewProductInput = {
  name: "Sofá 3 puestos",
  brand: "Muebles Andes",
  reference: "S3",
  color: "Gris",
  categoryId: null,
  attributes: [],
  photo: null,
  serialized: null,
  referencePrice: null,
};

describe("Products without a Reference Price", () => {
  test("are listed until the Administrator sets their price inline", async () => {
    const { a, clock, marta, beto } = await store();
    clock.set("2026-12-15T15:00:00Z");
    const created = await createProduct(a.ports, beto, sofa);
    if (!created.ok) throw new Error("No Product.");
    await createProduct(a.ports, marta, {
      ...sofa,
      name: "Sofá 2 puestos",
      referencePrice: 1_200_000,
    });

    const items = await reviewList(a.ports);
    expect(items).toEqual([
      {
        id: `ProductWithoutReferencePrice:${created.product.id}`,
        flag: { reason: "ProductWithoutReferencePrice" },
        record: {
          eventId: created.product.id,
          type: "ProductCreated",
          recordedAt: new Date("2026-12-15T15:00:00Z"),
          recordedBy: beto.userId,
          recordedByName: "Beto",
          deviceId: "device-a",
        },
        expense: null,
        product: created.product,
        stockCount: null,
        sale: null,
        layaway: null,
        purchase: null,
        reviewed: null,
      },
    ]);

    await setReferencePrice(a.ports, marta, {
      productId: created.product.id,
      price: 1_650_000,
    });

    expect(await reviewList(a.ports)).toEqual([]);
    const prices: unknown = (await listProducts(a.ports)).map(
      (p) => p.referencePrice,
    );
    expect(prices).toEqual([1_200_000, 1_650_000]);
  });

  test("are not marked reviewed: setting the price resolves them", async () => {
    const { a, marta, beto } = await store();
    const created = await createProduct(a.ports, beto, sofa);
    if (!created.ok) throw new Error("No Product.");

    const result = await markReviewed(a.ports, marta, {
      itemId: `ProductWithoutReferencePrice:${created.product.id}`,
    });

    expect(result).toEqual({
      ok: false,
      error: { kind: "SetReferencePriceInstead" },
    });
    expect((await reviewList(a.ports))[0]?.reviewed).toBeNull();
  });
});

describe("Purchases pending costs", () => {
  test("are listed until the Administrator completes their costs", async () => {
    const { a, clock, marta, beto } = await store();
    const supplier = await recordSupplier(a.ports, marta, {
      name: "Distribuidora Andina",
      phone: "3105551234",
      nit: "",
      notes: "",
    });
    const created = await createProduct(a.ports, marta, {
      ...sofa,
      referencePrice: 1_200_000,
    });
    if (!supplier.ok || !created.ok) throw new Error("No Store.");
    const productId = created.product.id;

    clock.set("2026-12-15T15:00:00Z");
    const receipt = await recordPurchaseWithoutCosts(a.ports, beto, {
      supplierId: supplier.supplier.id,
      lines: [{ product: { id: productId }, quantity: 3 }],
    });
    if (!receipt.ok) throw new Error("No receipt.");
    const itemId = `PurchasePendingCosts:${receipt.purchase.id}`;

    expect(await reviewList(a.ports)).toEqual([
      {
        id: itemId,
        flag: { reason: "PurchasePendingCosts" },
        record: {
          eventId: receipt.purchase.id,
          type: "PurchaseRecorded",
          recordedAt: new Date("2026-12-15T15:00:00Z"),
          recordedBy: beto.userId,
          recordedByName: "Beto",
          deviceId: "device-a",
        },
        expense: null,
        product: null,
        stockCount: null,
        sale: null,
        layaway: null,
        purchase: receipt.purchase,
        reviewed: null,
      },
    ]);
    // Marking it reviewed would leave its costs unknown.
    expect(await markReviewed(a.ports, marta, { itemId })).toEqual({
      ok: false,
      error: { kind: "CompleteCostsInstead" },
    });

    await completePurchaseCosts(a.ports, marta, {
      purchaseId: receipt.purchase.id,
      dueDate: null,
      lines: [{ productId, unitCost: 900_000 }],
    });

    expect(await reviewList(a.ports)).toEqual([]);
  });
});
