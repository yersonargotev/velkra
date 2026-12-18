import { randomUUID } from "node:crypto";

import { type Client, createClient } from "@libsql/client";

import type {
  ArrivedEvent,
  NewBusinessEvent,
  Ports,
} from "@velkra/core/events";
import type { StoreEventLog } from "@velkra/db/store";

import { openAccess } from "../src/access";
import { memoryKv } from "../src/agents/memory-kv";
import { createApp } from "../src/app";
import { keptLog } from "../src/store/store-events";

/** A Clock the test moves by hand. */
export function fixedClock(iso: string) {
  let now = new Date(iso);
  return {
    now: () => new Date(now),
    advanceMinutes: (minutes: number) => {
      now = new Date(now.getTime() + minutes * 60_000);
    },
  };
}

/**
 * The Store's Business Events in memory, as the API reads, appends, and
 * follows them on the Store's database, with how many events each of the
 * API's reads returned. Core's rules, and the Store's reads, are tested on
 * Turso in packages/db.
 */
function memoryEventStore() {
  // In the order the Store received them, as its rowids number them.
  const stored: ArrivedEvent[] = [];
  const redactions: string[] = [];
  const sequences = new Map<string, number>();
  const reads: number[] = [];
  const appends: number[] = [];
  /** Numbers and keeps the events, as one request to the Store does. */
  function appendAll(events: NewBusinessEvent[]) {
    if (
      new Set(events.map(({ id }) => id)).size < events.length ||
      events.some(({ id }) => stored.some((event) => event.id === id))
    )
      throw new Error("The Store keeps one event per id.");
    appends.push(events.length);
    return events.map((event) => {
      const deviceSeq = (sequences.get(event.deviceId) ?? 0) + 1;
      sequences.set(event.deviceId, deviceSeq);
      const appended = { ...event, deviceSeq };
      stored.push({ ...appended, arrivedAt: null });
      return appended;
    });
  }
  const store: StoreEventLog = {
    async append(event) {
      const [appended] = appendAll([event]);
      if (!appended) throw new Error("The event was not stored.");
      return appended;
    },
    appendAll: async (events) => appendAll(events),
    ofType: async (type) => stored.filter((event) => event.type === type),
    byId: async (id) => stored.find((event) => event.id === id) ?? null,
    all: async () => [...stored],
    async redact(id, payload) {
      const at = stored.findIndex((event) => event.id === id);
      const found = stored[at];
      if (!found) return;
      // Readers hold copies of what they read, as from the Store's database.
      stored[at] = { ...found, payload };
      redactions.push(id);
    },
    async changes(since) {
      const from = since ?? { events: 0, redactions: 0 };
      const redacted = new Set(redactions.slice(from.redactions));
      const events = stored.filter(
        (event, i) => i >= from.events || redacted.has(event.id),
      );
      reads.push(events.length);
      return {
        events,
        cursor: { events: stored.length, redactions: redactions.length },
      };
    },
  };
  return { store, reads, appends };
}

/** Where the in-process API is served, as agents reach it. */
export const API_ORIGIN = "http://localhost";

/**
 * The API in process, on a fresh in-memory access database unless given one,
 * with the Store's events and agents' OAuth state in memory.
 */
export async function inProcessApi(
  accessDatabase: Client = createClient({ url: ":memory:" }),
) {
  const clock = fixedClock("2026-12-15T15:00:00Z");
  const access = await openAccess(accessDatabase, clock);
  const { store: events, reads, appends } = memoryEventStore();
  const view = keptLog();
  const app = createApp({
    ...access,
    syncUrl: "libsql://velkra-store.turso.io",
    // The log kept between calls, as a Worker's isolate keeps it.
    store: async () => view(events),
    oauthKv: memoryKv(),
    origin: API_ORIGIN,
    clock,
    tokens: {
      // Shaped like the Turso Platform API's answer: a JWT that lasts one hour.
      issue: async () => ({
        token: "turso-jwt",
        expiresAt: new Date(clock.now().getTime() + 60 * 60_000),
      }),
    },
  });

  /** Any request, as an agent or a browser makes it. */
  function fetch(input: string | URL | Request, init?: RequestInit) {
    return app.fetch(
      input instanceof Request
        ? new Request(input, init)
        : new Request(new URL(input, API_ORIGIN).href, init),
    );
  }

  async function send(
    method: "GET" | "POST",
    path: string,
    request: unknown,
    deviceSecret?: string,
  ) {
    const response = await fetch(path, {
      method,
      headers: {
        "content-type": "application/json",
        ...(deviceSecret ? { authorization: `Bearer ${deviceSecret}` } : {}),
      },
      ...(method === "GET" ? {} : { body: JSON.stringify(request) }),
    });
    // Tests read the answer's fields directly.
    // oxlint-disable-next-line typescript/no-explicit-any
    const body: Record<string, any> = JSON.parse(await response.text());
    return { status: response.status, body };
  }

  function post(path: string, request: unknown, deviceSecret?: string) {
    return send("POST", path, request, deviceSecret);
  }

  function get(path: string, deviceSecret?: string) {
    return send("GET", path, null, deviceSecret);
  }

  /** What the developer runs on the server to enroll the first Device. */
  async function bootstrapCode(prefix: string) {
    const result = await access.devices.issueBootstrapCode(prefix);
    if (!result.ok) throw new Error(result.error.kind);
    return result.issued.code;
  }

  /** Enrolls a Device with a fresh bootstrap code, as the developer and the phone do. */
  async function enrolledDevice(prefix: string) {
    const { body } = await post("/devices", {
      code: await bootstrapCode(prefix),
    });
    return body;
  }

  /** Core's ports on the Store's events, as a Device that has synced runs them. */
  const ports: Ports = { events, clock, ids: { next: randomUUID } };

  return {
    clock,
    fetch,
    post,
    get,
    bootstrapCode,
    enrolledDevice,
    ports,
    /** How many events each of the API's reads of the Store returned, in order. */
    storeReads: () => [...reads],
    /** How many events each request that appended to the Store carried, in order. */
    storeAppends: () => [...appends],
  };
}

export type InProcessApi = Awaited<ReturnType<typeof inProcessApi>>;
