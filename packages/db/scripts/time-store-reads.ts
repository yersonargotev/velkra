/**
 * Times what one agent call costs when the API runs core against the Store's
 * database over HTTP (ADR 0005), as apps/server/src/store/store-events.ts
 * reads it: a cold call reads the whole event log and folds it, a warm one
 * reads only what changed since the last call and folds the log it kept.
 *
 *   SYNC_AUTH_TOKEN=$(turso db tokens create <db> -e 1d -r) bun run db:time-store-reads <https-url>
 *
 * For each query it prints the median of five cold calls, of five warm calls,
 * and of five folds of the kept log alone: the CPU time a Worker is billed
 * for. A Store without the redaction log (`bun run db:prepare-store`) has no
 * warm calls. It only reads.
 */
import { listProducts } from "@velkra/core/catalog";
import type { ArrivedEvent, EventStore, Ports } from "@velkra/core/events";
import { reviewList } from "@velkra/core/oversight";
import { periodReport, presetPeriod, stockReport } from "@velkra/core/reports";

import { execute } from "../src/pipeline";
import { openStoreEvents, type StoreCursor } from "../src/store";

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

const refused = () => Promise.reject(new Error("Timing only reads."));

/** Core's reads answered from a log already in memory, as the API answers a call's. */
function kept(log: ArrivedEvent[]): EventStore {
  return {
    append: refused,
    redact: refused,
    ofType: async (type) => log.filter((event) => event.type === type),
    byId: async (id) => log.find((event) => event.id === id) ?? null,
    all: async () => [...log],
  };
}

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
const whole = await store.changes(null);
const bytes = JSON.stringify(whole.events).length;
console.log(
  `Whole log: ${whole.events.length} events, ${Math.round(bytes / 1024)} KiB, ${Math.round(performance.now() - readStarted)} ms`,
);
const cursor: StoreCursor | null = whole.cursor;
if (cursor)
  console.log(
    `Catching up when nothing changed: ${await median(() => store.changes(cursor))} ms`,
  );
else
  console.log(
    "No redaction log, so every call reads the whole log: run `bun run db:prepare-store`.",
  );

const log = kept(whole.events);
for (const [name, query] of Object.entries(queries)) {
  // oxlint-disable-next-line eslint/no-await-in-loop -- one query at a time
  const cold = await median(async () =>
    query({ events: kept((await store.changes(null)).events), clock, ids }),
  );
  const warm = cursor
    ? // oxlint-disable-next-line eslint/no-await-in-loop -- one query at a time
      `${await median(async () => {
        await store.changes(cursor);
        await query({ events: log, clock, ids });
      })} ms warm`
    : "no warm call";
  // oxlint-disable-next-line eslint/no-await-in-loop -- one query at a time
  const fold = await median(() => query({ events: log, clock, ids }));
  console.log(`${name}: ${cold} ms cold, ${warm}, ${fold} ms folding`);
}
