import { afterAll, describe, expect, test } from "bun:test";

import { listExpenses, recordExpense } from "@velkra/core/cash";
import type { Actor, Ports } from "@velkra/core/events";

import { stampArrivals } from "../src/arrivals";
import { openStoreEvents } from "../src/store";
import { fixedClock, scratchSpace, seller, sequentialIds } from "./support";

const scratch = scratchSpace();
afterAll(scratch.cleanUp);

/**
 * The API records Business Events straight into the Store's database on an
 * agent's behalf (ADR 0005), while phones sync it through Turso Sync. These
 * prove the two risks of that write path (#93) against the sync server
 * Turso Cloud runs.
 */
const agent: Actor = {
  userId: "user-administrator",
  role: "administrator",
  deviceId: "agent-connection-1",
};

/** A Store whose database stamps arrivals, with a phone that has synced it. */
async function storeWithPhone() {
  const url = await scratch.syncServer(scratch.file("store.db"));
  const phone = await scratch.device(url, 1);
  await phone.client.push();
  await stampArrivals({ url });
  await phone.client.pull();
  const api: Ports = {
    events: openStoreEvents({ url }),
    clock: fixedClock("2026-12-15T15:30:00Z"),
    ids: sequentialIds(9),
  };
  return { url, phone, api };
}

const taxi = {
  expenseCategoryId: "starting-transporte",
  amount: 12_000,
  description: "Taxi al banco",
  paidWith: "cash",
} as const;

const rent = {
  expenseCategoryId: "starting-servicios",
  amount: 85_000,
  description: "Recibo de luz",
  paidWith: "cash",
} as const;

describe("an event the API records reaches phones on their next sync", () => {
  test("a phone receives it on its next pull, with its arrival stamped", async () => {
    const { phone, api } = await storeWithPhone();

    const appendStarted = Date.now();
    const recorded = await recordExpense(api, agent, taxi);
    const appendEnded = Date.now();
    if (!recorded.ok) throw new Error("The API's Expense was refused.");
    expect(await listExpenses(phone.ports)).toEqual([]);

    await phone.client.pull();

    expect(
      (await listExpenses(phone.ports)).map((e) => [
        e.description,
        e.recordedBy,
        e.deviceId,
      ]),
    ).toEqual([["Taxi al banco", agent.userId, agent.deviceId]]);
    const [event, ...rest] = await phone.ports.events.all();
    expect(rest).toEqual([]);
    expect(event?.deviceSeq).toBe(1);
    expect(event?.arrivedAt?.getTime()).toBeGreaterThanOrEqual(appendStarted);
    expect(event?.arrivedAt?.getTime()).toBeLessThanOrEqual(appendEnded);
  });

  test("a phone's push after that pull leaves it intact", async () => {
    const { url, phone, api } = await storeWithPhone();
    // Recorded offline, so the pull replays it on top of the API's event.
    await recordExpense(phone.ports, seller, rent);
    await recordExpense(api, agent, taxi);
    const [recorded] = await api.events.all();

    await phone.client.pull();
    await recordExpense(phone.ports, seller, rent);
    await phone.client.push();

    const stored = await api.events.all();
    expect(stored.find((event) => event.deviceId === agent.deviceId)).toEqual(
      recorded,
    );
    const other = await scratch.device(url, 2);
    for (const device of [api, phone.ports, other.ports])
      expect(
        // oxlint-disable-next-line eslint/no-await-in-loop -- one Device at a time
        (await listExpenses(device)).map((e) => [e.description, e.deviceId]),
      ).toEqual([
        ["Recibo de luz", "device-a"],
        ["Recibo de luz", "device-a"],
        ["Taxi al banco", agent.deviceId],
      ]);
  });
});
