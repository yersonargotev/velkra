import { afterAll, describe, expect, test } from "bun:test";

import { listExpenses, recordExpense } from "@velkra/core/cash";
import {
  anonymizeCustomer,
  listCustomers,
  recordCustomer,
} from "@velkra/core/customers";
import type { Actor, Ports } from "@velkra/core/events";

import { stampArrivals } from "../src/arrivals";
import { logRedactions } from "../src/redactions";
import { openStoreEvents, type StoreChanges } from "../src/store";
import {
  administrator,
  fixedClock,
  scratchSpace,
  seller,
  sequentialIds,
} from "./support";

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
  const api = {
    events: openStoreEvents({ url }),
    clock: fixedClock("2026-12-15T15:30:00Z"),
    ids: sequentialIds(9),
  } satisfies Ports;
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

/** The Expense numbered `n`, as the API records it on `deviceId`. */
const expense = (n: number, deviceId = agent.deviceId) => ({
  id: `00000000-0000-4000-8999-${String(n).padStart(12, "0")}`,
  type: "ExpenseRecorded",
  domain: "cash",
  payload: { ...taxi, description: `Taxi ${n}` },
  corrects: null,
  userId: agent.userId,
  deviceId,
  deviceTime: new Date("2026-12-15T15:30:00Z"),
  authorization: null,
});

describe("the API records a list of events in one request", () => {
  test("each event takes its Device's next sequence in order, and phones receive them all", async () => {
    const { phone, api } = await storeWithPhone();
    await recordExpense(api, agent, taxi);
    const list = Array.from({ length: 600 }, (_, i) =>
      expense(i + 1, i % 3 === 0 ? "agent-connection-2" : agent.deviceId),
    );

    const stored = await api.events.appendAll(list);

    expect(stored.map(({ id }) => id)).toEqual(list.map(({ id }) => id));
    const sequences = (deviceId: string) =>
      stored
        .filter((event) => event.deviceId === deviceId)
        .map(({ deviceSeq }) => deviceSeq);
    expect(sequences(agent.deviceId)).toEqual(
      Array.from({ length: 400 }, (_, i) => i + 2),
    );
    expect(sequences("agent-connection-2")).toEqual(
      Array.from({ length: 200 }, (_, i) => i + 1),
    );
    await phone.client.pull();
    expect(await listExpenses(phone.ports)).toHaveLength(601);
  });

  test("a list the Store refuses one event of records none", async () => {
    const { api } = await storeWithPhone();
    await api.events.append(expense(2));
    const before = await api.events.all();

    const refused = await api.events
      .appendAll([expense(1), expense(2), expense(3)])
      .then(
        () => false,
        () => true,
      );

    expect(refused).toBe(true);
    expect(await api.events.all()).toEqual(before);
  });
});

const laura = {
  name: "Laura Gómez",
  phone: "300 123 4567",
  address: "",
  identityDocument: "",
  dataConsent: true,
};

/** Where to read from next, on a Store that keeps the redaction log. */
function cursorOf({ cursor }: StoreChanges) {
  if (!cursor) throw new Error("The Store keeps a redaction log.");
  return cursor;
}

/** Each event's type, and its Customer's name when it names one. */
function described(events: { type: string; payload: unknown }[]) {
  return events
    .map(({ type, payload }) => {
      const details = (payload as { details?: { name: string } | null })
        .details;
      return details === undefined ? type : `${type}: ${details?.name ?? null}`;
    })
    .toSorted();
}

describe("the API learns what changed in the Store since it last read", () => {
  test("only the events a phone pushed since, with their arrival stamped", async () => {
    const { url, phone, api } = await storeWithPhone();
    await logRedactions({ url });
    const store = openStoreEvents({ url });
    await recordExpense(phone.ports, seller, rent);
    await phone.client.push();

    const whole = await store.changes(null);
    expect(described(whole.events)).toEqual(["ExpenseRecorded"]);

    await recordExpense(api, agent, taxi);
    const pushStarted = Date.now();
    await recordCustomer(phone.ports, seller, laura);
    await phone.client.push();
    const since = await store.changes(cursorOf(whole));

    expect(described(since.events)).toEqual([
      "CustomerRecorded: Laura Gómez",
      "ExpenseRecorded",
    ]);
    const pushed = since.events.find(({ type }) => type === "CustomerRecorded");
    expect(pushed?.arrivedAt?.getTime()).toBeGreaterThanOrEqual(pushStarted);
    expect((await store.changes(cursorOf(since))).events).toEqual([]);
  });

  test("the events a phone redacted since, even ones recorded before", async () => {
    const { url, phone } = await storeWithPhone();
    await logRedactions({ url });
    const store = openStoreEvents({ url });
    await recordCustomer(phone.ports, seller, laura);
    await phone.client.push();
    const cursor = cursorOf(await store.changes(null));

    const [customer] = await listCustomers(phone.ports);
    await anonymizeCustomer(phone.ports, administrator, {
      customerId: customer?.id ?? "",
    });
    await phone.client.push();
    const since = await store.changes(cursor);

    expect(described(since.events)).toEqual([
      "CustomerAnonymized",
      "CustomerRecorded: null",
    ]);
    expect((await store.changes(cursorOf(since))).events).toEqual([]);
  });

  test("a redaction the API makes itself", async () => {
    const { url, phone } = await storeWithPhone();
    await logRedactions({ url });
    const store = openStoreEvents({ url });
    await recordCustomer(phone.ports, seller, laura);
    await phone.client.push();
    const whole = await store.changes(null);
    const [recorded] = whole.events;

    await store.redact(recorded?.id ?? "", {
      ...(recorded?.payload as object),
      details: null,
    });

    expect(described((await store.changes(cursorOf(whole))).events)).toEqual([
      "CustomerRecorded: null",
    ]);
  });

  test("a Store without the redaction log is only ever read whole", async () => {
    const { url, phone } = await storeWithPhone();
    const store = openStoreEvents({ url });
    await recordExpense(phone.ports, seller, rent);
    await phone.client.push();

    expect(await store.changes(null)).toEqual({
      events: await store.all(),
      cursor: null,
    });
  });
});
