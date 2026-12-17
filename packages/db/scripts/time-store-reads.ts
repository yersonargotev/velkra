/**
 * Times what one agent call costs when the API runs core against the Store's
 * database over HTTP (ADR 0005): each query reads and folds the event log.
 *
 *   SYNC_AUTH_TOKEN=$(turso db tokens create <db> -e 1d -r) bun run db:time-store-reads <https-url>
 *
 * For each query it prints the median of five runs over HTTP, how many
 * EventStore reads it made, and the median run with the database's answers replayed
 * from memory: parsing, decoding, and folding, the CPU time a Worker is billed
 * for. It only reads.
 */
import { listProducts } from "@velkra/core/catalog";
import type { EventStore, Ports } from "@velkra/core/events";
import { reviewList } from "@velkra/core/oversight";
import { periodReport, presetPeriod, stockReport } from "@velkra/core/reports";

import { execute } from "../src/pipeline";
import { openStoreEvents } from "../src/store";

const RUNS = 5;

const administrator = {
  userId: "time-store-reads",
  role: "administrator",
  deviceId: "time-store-reads",
} as const;

const queries: Record<string, (ports: Ports) => Promise<unknown>> = {
  "catalog: listProducts": (ports) => listProducts(ports),
  "oversight: reviewList": (ports) => reviewList(ports),
  "reports: stockReport": (ports) => stockReport(ports, administrator),
  "reports: periodReport (this month)": (ports) =>
    periodReport(
      ports,
      administrator,
      presetPeriod("thisMonth", ports.clock.now()),
    ),
};

/** Counts the EventStore calls a query makes. */
function counted(events: EventStore) {
  let calls = 0;
  const counting: EventStore = {
    append: (event) => (calls++, events.append(event)),
    ofType: (type) => (calls++, events.ofType(type)),
    byId: (id) => (calls++, events.byId(id)),
    all: () => (calls++, events.all()),
    redact: (id, payload) => (calls++, events.redact(id, payload)),
  };
  return { events: counting, calls: () => calls };
}

/** Fetch, recording each answer, or replaying it once `replaying` is set. */
const network = globalThis.fetch;
const answers = new Map<string, string>();
let replaying = false;
globalThis.fetch = Object.assign(
  async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const key = typeof init?.body === "string" ? init.body : "";
    const recorded = replaying ? answers.get(key) : undefined;
    if (recorded !== undefined) return new Response(recorded);
    const response = await network(input, init);
    const body = await response.text();
    if (response.ok) answers.set(key, body);
    return new Response(body, response);
  },
  network,
);

async function median(run: () => Promise<unknown>) {
  const times: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const started = performance.now();
    // oxlint-disable-next-line eslint/no-await-in-loop -- one run at a time
    await run();
    times.push(performance.now() - started);
  }
  return Math.round(times.toSorted((a, b) => a - b)[Math.floor(RUNS / 2)] ?? 0);
}

const [url] = process.argv.slice(2);
if (!url) {
  console.error("Usage: bun run db:time-store-reads <store-database-url>");
  process.exit(1);
}
const connection = {
  url,
  authToken: process.env["SYNC_AUTH_TOKEN"] || undefined,
};
const store = openStoreEvents(connection);
const ids = { next: () => crypto.randomUUID() };
const clock = { now: () => new Date() };

const roundTrip = await median(() => execute(connection, "select 1"));
console.log(`One statement's round trip: ${roundTrip} ms`);
const readStarted = performance.now();
const all = await store.all();
const bytes = JSON.stringify(all).length;
console.log(
  `events.all(): ${all.length} events, ${Math.round(bytes / 1024)} KiB, ${Math.round(performance.now() - readStarted)} ms`,
);
for (const [name, query] of Object.entries(queries)) {
  const http = counted(store);
  // oxlint-disable-next-line eslint/no-await-in-loop -- one query at a time
  const overHttp = await median(() =>
    query({ events: http.events, clock, ids }),
  );
  replaying = true;
  // oxlint-disable-next-line eslint/no-await-in-loop -- one query at a time
  const cpu = await median(() => query({ events: store, clock, ids }));
  replaying = false;
  console.log(
    `${name}: ${overHttp} ms over HTTP (${http.calls() / RUNS} EventStore reads), ${cpu} ms with answers replayed`,
  );
}
