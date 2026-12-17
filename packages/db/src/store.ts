/**
 * The Store's own database, reached over HTTP as the API reaches it on an
 * agent's behalf (ADR 0005). Events appended here reach every Device on its
 * next pull, as a push from another Device does, and the Store stamps their
 * arrival as it stamps a push's (arrivals.ts).
 */
import { drizzle, type SqliteProxyExecutors } from "drizzle-orm/sqlite-proxy";
import { tursoDatabaseCodecs } from "drizzle-orm/tursodatabase";

import type { EventStore } from "@velkra/core/events";

import { createEventStore } from "./event-store";
import { execute, type StoreConnection } from "./pipeline";

/** The EventStore on the Store's Turso database, one statement per request. */
export function openStoreEvents(store: StoreConnection): EventStore {
  // Rows as arrays or objects, as Drizzle asks; its executor types take any.
  async function rows(
    sql: string,
    params: unknown[],
    mode?: "array" | "object",
    // oxlint-disable-next-line typescript/no-explicit-any -- see above
  ): Promise<any[]> {
    const result = await execute(store, sql, params);
    if (mode !== "object") return result.rows;
    return result.rows.map((row) =>
      Object.fromEntries(result.columns.map((name, i) => [name, row[i]])),
    );
  }
  const executors: SqliteProxyExecutors = {
    all: rows,
    get: async (sql: string, params: unknown[], mode?: "array" | "object") =>
      (await rows(sql, params, mode))[0],
    run: (sql, params) => execute(store, sql, params),
  };
  // The codecs of a Device's database: the Store runs the same engine.
  return createEventStore(drizzle(executors, { codecs: tursoDatabaseCodecs }));
}
