import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { execute, type StoreConnection } from "./pipeline";

/**
 * Each redaction the Store's database receives (ADR 0004), in order: from a
 * Device's push or from the API, so a reader that keeps the event log can
 * learn which events changed in place since it last read (store.ts). It
 * names the event, never the data it held. Created on the Store's database
 * by `bun run db:prepare-store`, beside the arrival stamp (arrivals.ts), and
 * kept out of the Drizzle schema for the same reason.
 */
export const eventRedactions = sqliteTable("event_redactions", {
  seq: integer("seq").primaryKey(),
  eventId: text("event_id").notNull(),
});

/**
 * Creates the log on the Store's database. As with the arrival stamp, the
 * trigger reaches every Device with the schema and does nothing there.
 * Running them again changes nothing.
 */
export const LOG_REDACTIONS = [
  "CREATE TABLE IF NOT EXISTS event_redactions (seq INTEGER PRIMARY KEY, event_id TEXT NOT NULL)",
  `CREATE TRIGGER IF NOT EXISTS log_redaction AFTER UPDATE OF payload ON business_events
  WHEN NOT EXISTS (SELECT 1 FROM sqlite_schema WHERE name = 'turso_cdc')
  BEGIN
    INSERT INTO event_redactions (event_id) VALUES (NEW.id);
  END`,
] as const;

/** Runs the statements on the Store's database itself, as `stampArrivals` does. */
export async function logRedactions(store: StoreConnection) {
  for (const sql of LOG_REDACTIONS)
    // oxlint-disable-next-line eslint/no-await-in-loop -- the trigger needs the table
    await execute(store, sql);
}
