import { asc, eq, sql } from "drizzle-orm";
import type { SQLiteAsyncDatabase } from "drizzle-orm/sqlite-core";

import type { BusinessEvent, EventStore } from "@velkra/core/events";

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

/** The EventStore on a Turso database, local (OPFS or in memory) or remote. */
export function createEventStore(db: Database): EventStore {
  return {
    async append(event) {
      const { authorization, ...rest } = event;
      const [row] = await db
        .insert(businessEvents)
        .values({
          ...rest,
          authorizedBy: authorization?.authorizedBy ?? null,
          authorizationReason: authorization?.reason ?? null,
          // One statement, so the next number is read and taken atomically.
          deviceSeq: sql`(select coalesce(max(${businessEvents.deviceSeq}), 0) + 1 from ${businessEvents} where ${businessEvents.deviceId} = ${event.deviceId})`,
        })
        .returning();
      if (!row) throw new Error("The event was not stored.");
      return toEvent(row);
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
