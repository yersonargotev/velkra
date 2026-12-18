/**
 * The Store's own database, reached over HTTP as the API reaches it on an
 * agent's behalf (ADR 0005). Events appended here reach every Device on its
 * next pull, as a push from another Device does, and the Store stamps their
 * arrival as it stamps a push's (arrivals.ts).
 */
import { asc, eq, gt, inArray, or, sql } from "drizzle-orm";
import { drizzle, type SqliteProxyExecutors } from "drizzle-orm/sqlite-proxy";
import { tursoDatabaseCodecs } from "drizzle-orm/tursodatabase";

import type { ArrivedEvent } from "@velkra/core/events";

import { eventArrivals } from "./arrivals";
import { createEventStore, type ListEventStore, toEvent } from "./event-store";
import { execute, type StoreConnection } from "./pipeline";
import { eventRedactions } from "./redactions";
import { businessEvents } from "./schema";

/** Where a reader of the Store's events left off: the last row and the last redaction it read. */
export type StoreCursor = { events: number; redactions: number };

export type StoreChanges = {
  /**
   * The events recorded or redacted after the cursor asked from, in the
   * order `all` reads them; every event when it asked from none, or when
   * `cursor` is null.
   */
  events: ArrivedEvent[];
  /**
   * Where to ask from next. Null when the Store keeps no redaction log
   * (`bun run db:prepare-store`): only a whole read then sees every redaction.
   */
  cursor: StoreCursor | null;
};

export type { ListEventStore } from "./event-store";

/**
 * The Store's EventStore, which appends a list of events in one request and
 * can say what changed since a cursor.
 */
export type StoreEventLog = ListEventStore & {
  changes(since: StoreCursor | null): Promise<StoreChanges>;
};

/** The EventStore on the Store's Turso database, one statement per request. */
export function openStoreEvents(store: StoreConnection): StoreEventLog {
  // Rows as arrays or objects, as Drizzle asks; its executor types take any.
  async function all(
    statement: string,
    params: unknown[],
    mode?: "array" | "object",
    // oxlint-disable-next-line typescript/no-explicit-any -- see above
  ): Promise<any[]> {
    const result = await execute(store, statement, params);
    if (mode !== "object") return result.rows;
    return result.rows.map((row) =>
      Object.fromEntries(result.columns.map((name, i) => [name, row[i]])),
    );
  }
  const executors: SqliteProxyExecutors = {
    all,
    get: async (
      statement: string,
      params: unknown[],
      mode?: "array" | "object",
    ) => (await all(statement, params, mode))[0],
    run: (statement, params) => execute(store, statement, params),
  };
  // The codecs of a Device's database: the Store runs the same engine.
  const db = drizzle(executors, { codecs: tursoDatabaseCodecs });
  const events = createEventStore(db);

  /** The events past `from`, in one statement, so one consistent read. */
  async function changedSince(from: StoreCursor): Promise<StoreChanges> {
    // Rows are never deleted, so each new one takes a higher rowid.
    const rowid = sql<number>`${businessEvents}.rowid`;
    const rows = await db
      .select({
        rowid,
        event: businessEvents,
        arrivedAt: eventArrivals.arrivedAt,
        redactions: sql<number>`(select coalesce(max(${eventRedactions.seq}), 0) from ${eventRedactions})`,
      })
      .from(businessEvents)
      .leftJoin(eventArrivals, eq(eventArrivals.eventId, businessEvents.id))
      .where(
        or(
          gt(rowid, from.events),
          inArray(
            businessEvents.id,
            db
              .select({ id: eventRedactions.eventId })
              .from(eventRedactions)
              .where(gt(eventRedactions.seq, from.redactions)),
          ),
        ),
      )
      .orderBy(asc(businessEvents.deviceTime), asc(businessEvents.id));
    return {
      events: rows.map(({ event, arrivedAt }) =>
        Object.assign(toEvent(event), { arrivedAt }),
      ),
      cursor: {
        events: rows.reduce(
          (last, row) => Math.max(last, row.rowid),
          from.events,
        ),
        // Every redaction names an event, so none past `from` returned no row.
        redactions: rows[0]?.redactions ?? from.redactions,
      },
    };
  }

  return {
    ...events,
    async changes(since) {
      if (since) return changedSince(since);
      const logs = (await db.all(
        sql`select 1 from sqlite_schema where name in ('event_arrivals', 'event_redactions', 'log_redaction')`,
      )) as unknown[];
      if (logs.length < 3) return { events: await events.all(), cursor: null };
      return changedSince({ events: 0, redactions: 0 });
    },
  };
}
