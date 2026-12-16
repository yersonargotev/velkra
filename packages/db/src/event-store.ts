import { asc, eq, sql } from "drizzle-orm";
import type { TursoDatabaseDatabase } from "drizzle-orm/tursodatabase";

import type { BusinessEvent, EventStore } from "@velkra/core/events";

import { businessEvents } from "./schema";

// oxlint-disable-next-line typescript/no-explicit-any -- any relations config
type TursoDatabase = TursoDatabaseDatabase<any>;

type Row = typeof businessEvents.$inferSelect;

function toEvent(row: Row): BusinessEvent {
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
export function createEventStore(db: TursoDatabase): EventStore {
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

    async ofType(type) {
      const rows = await db
        .select()
        .from(businessEvents)
        .where(eq(businessEvents.type, type))
        .orderBy(asc(businessEvents.deviceTime), asc(businessEvents.id));
      return rows.map(toEvent);
    },

    async all() {
      const rows = await db
        .select()
        .from(businessEvents)
        .orderBy(asc(businessEvents.deviceTime), asc(businessEvents.id));
      return rows.map(toEvent);
    },
  };
}
