import { describe, expect, test } from "bun:test";

import {
  createFirstAdministrator,
  createUser,
  removeUser,
} from "@velkra/core/access";
import { recordExpense } from "@velkra/core/cash";
import type { Actor } from "@velkra/core/events";
import { activityHistory, filterActivity } from "@velkra/core/oversight";

import { STAMP_ARRIVALS } from "../src/arrivals";
import { fixedClock, inMemoryCore } from "./support";

const taxi = {
  expenseCategoryId: "starting-transporte",
  amount: 12_000,
  description: "Taxi al banco",
  paidWith: "cash",
} as const;

/**
 * A Store with Marta, its Administrator, and Beto, a Seller, both created on
 * Device A on 15 December at 10:00 in Bogota (15:00 UTC).
 */
async function storeWithMartaAndBeto() {
  const clock = fixedClock("2026-12-15T15:00:00Z");
  const core = await inMemoryCore(clock);
  const marta = await createFirstAdministrator(core.ports, "device-a", {
    name: "Marta",
    pin: "4821",
  });
  if (!marta.ok) throw new Error("Marta was not created.");
  const martaActor: Actor = {
    userId: marta.user.id,
    role: "administrator",
    deviceId: "device-a",
  };
  const beto = await createUser(core.ports, martaActor, {
    name: "Beto",
    role: "seller",
    pin: "2580",
  });
  if (!beto.ok) throw new Error("Beto was not created.");
  const betoActor: Actor = {
    userId: beto.user.id,
    role: "seller",
    deviceId: "device-b",
  };
  return { ...core, clock, marta: martaActor, beto: betoActor };
}

describe("the Activity History", () => {
  test("lists every Business Event, newest first, with its User, Device, and Device time", async () => {
    const { ports, clock, marta, beto } = await storeWithMartaAndBeto();
    clock.set("2026-12-15T20:41:00Z");
    await recordExpense(ports, beto, taxi);

    const result = await activityHistory(ports, marta);

    if (!result.ok) throw new Error("Marta was refused.");
    expect(
      result.entries.map(({ type, by, deviceId, deviceTime, arrivedAt }) => ({
        type,
        by: by.name,
        deviceId,
        deviceTime,
        arrivedAt,
      })),
    ).toEqual([
      {
        type: "ExpenseRecorded",
        by: "Beto",
        deviceId: "device-b",
        deviceTime: new Date("2026-12-15T20:41:00Z"),
        arrivedAt: null,
      },
      {
        type: "UserCreated",
        by: "Marta",
        deviceId: "device-a",
        deviceTime: new Date("2026-12-15T15:00:00Z"),
        arrivedAt: null,
      },
      {
        type: "UserCreated",
        by: "Marta",
        deviceId: "device-a",
        deviceTime: new Date("2026-12-15T15:00:00Z"),
        arrivedAt: null,
      },
    ]);
  });

  test("keeps what a removed User recorded under their name", async () => {
    const { ports, marta, beto } = await storeWithMartaAndBeto();
    await recordExpense(ports, beto, taxi);
    await removeUser(ports, marta, { userId: beto.userId });

    const result = await activityHistory(ports, marta);

    if (!result.ok) throw new Error("Marta was refused.");
    const expense = result.entries.find(
      (entry) => entry.type === "ExpenseRecorded",
    );
    expect(expense?.by).toEqual({ id: beto.userId, name: "Beto" });
  });

  test("Sellers cannot see it", async () => {
    const { ports, beto } = await storeWithMartaAndBeto();

    expect(await activityHistory(ports, beto)).toEqual({
      ok: false,
      error: { kind: "AdministratorOnly" },
    });
  });

  test("shows when the Store acknowledged each event, once it stamps arrivals", async () => {
    const { db, ports, marta, beto } = await storeWithMartaAndBeto();
    // A database without Turso Sync's change log stamps as the Store does.
    for (const statement of STAMP_ARRIVALS)
      // oxlint-disable-next-line eslint/no-await-in-loop -- the trigger needs the table
      await db.run(statement);
    const before = Date.now();
    await recordExpense(ports, beto, taxi);

    const result = await activityHistory(ports, marta);

    if (!result.ok) throw new Error("Marta was refused.");
    const [expense, ...older] = result.entries;
    expect(expense?.arrivedAt?.getTime()).toBeGreaterThanOrEqual(before - 1);
    expect(expense?.arrivedAt?.getTime()).toBeLessThanOrEqual(Date.now() + 1);
    // Events that reached the Store before it stamped keep no arrival time.
    expect(older.map((entry) => entry.arrivedAt)).toEqual([null, null]);
  });

  test("shows a correction's reason and an Authorization's authorizer and reason", async () => {
    const { ports, clock, marta, beto } = await storeWithMartaAndBeto();
    const recorded = await recordExpense(ports, beto, taxi);
    if (!recorded.ok) throw new Error("The Expense was not recorded.");
    clock.set("2026-12-15T21:00:00Z");
    await ports.events.append({
      id: ports.ids.next(),
      type: "ExpenseVoided",
      domain: "cash",
      payload: { reason: "Se registró dos veces" },
      corrects: recorded.expense.id,
      userId: beto.userId,
      deviceId: beto.deviceId,
      deviceTime: clock.now(),
      authorization: { authorizedBy: marta.userId, reason: "Lo vi en caja" },
    });

    const result = await activityHistory(ports, marta);

    if (!result.ok) throw new Error("Marta was refused.");
    const [voided, expense] = result.entries;
    expect(voided?.correction).toEqual({
      corrects: recorded.expense.id,
      reason: "Se registró dos veces",
    });
    expect(voided?.authorization).toEqual({
      by: { id: marta.userId, name: "Marta" },
      reason: "Lo vi en caja",
    });
    expect(expense?.correction).toBeNull();
    expect(expense?.authorization).toBeNull();
  });
});

/**
 * Beto's Expense on 15 December at 10:00 p. m. in Bogota (16 December in
 * UTC), and Marta's Authorization of Beto's void the next morning.
 */
async function history() {
  const { ports, clock, marta, beto } = await storeWithMartaAndBeto();
  clock.set("2026-12-16T03:00:00Z");
  await recordExpense(ports, beto, taxi);
  clock.set("2026-12-16T14:00:00Z");
  await ports.events.append({
    id: ports.ids.next(),
    type: "ExpenseVoided",
    domain: "cash",
    payload: { reason: "Se registró dos veces" },
    corrects: null,
    userId: beto.userId,
    deviceId: beto.deviceId,
    deviceTime: clock.now(),
    authorization: { authorizedBy: marta.userId, reason: "Lo vi en caja" },
  });
  const result = await activityHistory(ports, marta);
  if (!result.ok) throw new Error("Marta was refused.");
  return { entries: result.entries, marta, beto };
}

describe("filtering the Activity History", () => {
  test("by person: what they recorded, corrected, or authorized", async () => {
    const { entries, marta, beto } = await history();

    expect(
      filterActivity(entries, { userId: beto.userId }).map((e) => e.type),
    ).toEqual(["ExpenseVoided", "ExpenseRecorded"]);
    expect(
      filterActivity(entries, { userId: marta.userId }).map((e) => e.type),
    ).toEqual(["ExpenseVoided", "UserCreated", "UserCreated"]);
  });

  test("by kind", async () => {
    const { entries } = await history();

    expect(
      filterActivity(entries, { type: "UserCreated" }).map((e) => e.by.name),
    ).toEqual(["Marta", "Marta"]);
  });

  test("by date, in Bogota", async () => {
    const { entries } = await history();

    expect(
      filterActivity(entries, { date: "2026-12-15" }).map((e) => e.type),
    ).toEqual(["ExpenseRecorded", "UserCreated", "UserCreated"]);
    expect(
      filterActivity(entries, { date: "2026-12-16" }).map((e) => e.type),
    ).toEqual(["ExpenseVoided"]);
  });

  test("by several at once, and by none", async () => {
    const { entries, beto } = await history();

    expect(
      filterActivity(entries, {
        userId: beto.userId,
        type: "ExpenseRecorded",
        date: "2026-12-16",
      }),
    ).toEqual([]);
    expect(filterActivity(entries, {})).toEqual(entries);
  });
});
