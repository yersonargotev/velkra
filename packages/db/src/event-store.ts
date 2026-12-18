import { asc, eq, sql } from "drizzle-orm";
import type { SQLiteAsyncDatabase } from "drizzle-orm/sqlite-core";

import type {
  BusinessEvent,
  EventStore,
  NewBusinessEvent,
} from "@velkra/core/events";

import { eventArrivals } from "./arrivals";
import { businessEvents } from "./schema";

/** A Device's Turso database, or the Store's reached over HTTP (store.ts). */
// oxlint-disable-next-line typescript/no-explicit-any -- any driver, any relations config
type Database = SQLiteAsyncDatabase<"async", any, any>;

type Row = typeof businessEvents.$inferSelect;

/** A row of `business_events` as core reads it. */
export function toEvent(row: Row): BusinessEvent {
  const { authorizedBy, authorizationReason, ...rest } = row;
  return {
    ...rest,
    authorization:
      authorizedBy === null
        ? null
        : { authorizedBy, reason: authorizationReason ?? "" },
  };
}

/** An EventStore that can also append a list of events at once. */
export type ListEventStore = EventStore & {
  /**
   * Inserts the events in one statement, all or none, each numbered with
   * the next sequence of its Device in the order given.
   */
  appendAll(events: NewBusinessEvent[]): Promise<BusinessEvent[]>;
};

/** The EventStore on a Turso database, local (OPFS or in memory) or remote. */
export function createEventStore(db: Database): ListEventStore {
  async function appendAll(events: NewBusinessEvent[]) {
    if (events.length === 0) return [];
    // The nth of a Device's events here takes its last sequence plus n. The
    // statement reads the sequences before inserting any row, so the number
    // is read and taken atomically.
    const taken = new Map<string, number>();
    const rows = await db
      .insert(businessEvents)
      .values(
        events.map(({ authorization, ...rest }) => {
          const n = (taken.get(rest.deviceId) ?? 0) + 1;
          taken.set(rest.deviceId, n);
          return {
            ...rest,
            authorizedBy: authorization?.authorizedBy ?? null,
            authorizationReason: authorization?.reason ?? null,
            deviceSeq: sql`(select coalesce(max(${businessEvents.deviceSeq}), 0) + ${n} from ${businessEvents} where ${businessEvents.deviceId} = ${rest.deviceId})`,
          };
        }),
      )
      .returning();
    const byId = new Map(rows.map((row) => [row.id, toEvent(row)]));
    return events.map(({ id }) => {
      const stored = byId.get(id);
      if (!stored) throw new Error("The event was not stored.");
      return stored;
    });
  }

  return {
    appendAll,
    async append(event) {
      const [stored] = await appendAll([event]);
      if (!stored) throw new Error("The event was not stored.");
      return stored;
    },

    async redact(id, payload) {
      await db
        .update(businessEvents)
        .set({ payload })
        .where(eq(businessEvents.id, id));
    },

    async byId(id) {
      const [row] = await db
        .select()
        .from(businessEvents)
        .where(eq(businessEvents.id, id));
      return row ? toEvent(row) : null;
    },

    async all() {
      // The Store's database creates the arrivals table, and a Device has it
      // only once it has synced since (arrivals.ts).
      const arrivals = (await db.all(
        sql`select 1 from sqlite_schema where type = 'table' and name = 'event_arrivals'`,
      )) as unknown[];
      if (arrivals.length === 0) {
        const rows = await db
          .select()
          .from(businessEvents)
          .orderBy(asc(businessEvents.deviceTime), asc(businessEvents.id));
        return rows.map((row) =>
          Object.assign(toEvent(row), { arrivedAt: null }),
        );
      }
      const rows = await db
        .select({ event: businessEvents, arrivedAt: eventArrivals.arrivedAt })
        .from(businessEvents)
        .leftJoin(eventArrivals, eq(eventArrivals.eventId, businessEvents.id))
        .orderBy(asc(businessEvents.deviceTime), asc(businessEvents.id));
      return rows.map(({ event, arrivedAt }) =>
        Object.assign(toEvent(event), { arrivedAt }),
      );
    },

    async ofType(type) {
      const rows = await db
        .select()
        .from(businessEvents)
        .where(eq(businessEvents.type, type))
        .orderBy(asc(businessEvents.deviceTime), asc(businessEvents.id));
      return rows.map(toEvent);
    },
  };
}
