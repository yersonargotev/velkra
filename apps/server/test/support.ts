import { randomUUID } from "node:crypto";

import { type Client, createClient } from "@libsql/client";

import type { ArrivedEvent, EventStore, Ports } from "@velkra/core/events";

import { openAccess } from "../src/access";
import { memoryKv } from "../src/agents/memory-kv";
import { createApp } from "../src/app";
import { readOnce } from "../src/store/store-events";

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
 * The Store's Business Events in memory, as the API reads and appends them on
 * the Store's database. Core's rules are tested on Turso in packages/db.
 */
function memoryEventStore(): EventStore {
  const stored: ArrivedEvent[] = [];
  const sequences = new Map<string, number>();
  return {
    async append(event) {
      const deviceSeq = (sequences.get(event.deviceId) ?? 0) + 1;
      sequences.set(event.deviceId, deviceSeq);
      const appended = { ...event, deviceSeq };
      stored.push({ ...appended, arrivedAt: null });
      return appended;
    },
    ofType: async (type) => stored.filter((event) => event.type === type),
    byId: async (id) => stored.find((event) => event.id === id) ?? null,
    all: async () => [...stored],
    async redact(id, payload) {
      const found = stored.find((event) => event.id === id);
      if (found) found.payload = payload;
    },
  };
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
  const events = memoryEventStore();
  const app = createApp({
    ...access,
    syncUrl: "libsql://velkra-store.turso.io",
    // Each call reads the Store once, as the API does.
    store: async () => readOnce(events),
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
  };
}

export type InProcessApi = Awaited<ReturnType<typeof inProcessApi>>;
