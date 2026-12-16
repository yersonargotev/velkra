import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { z } from "zod";

/**
 * When each Business Event reached the Store's database, at the Store's clock
 * (docs/research/server-arrival-time.md). Turso Sync has no server hook, so a
 * trigger on the Store's database stamps each event as a push delivers it,
 * and every Device receives the stamps on its next pull.
 *
 * Neither the table nor the trigger is in a Device migration: they are
 * created once on the Store's database with `bun run db:stamp-arrivals`.
 * The table stays out of the Drizzle schema for the same reason.
 */
export const eventArrivals = sqliteTable("event_arrivals", {
  eventId: text("event_id").primaryKey(),
  /** UTC milliseconds since the epoch, at the Store's clock. */
  arrivedAt: integer("arrived_at", { mode: "timestamp_ms" }).notNull(),
});

/**
 * Creates the stamp on the Store's database. The trigger reaches every Device
 * with the schema, so it must do nothing there: only a Device's database holds
 * Turso Sync's change log, `turso_cdc`. `INSERT OR IGNORE` keeps the first
 * arrival when a push is retried. Running them again changes nothing.
 */
export const STAMP_ARRIVALS = [
  "CREATE TABLE IF NOT EXISTS event_arrivals (event_id TEXT PRIMARY KEY, arrived_at INTEGER NOT NULL)",
  `CREATE TRIGGER IF NOT EXISTS stamp_arrival AFTER INSERT ON business_events
  WHEN NOT EXISTS (SELECT 1 FROM sqlite_schema WHERE name = 'turso_cdc')
  BEGIN
    INSERT OR IGNORE INTO event_arrivals
    VALUES (NEW.id, CAST(unixepoch('subsec') * 1000 AS INTEGER));
  END`,
] as const;

const pipelineAnswer = z.object({
  results: z.array(z.object({ type: z.string() })),
});

/** Whether a pipeline answer reports its one statement as run. */
function executed(body: string) {
  try {
    const answer = pipelineAnswer.safeParse(JSON.parse(body));
    return answer.success && answer.data.results[0]?.type === "ok";
  } catch {
    return false;
  }
}

/**
 * Runs the statements on the Store's database itself, over its HTTP API, as
 * `turso db shell` does: a local `tursodb` sync server needs no token, Turso
 * Cloud a database token.
 */
export async function stampArrivals(url: string, authToken?: string) {
  for (const sql of STAMP_ARRIVALS) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- the trigger needs the table
    const response = await fetch(`${url.replace(/\/$/, "")}/v2/pipeline`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(authToken ? { authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({ requests: [{ type: "execute", stmt: { sql } }] }),
    });
    // oxlint-disable-next-line eslint/no-await-in-loop -- read with its request
    const body = await response.text();
    if (!response.ok || !executed(body))
      throw new Error(
        `The Store refused the arrival stamp: ${response.status} ${body}`,
      );
  }
}
