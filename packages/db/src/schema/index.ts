import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/**
 * Every confirmed business fact, as an insert-only row (ADR 0002). Rows are
 * never deleted, and updated only to redact an anonymized Customer's personal
 * data from the payload (ADR 0004); corrections are new rows that point at
 * the event they correct.
 */
export const businessEvents = sqliteTable(
  "business_events",
  {
    id: text("id").primaryKey(),
    type: text("type").notNull(),
    domain: text("domain").notNull(),
    payload: text("payload", { mode: "json" }).notNull(),
    corrects: text("corrects"),
    userId: text("user_id").notNull(),
    deviceId: text("device_id").notNull(),
    /** When the Device recorded the event, as UTC milliseconds since the epoch. */
    deviceTime: integer("device_time", { mode: "timestamp_ms" }).notNull(),
    deviceSeq: integer("device_seq").notNull(),
    authorizedBy: text("authorized_by"),
    authorizationReason: text("authorization_reason"),
  },
  (table) => [
    uniqueIndex("business_events_device_seq").on(
      table.deviceId,
      table.deviceSeq,
    ),
    index("business_events_type").on(table.type),
  ],
);
