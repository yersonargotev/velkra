import { describe, expect, test } from "bun:test";

import {
  createFirstAdministrator,
  createUser,
  designateRegisterDevice,
  recordDeviceRevocation,
  registerDevice,
} from "@velkra/core/access";
import {
  createTransferAccount,
  recordCashMovement,
  recordExpense,
  voidExpense,
} from "@velkra/core/cash";
import { createProduct, type NewProductInput } from "@velkra/core/catalog";
import {
  confirmDailyClose,
  type ConfirmDailyCloseInput,
  daysSinceLastClose,
  listDailyCloses,
  listDeviceLastRecords,
  openDailyClose,
} from "@velkra/core/daily-close";
import type { Actor, Ports } from "@velkra/core/events";
import { markReviewed, reviewList } from "@velkra/core/oversight";
import { recordSale } from "@velkra/core/sales";

import { businessEvents } from "../src/schema";
import { fixedClock, inMemoryCore, sequentialIds } from "./support";

type Device = Awaited<ReturnType<typeof inMemoryCore>>;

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

/**
 * A Store on Device A, the Register Device, at 8:00 in Bogota: the
 * Administrator Marta, the Seller Beto, a Nequi account, and a sofa at
 * $ 900.000.
 */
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
  const seller = await createUser(a.ports, marta, {
    name: "Beto",
    role: "seller",
    pin: "1357",
  });
  if (!seller.ok) throw new Error("No Seller.");
  const beto: Actor = {
    userId: seller.user.id,
    role: "seller",
    deviceId: "device-a",
  };
  const nequi = await createTransferAccount(a.ports, marta, { name: "Nequi" });
  if (!nequi.ok) throw new Error("No account.");
  const sofa = await createProduct(a.ports, marta, {
    ...blank,
    name: "Sofá Roma",
    referencePrice: 900_000,
  });
  if (!sofa.ok) throw new Error("No Product.");
  await designateRegisterDevice(a.ports, marta, {
    deviceId: "device-a",
    receiptPrefix: "A",
  });
  return {
    a,
    clock,
    marta,
    beto,
    nequi: { transferAccountId: nequi.item.id },
    nequiId: nequi.item.id,
    sofa: sofa.product.id,
  };
}

type Store = Awaited<ReturnType<typeof store>>;

/** A Sale of one sofa at `unitPrice`, paid as given. */
function sellSofa(
  { a, sofa }: Store,
  actor: Actor,
  unitPrice: number,
  payments: {
    method: "cash" | { transferAccountId: string };
    amount: number;
  }[],
  ports: Ports = a.ports,
) {
  return recordSale(ports, actor, {
    lines: [{ productId: sofa, quantity: 1, unitPrice }],
    payments: payments.map((p) => ({ ...p, evidencePhoto: null })),
  });
}

const taxi = {
  expenseCategoryId: "starting-transporte",
  amount: 12_000,
  description: "Taxi al banco",
  paidWith: "cash",
} as const;

/** Counts what each payment method should hold, exactly. */
async function exactly(ports: Ports): Promise<ConfirmDailyCloseInput> {
  const open = await openDailyClose(ports);
  return {
    entryIds: open.entries.map(({ id }) => id),
    counted: open.methods.map(({ method, expected }) => ({
      method: method === "cash" ? "cash" : { transferAccountId: method.id },
      amount: expected,
    })),
    explanation: "",
  };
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

describe("the Register Device", () => {
  test("is designated by the Administrator alone, and a revoked Device cannot be", async () => {
    const { a, marta, beto } = await store();

    expect(
      await designateRegisterDevice(a.ports, beto, {
        deviceId: "device-b",
        receiptPrefix: "B",
      }),
    ).toEqual({ ok: false, error: { kind: "AdministratorOnly" } });
    await recordDeviceRevocation(a.ports, marta, {
      deviceId: "device-c",
      receiptPrefix: "C",
      revokedAt: new Date("2026-12-15T12:00:00Z"),
    });
    expect(
      await designateRegisterDevice(a.ports, marta, {
        deviceId: "device-c",
        receiptPrefix: "C",
      }),
    ).toEqual({ ok: false, error: { kind: "DeviceRevoked" } });
    expect(await registerDevice(a.ports)).toMatchObject({
      deviceId: "device-a",
      receiptPrefix: "A",
    });
  });

  test("alone confirms Daily Closes, offline included, by any User", async () => {
    const store1 = await store();
    const { a, clock, marta, beto } = store1;
    // Device B synced the designation, then went offline.
    const b = await inMemoryCore(clock, sequentialIds(2));
    await exchange(a, b);
    const martaOnB = { ...marta, deviceId: "device-b" };

    expect(
      await confirmDailyClose(b.ports, martaOnB, await exactly(b.ports)),
    ).toEqual({
      ok: false,
      error: { kind: "NotRegisterDevice", registerPrefix: "A" },
    });
    const confirmed = await confirmDailyClose(
      a.ports,
      beto,
      await exactly(a.ports),
    );
    expect(confirmed.ok).toBe(true);
    expect(await listDailyCloses(b.ports)).toEqual([]);
  });

  test("must be designated before any Daily Close", async () => {
    const clock = fixedClock("2026-12-15T13:00:00Z");
    const { ports } = await inMemoryCore(clock);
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

    expect(await confirmDailyClose(ports, marta, await exactly(ports))).toEqual(
      {
        ok: false,
        error: { kind: "NoRegisterDevice" },
      },
    );
  });
});

describe("the open Daily Close", () => {
  test("starts from zero Opening Cash before the Opening State exists", async () => {
    const { a } = await store();

    const open = await openDailyClose(a.ports);

    expect(open.since).toBeNull();
    expect(open.lastClose).toBeNull();
    expect(open.openingCash).toBe(0);
    expect(open.methods).toEqual([
      { method: "cash", opening: 0, sources: [], expected: 0 },
      {
        method: { id: expect.any(String), name: "Nequi" },
        opening: 0,
        sources: [],
        expected: 0,
      },
    ]);
  });

  test("expects per payment method the Sales and Cash Movements by kind", async () => {
    const s = await store();
    const { a, clock, marta, beto, nequi, nequiId } = s;
    clock.set("2026-12-15T15:00:00Z");
    await sellSofa(s, beto, 900_000, [
      { method: "cash", amount: 400_000 },
      { method: nequi, amount: 500_000 },
    ]);
    // Her own Discount needs no Authorization.
    await sellSofa(s, marta, 850_000, [{ method: "cash", amount: 850_000 }]);
    await recordExpense(a.ports, beto, taxi);
    await recordExpense(a.ports, beto, {
      ...taxi,
      amount: 30_000,
      paidWith: nequi,
    });
    await recordCashMovement(a.ports, marta, {
      kind: "ownerWithdrawal",
      amount: 200_000,
      paidWith: "cash",
      description: "",
      evidencePhoto: null,
    });
    await recordCashMovement(a.ports, marta, {
      kind: "internalTransfer",
      amount: 100_000,
      from: "cash",
      to: nequi,
      description: "",
      evidencePhoto: null,
    });

    const open = await openDailyClose(a.ports);

    expect(open.methods).toEqual([
      {
        method: "cash",
        opening: 0,
        sources: [
          { source: "sales", amount: 1_250_000 },
          { source: "expenses", amount: -12_000 },
          { source: "ownerWithdrawal", amount: -200_000 },
          { source: "internalTransfer", amount: -100_000 },
        ],
        expected: 938_000,
      },
      {
        method: { id: nequiId, name: "Nequi" },
        opening: 0,
        sources: [
          { source: "sales", amount: 500_000 },
          { source: "expenses", amount: -30_000 },
          { source: "internalTransfer", amount: 100_000 },
        ],
        expected: 570_000,
      },
    ]);
    expect(open.saleCount).toBe(2);
    // The second sofa went $ 50.000 below its Reference Price.
    expect(open.discountTotal).toBe(50_000);
  });

  test("leaves out an Expense voided before the close", async () => {
    const { a, beto } = await store();
    const expense = await recordExpense(a.ports, beto, taxi);
    if (!expense.ok) throw new Error("No Expense.");
    await voidExpense(a.ports, beto, {
      expenseId: expense.expense.id,
      reason: "Era de otro día",
    });

    const open = await openDailyClose(a.ports);

    expect(open.methods[0]).toMatchObject({ sources: [], expected: 0 });
    expect(open.entries).toHaveLength(2);
  });

  test("spans every day since the previous close, broken down by Bogota date", async () => {
    const s = await store();
    const { a, clock, beto } = s;
    // 23:30 on the 14th in Bogota is already the 15th in UTC.
    clock.set("2026-12-15T04:30:00Z");
    await sellSofa(s, beto, 900_000, [{ method: "cash", amount: 900_000 }]);
    clock.set("2026-12-16T15:00:00Z");
    await sellSofa(s, beto, 900_000, [{ method: "cash", amount: 900_000 }]);
    await recordExpense(a.ports, beto, taxi);

    const open = await openDailyClose(a.ports);

    expect(open.dates).toEqual([
      {
        date: "2026-12-14",
        saleCount: 1,
        sales: 900_000,
        installments: 0,
        movements: 0,
      },
      {
        date: "2026-12-16",
        saleCount: 1,
        sales: 900_000,
        installments: 0,
        movements: -12_000,
      },
    ]);
    // Two days after the oldest record waiting for a close, in Bogota.
    expect(daysSinceLastClose(open, new Date("2026-12-16T15:00:00Z"))).toBe(2);
  });
});

describe("confirming a Daily Close", () => {
  test("with exact counts needs no explanation and enters no Review List", async () => {
    const s = await store();
    const { a, clock, beto } = s;
    clock.set("2026-12-15T15:00:00Z");
    await sellSofa(s, beto, 900_000, [{ method: "cash", amount: 900_000 }]);
    clock.set("2026-12-15T23:00:00Z");

    const result = await confirmDailyClose(
      a.ports,
      beto,
      await exactly(a.ports),
    );

    expect(result).toMatchObject({
      ok: true,
      dailyClose: {
        confirmedAt: new Date("2026-12-15T23:00:00Z"),
        confirmedBy: beto.userId,
        openingCash: 0,
        explanation: null,
        saleCount: 1,
      },
    });
    expect(result.ok && result.dailyClose.counts[0]).toEqual({
      method: "cash",
      expected: 900_000,
      counted: 900_000,
      discrepancy: 0,
    });
    expect(
      (await reviewList(a.ports)).filter(
        (item) => item.flag.reason === "CashDiscrepancy",
      ),
    ).toEqual([]);
  });

  test("with a Cash Discrepancy requires its explanation, and enters the Review List", async () => {
    const s = await store();
    const { a, clock, marta, beto, nequi, nequiId } = s;
    clock.set("2026-12-15T15:00:00Z");
    await sellSofa(s, beto, 900_000, [
      { method: "cash", amount: 400_000 },
      { method: nequi, amount: 500_000 },
    ]);
    const exact = await exactly(a.ports);
    const short = {
      ...exact,
      counted: [
        { method: "cash" as const, amount: 350_000 },
        { method: nequi, amount: 500_000 },
      ],
    };

    expect(await confirmDailyClose(a.ports, beto, short)).toEqual({
      ok: false,
      error: { kind: "ExplanationMissing" },
    });
    expect(
      await confirmDailyClose(a.ports, beto, {
        ...short,
        counted: [short.counted[0]!],
      }),
    ).toEqual({ ok: false, error: { kind: "CountMissing" } });
    expect(await listDailyCloses(a.ports)).toEqual([]);

    const result = await confirmDailyClose(a.ports, beto, {
      ...short,
      explanation: " Un billete mal contado ",
    });

    expect(result).toMatchObject({
      ok: true,
      dailyClose: {
        explanation: "Un billete mal contado",
        counts: [
          {
            method: "cash",
            expected: 400_000,
            counted: 350_000,
            discrepancy: -50_000,
          },
          {
            method: { id: nequiId, name: "Nequi" },
            expected: 500_000,
            counted: 500_000,
            discrepancy: 0,
          },
        ],
      },
    });
    const items = await reviewList(a.ports);
    expect(items.map(({ flag }) => flag)).toEqual([
      {
        reason: "CashDiscrepancy",
        discrepancies: [{ method: "cash", amount: -50_000 }],
        explanation: "Un billete mal contado",
      },
    ]);
    expect(
      await markReviewed(a.ports, marta, { itemId: items[0]?.id ?? "" }),
    ).toEqual({ ok: true });
  });

  test("makes the counted cash the next Opening Cash", async () => {
    const s = await store();
    const { a, clock, beto } = s;
    clock.set("2026-12-15T15:00:00Z");
    await sellSofa(s, beto, 900_000, [{ method: "cash", amount: 900_000 }]);
    clock.set("2026-12-15T23:00:00Z");
    await confirmDailyClose(a.ports, beto, {
      ...(await exactly(a.ports)),
      counted: [
        { method: "cash", amount: 880_000 },
        { method: s.nequi, amount: 0 },
      ],
      explanation: "Faltó cambio",
    });
    clock.set("2026-12-16T15:00:00Z");
    await recordExpense(a.ports, beto, taxi);

    const open = await openDailyClose(a.ports);

    expect(open.since).toEqual(new Date("2026-12-15T23:00:00Z"));
    expect(open.openingCash).toBe(880_000);
    expect(open.methods[0]).toMatchObject({
      opening: 880_000,
      sources: [{ source: "expenses", amount: -12_000 }],
      expected: 868_000,
    });
    expect(daysSinceLastClose(open, new Date("2026-12-17T15:00:00Z"))).toBe(2);
  });

  test("never changes: what is recorded afterwards goes to the next close", async () => {
    const s = await store();
    const { a, clock, beto } = s;
    clock.set("2026-12-15T15:00:00Z");
    await sellSofa(s, beto, 900_000, [{ method: "cash", amount: 900_000 }]);
    clock.set("2026-12-15T23:00:00Z");
    await confirmDailyClose(a.ports, beto, await exactly(a.ports));
    const before = await listDailyCloses(a.ports);

    clock.set("2026-12-16T15:00:00Z");
    await sellSofa(s, beto, 900_000, [{ method: "cash", amount: 900_000 }]);

    expect(await listDailyCloses(a.ports)).toEqual(before);
    const open = await openDailyClose(a.ports);
    expect(open.saleCount).toBe(1);
    expect(open.methods[0]?.expected).toBe(1_800_000);
  });

  test("covers only what the closer saw, and refuses what another close covered", async () => {
    const s = await store();
    const { a, clock, beto } = s;
    clock.set("2026-12-15T15:00:00Z");
    await sellSofa(s, beto, 900_000, [{ method: "cash", amount: 900_000 }]);
    const seen = await exactly(a.ports);
    // A Sale arrives while the closer counts.
    await sellSofa(s, beto, 900_000, [{ method: "cash", amount: 900_000 }]);

    const result = await confirmDailyClose(a.ports, beto, seen);

    expect(result).toMatchObject({ ok: true, dailyClose: { saleCount: 1 } });
    expect((await openDailyClose(a.ports)).saleCount).toBe(1);
    expect(await confirmDailyClose(a.ports, beto, seen)).toEqual({
      ok: false,
      error: { kind: "CloseChanged" },
    });
  });
});

describe("a record that syncs after a confirmed Daily Close", () => {
  test("appears in the next close with its original date", async () => {
    const s = await store();
    const { a, clock, beto } = s;
    const b = await inMemoryCore(clock, sequentialIds(2));
    await exchange(a, b);
    const betoOnB = { ...beto, deviceId: "device-b" };

    // Device B sells offline on the 15th at 10:00 in Bogota.
    clock.set("2026-12-15T15:00:00Z");
    const late = await sellSofa(
      s,
      betoOnB,
      900_000,
      [{ method: "cash", amount: 900_000 }],
      b.ports,
    );
    if (!late.ok) throw new Error("No Sale.");
    // Device A closes that evening without it.
    clock.set("2026-12-15T23:00:00Z");
    await confirmDailyClose(a.ports, beto, await exactly(a.ports));
    const first = await listDailyCloses(a.ports);
    // Device B syncs the next morning.
    clock.set("2026-12-16T14:00:00Z");
    await exchange(b, a);

    expect(await listDailyCloses(a.ports)).toEqual(first);
    expect(first[0]?.saleCount).toBe(0);
    const open = await openDailyClose(a.ports);
    expect(open.lateEntries).toEqual([
      {
        id: late.sale.id,
        source: "sales",
        recordedAt: new Date("2026-12-15T15:00:00Z"),
        date: "2026-12-15",
        amounts: [{ method: "cash", amount: 900_000 }],
      },
    ]);
    expect(open.dates).toEqual([
      {
        date: "2026-12-15",
        saleCount: 1,
        sales: 900_000,
        installments: 0,
        movements: 0,
      },
    ]);
    expect(await listDeviceLastRecords(a.ports)).toEqual([
      { deviceId: "device-a", lastRecordAt: new Date("2026-12-15T23:00:00Z") },
      { deviceId: "device-b", lastRecordAt: new Date("2026-12-15T15:00:00Z") },
    ]);

    clock.set("2026-12-16T23:00:00Z");
    const next = await confirmDailyClose(a.ports, beto, await exactly(a.ports));
    expect(next).toMatchObject({
      ok: true,
      dailyClose: {
        since: new Date("2026-12-15T23:00:00Z"),
        saleCount: 1,
        lateEntries: [{ id: late.sale.id, date: "2026-12-15" }],
      },
    });
  });

  test("an Expense voided offline before the close but synced after gives its money back in the next close", async () => {
    const s = await store();
    const { a, clock, beto } = s;
    const b = await inMemoryCore(clock, sequentialIds(2));
    clock.set("2026-12-15T15:00:00Z");
    await sellSofa(s, beto, 900_000, [{ method: "cash", amount: 900_000 }]);
    const expense = await recordExpense(a.ports, beto, taxi);
    if (!expense.ok) throw new Error("No Expense.");
    await exchange(a, b);
    clock.set("2026-12-15T16:00:00Z");
    await voidExpense(
      b.ports,
      { ...beto, deviceId: "device-b" },
      {
        expenseId: expense.expense.id,
        reason: "Repetido",
      },
    );
    clock.set("2026-12-15T23:00:00Z");
    const first = await confirmDailyClose(
      a.ports,
      beto,
      await exactly(a.ports),
    );
    await exchange(b, a);

    expect(first.ok && first.dailyClose.methods[0]?.expected).toBe(888_000);
    expect((await openDailyClose(a.ports)).methods[0]).toMatchObject({
      opening: 888_000,
      sources: [{ source: "expenses", amount: 12_000 }],
      expected: 900_000,
    });
  });
});
