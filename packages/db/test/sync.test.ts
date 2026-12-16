import { describe, expect, test } from "bun:test";

import {
  changePin,
  createFirstAdministrator,
  createUser,
  removeUser,
  unlockSession,
} from "@velkra/core/access";
import {
  createTransferAccount,
  listExpenses,
  listTransferAccounts,
  recordExpense,
  renameTransferAccount,
} from "@velkra/core/cash";
import { createCategory, createProduct } from "@velkra/core/catalog";
import type { Actor } from "@velkra/core/events";
import { markReviewed, reviewList } from "@velkra/core/oversight";
import { listSales, recordSale, type SaleInput } from "@velkra/core/sales";
import { listStock, recordStockCount } from "@velkra/core/stock";

import { businessEvents } from "../src/schema";
import { fixedClock, inMemoryCore, sequentialIds } from "./support";

type Device = Awaited<ReturnType<typeof inMemoryCore>>;

/**
 * What Turso Sync does between two Devices: every Business Event row one
 * Device holds is replicated to the other, as is.
 */
async function sync(a: Device, b: Device) {
  const [rowsOfA, rowsOfB] = await Promise.all([
    a.db.select().from(businessEvents),
    b.db.select().from(businessEvents),
  ]);
  const replicate = async (rows: typeof rowsOfA, into: Device) => {
    if (rows.length > 0)
      await into.db.insert(businessEvents).values(rows).onConflictDoNothing();
  };
  await Promise.all([replicate(rowsOfA, b), replicate(rowsOfB, a)]);
}

const atDeviceA: Actor = {
  userId: "user-ana",
  role: "seller",
  deviceId: "device-a",
};
const atDeviceB: Actor = {
  userId: "user-beto",
  role: "administrator",
  deviceId: "device-b",
};

async function twoDevices() {
  const clock = fixedClock("2026-12-15T14:00:00Z");
  const a = await inMemoryCore(clock, sequentialIds(1));
  const b = await inMemoryCore(clock, sequentialIds(2));
  return { clock, a, b };
}

describe("two Devices exchange Business Events", () => {
  test("Expenses recorded offline on each Device appear on both after they sync", async () => {
    const { clock, a, b } = await twoDevices();
    await recordExpense(a.ports, atDeviceA, {
      expenseCategoryId: "starting-transporte",
      amount: 12_000,
      description: "Taxi al banco",
      paidWith: "cash",
    });
    clock.set("2026-12-15T15:00:00Z");
    await recordExpense(b.ports, atDeviceB, {
      expenseCategoryId: "starting-servicios",
      amount: 85_000,
      description: "Recibo de luz",
      paidWith: "cash",
    });
    clock.set("2026-12-15T16:00:00Z");
    await recordExpense(a.ports, atDeviceA, {
      expenseCategoryId: "starting-aseo",
      amount: 7_500,
      description: "Escoba",
      paidWith: "cash",
    });

    await sync(a, b);

    const seenOnA = await listExpenses(a.ports);
    const seenOnB = await listExpenses(b.ports);
    expect(seenOnA).toEqual(seenOnB);
    expect(
      seenOnA.map((e) => [e.description, e.recordedBy, e.deviceId]),
    ).toEqual([
      ["Taxi al banco", "user-ana", "device-a"],
      ["Recibo de luz", "user-beto", "device-b"],
      ["Escoba", "user-ana", "device-a"],
    ]);
  });

  test("a Transfer Account created and renamed on one Device pays an Expense on the other", async () => {
    const { clock, a, b } = await twoDevices();
    const created = await createTransferAccount(b.ports, atDeviceB, {
      name: "Nequi",
    });
    if (!created.ok) throw new Error("Nequi was not created.");
    await sync(a, b);

    await recordExpense(a.ports, atDeviceA, {
      expenseCategoryId: "starting-transporte",
      amount: 12_000,
      description: "Taxi al banco",
      paidWith: { transferAccountId: created.item.id },
    });
    clock.set("2026-12-15T15:00:00Z");
    await renameTransferAccount(b.ports, atDeviceB, {
      id: created.item.id,
      name: "Nequi de la tienda",
    });
    await sync(a, b);

    for (const device of [a, b]) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one Device at a time
      const [expense] = await listExpenses(device.ports);
      expect(expense?.paidWith).toEqual({
        id: created.item.id,
        name: "Nequi de la tienda",
      });
      // oxlint-disable-next-line eslint/no-await-in-loop -- one Device at a time
      const [account] = await listTransferAccounts(device.ports);
      expect(
        account?.history.map((change) => [change.kind, change.by]),
      ).toEqual([
        ["created", "user-beto"],
        ["renamed", "user-beto"],
      ]);
    }
  });

  test("syncing again duplicates nothing", async () => {
    const { a, b } = await twoDevices();
    await recordExpense(a.ports, atDeviceA, {
      expenseCategoryId: "starting-transporte",
      amount: 12_000,
      description: "Taxi al banco",
      paidWith: "cash",
    });

    await sync(a, b);
    await sync(a, b);

    expect(await listExpenses(a.ports)).toHaveLength(1);
    expect(await listExpenses(b.ports)).toHaveLength(1);
  });

  test("each Device keeps numbering its own events after receiving another's", async () => {
    const { a, b } = await twoDevices();
    const expense = {
      expenseCategoryId: "starting-transporte",
      amount: 12_000,
      description: "Taxi",
      paidWith: "cash",
    } as const;
    await recordExpense(a.ports, atDeviceA, expense);
    await recordExpense(a.ports, atDeviceA, expense);
    await sync(a, b);

    await recordExpense(b.ports, atDeviceB, expense);
    await recordExpense(a.ports, atDeviceA, expense);
    await sync(a, b);

    const rows = await b.db.select().from(businessEvents);
    expect(
      rows
        .map((row) => `${row.deviceId} #${row.deviceSeq}`)
        .toSorted((x, y) => x.localeCompare(y)),
    ).toEqual(["device-a #1", "device-a #2", "device-a #3", "device-b #1"]);
  });
});

/** Two synced Devices whose first Administrator was created on A. */
async function storeOnTwoDevices() {
  const { a, b } = await twoDevices();
  const created = await createFirstAdministrator(a.ports, "device-a", {
    name: "Marta",
    pin: "4821",
  });
  if (!created.ok) throw new Error("No first Administrator.");
  await sync(a, b);
  const marta: Actor = {
    userId: created.user.id,
    role: "administrator",
    deviceId: "device-a",
  };
  return { a, b, marta };
}

describe("Users and PINs reach a Device only when it syncs", () => {
  test("the Administrator unlocks offline on another Device with the hash it synced", async () => {
    const { b, marta } = await storeOnTwoDevices();

    const unlocked = await unlockSession(b.ports, "device-b", {
      userId: marta.userId,
      pin: "4821",
    });

    expect(unlocked.ok && unlocked.session.actor).toEqual({
      userId: marta.userId,
      role: "administrator",
      deviceId: "device-b",
    });
  });

  test("a new User unlocks on another Device only after it syncs", async () => {
    const { a, b, marta } = await storeOnTwoDevices();
    const created = await createUser(a.ports, marta, {
      name: "Beto",
      role: "seller",
      pin: "1357",
    });
    const beto = { userId: created.ok ? created.user.id : "", pin: "1357" };

    expect(await unlockSession(b.ports, "device-b", beto)).toEqual({
      ok: false,
      error: { kind: "UserNotFound" },
    });
    await sync(a, b);
    expect((await unlockSession(b.ports, "device-b", beto)).ok).toBe(true);
  });

  test("a changed PIN replaces the old one on another Device only after it syncs", async () => {
    const { a, b, marta } = await storeOnTwoDevices();

    await changePin(a.ports, marta, { userId: marta.userId, pin: "0000" });

    const withPin = (pin: string) =>
      unlockSession(b.ports, "device-b", { userId: marta.userId, pin });
    expect((await withPin("4821")).ok).toBe(true);
    expect((await withPin("0000")).ok).toBe(false);
    await sync(a, b);
    expect((await withPin("4821")).ok).toBe(false);
    expect((await withPin("0000")).ok).toBe(true);
  });

  test("Users switch on a shared Device, and each record carries its User and Device", async () => {
    const { a, b, marta } = await storeOnTwoDevices();
    const created = await createUser(a.ports, marta, {
      name: "Beto",
      role: "seller",
      pin: "1357",
    });
    await sync(a, b);
    const expense = {
      expenseCategoryId: "starting-aseo",
      amount: 7_500,
      description: "Escoba",
      paidWith: "cash",
    } as const;

    const betoId = created.ok ? created.user.id : "";
    const unlockAndRecord = async (userId: string, pin: string) => {
      const unlocked = await unlockSession(b.ports, "device-b", {
        userId,
        pin,
      });
      if (!unlocked.ok) throw new Error("Not unlocked.");
      await recordExpense(b.ports, unlocked.session.actor, expense);
    };

    await unlockAndRecord(betoId, "1357");
    await unlockAndRecord(marta.userId, "4821");

    expect(
      (await listExpenses(b.ports)).map((e) => [e.recordedBy, e.deviceId]),
    ).toEqual([
      [betoId, "device-b"],
      [marta.userId, "device-b"],
    ]);
  });
});

describe("a removed User loses access on each Device at its next sync", () => {
  test("a removed User's offline records survive the exchange, and he no longer unlocks", async () => {
    const { a, b, marta } = await storeOnTwoDevices();
    const created = await createUser(a.ports, marta, {
      name: "Beto",
      role: "seller",
      pin: "1357",
    });
    const beto = { userId: created.ok ? created.user.id : "", pin: "1357" };
    await sync(a, b);

    // Offline: Beto records on B while Marta removes him on A.
    const unlocked = await unlockSession(b.ports, "device-b", beto);
    if (!unlocked.ok) throw new Error("Not unlocked.");
    await recordExpense(b.ports, unlocked.session.actor, {
      expenseCategoryId: "starting-transporte",
      amount: 9_000,
      description: "Mototaxi",
      paidWith: "cash",
    });
    await removeUser(a.ports, marta, { userId: beto.userId });
    expect((await unlockSession(b.ports, "device-b", beto)).ok).toBe(true);

    await sync(a, b);

    const seenOn = (device: Device) =>
      Promise.all([
        listExpenses(device.ports),
        unlockSession(device.ports, "device-b", beto),
      ]);
    for (const [expenses, unlocking] of await Promise.all([
      seenOn(a),
      seenOn(b),
    ])) {
      expect(
        expenses.map((e) => [e.description, e.recordedBy, e.deviceId]),
      ).toEqual([["Mototaxi", beto.userId, "device-b"]]);
      expect(unlocking).toEqual({
        ok: false,
        error: { kind: "UserNotFound" },
      });
    }
  });
});

describe("concurrent Sales on two Devices", () => {
  test("drive Stock negative into the Review List once they sync", async () => {
    const { clock, a, b } = await twoDevices();
    const created = await createProduct(b.ports, atDeviceB, {
      name: "Nevera Haceb 260 L",
      brand: "",
      reference: "",
      color: "",
      categoryId: null,
      attributes: [],
      photo: null,
      serialized: null,
      referencePrice: 1_500_000,
    });
    if (!created.ok) throw new Error("No Product.");
    const fridge = created.product.id;
    await recordStockCount(b.ports, atDeviceB, {
      lines: [{ productId: fridge, counted: 1, notedAt: clock.now() }],
    });
    await sync(a, b);

    // Offline, each Device sells the last fridge it believes it has.
    const sale: SaleInput = {
      lines: [{ productId: fridge, quantity: 1, unitPrice: 1_500_000 }],
      payments: [{ method: "cash", amount: 1_500_000, evidencePhoto: null }],
    };
    clock.set("2026-12-15T15:00:00Z");
    const first = await recordSale(a.ports, atDeviceA, sale);
    clock.set("2026-12-15T15:05:00Z");
    const second = await recordSale(b.ports, atDeviceB, sale);
    expect(first.ok && second.ok).toBe(true);
    for (const device of [a, b])
      // oxlint-disable-next-line eslint/no-await-in-loop -- one Device at a time
      expect(await listStock(device.ports)).toEqual([
        {
          productId: fridge,
          quantity: 0,
          negativeSince: null,
          serials: [],
          pendingSerials: 0,
        },
      ]);

    await sync(a, b);

    for (const device of [a, b]) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one Device at a time
      const [stock, items] = await Promise.all([
        listStock(device.ports),
        reviewList(device.ports),
      ]);
      expect(stock).toEqual([
        {
          productId: fridge,
          quantity: -1,
          negativeSince: second.ok ? second.sale.id : "",
          serials: [],
          pendingSerials: 0,
        },
      ]);
      expect(
        items.map((item) => [item.flag, item.record.type, item.product?.id]),
      ).toEqual([
        [{ reason: "NegativeStock", quantity: -1 }, "SaleRecorded", fridge],
      ]);
    }
  });
});

describe("one serial sold on two Devices offline", () => {
  test("keeps both Sales and enters the Review List once", async () => {
    const { clock, a, b } = await twoDevices();
    const fridges = await createCategory(b.ports, atDeviceB, {
      name: "Neveras",
      attributes: [],
      serializedByDefault: true,
    });
    if (!fridges.ok) throw new Error("No Category.");
    const created = await createProduct(b.ports, atDeviceB, {
      name: "Nevera LG 300 L",
      brand: "LG",
      reference: "",
      color: "",
      categoryId: fridges.category.id,
      attributes: [],
      photo: null,
      serialized: null,
      referencePrice: 1_500_000,
    });
    if (!created.ok) throw new Error("No Product.");
    const fridge = created.product.id;
    await sync(a, b);

    // Offline, each Device sells the unit with the same serial.
    const sale: SaleInput = {
      lines: [
        {
          productId: fridge,
          quantity: 1,
          unitPrice: 1_500_000,
          serials: ["LG300-4412"],
        },
      ],
      payments: [{ method: "cash", amount: 1_500_000, evidencePhoto: null }],
    };
    clock.set("2026-12-15T15:00:00Z");
    const first = await recordSale(a.ports, atDeviceA, sale);
    clock.set("2026-12-15T15:05:00Z");
    const second = await recordSale(b.ports, atDeviceB, sale);
    if (!first.ok || !second.ok) throw new Error("A Sale was refused.");

    await sync(a, b);

    for (const device of [a, b]) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one Device at a time
      const [sales, items] = await Promise.all([
        listSales(device.ports),
        reviewList(device.ports),
      ]);
      expect(sales.map((s) => s.id)).toEqual([first.sale.id, second.sale.id]);
      expect(
        items.map((item) => [
          item.flag,
          item.record.eventId,
          item.product?.id,
          item.sale?.id,
        ]),
      ).toEqual([
        [
          {
            reason: "SerialSoldTwice",
            serial: "LG300-4412",
            earlierSaleId: first.sale.id,
          },
          second.sale.id,
          fridge,
          second.sale.id,
        ],
      ]);
    }

    const [item] = await reviewList(b.ports);
    expect(
      await markReviewed(b.ports, atDeviceB, { itemId: item?.id ?? "" }),
    ).toEqual({ ok: true });
    expect((await reviewList(b.ports))[0]?.reviewed).toEqual({
      by: atDeviceB.userId,
      at: new Date("2026-12-15T15:05:00Z"),
    });
  });
});

describe("Sales Receipts on two Devices", () => {
  test("keep each Device's own numbers, without collisions, once they sync", async () => {
    const { a, b } = await twoDevices();
    const created = await createProduct(b.ports, atDeviceB, {
      name: "Licuadora Oster",
      brand: "",
      reference: "",
      color: "",
      categoryId: null,
      attributes: [],
      photo: null,
      serialized: null,
      referencePrice: 200_000,
    });
    if (!created.ok) throw new Error("No Product.");
    await sync(a, b);
    const sale: SaleInput = {
      lines: [
        { productId: created.product.id, quantity: 1, unitPrice: 200_000 },
      ],
      payments: [{ method: "cash", amount: 200_000, evidencePhoto: null }],
    };

    // Offline, each Device issues its first two receipts.
    for (const [device, actor] of [
      [a, atDeviceA],
      [b, atDeviceB],
      [a, atDeviceA],
      [b, atDeviceB],
    ] as const)
      // oxlint-disable-next-line eslint/no-await-in-loop -- in recording order
      await recordSale(device.ports, actor, sale);
    await sync(a, b);

    for (const device of [a, b])
      expect(
        // oxlint-disable-next-line eslint/no-await-in-loop -- one Device at a time
        (await listSales(device.ports))
          .map((s) => `${s.deviceId} ${s.receiptSeq}`)
          .toSorted(),
      ).toEqual(["device-a 1", "device-a 2", "device-b 1", "device-b 2"]);
  });
});
