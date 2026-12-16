import { describe, expect, test } from "bun:test";

import { listExpenses, recordExpense } from "@velkra/core/cash";
import type { Actor } from "@velkra/core/events";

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
      category: "Transporte",
      amount: 12_000,
      description: "Taxi al banco",
      paidWith: "cash",
    });
    clock.set("2026-12-15T15:00:00Z");
    await recordExpense(b.ports, atDeviceB, {
      category: "Servicios",
      amount: 85_000,
      description: "Recibo de luz",
      paidWith: "cash",
    });
    clock.set("2026-12-15T16:00:00Z");
    await recordExpense(a.ports, atDeviceA, {
      category: "Aseo",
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

  test("syncing again duplicates nothing", async () => {
    const { a, b } = await twoDevices();
    await recordExpense(a.ports, atDeviceA, {
      category: "Transporte",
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
      category: "Transporte",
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
