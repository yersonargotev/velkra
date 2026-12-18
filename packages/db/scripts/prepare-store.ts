/**
 * Creates what the Store's database keeps beside its Business Events: the
 * stamp of when each one reaches it (arrivals.ts) and the log of redactions
 * the API follows (redactions.ts). Run it once, after the first Device has
 * synced (the triggers need its table); running it again changes nothing:
 *
 *   bun run db:prepare-store http://127.0.0.1:8081
 *   SYNC_AUTH_TOKEN=$(turso db tokens create <db> -e 1d) bun run db:prepare-store <url>
 *
 * Events that reached the Store before it ran keep no arrival time.
 */
import { stampArrivals } from "../src/arrivals";
import { logRedactions } from "../src/redactions";

const [url] = process.argv.slice(2);
if (!url) {
  console.error("Usage: bun run db:prepare-store <store-database-url>");
  process.exit(1);
}
const connection = { url, authToken: process.env["SYNC_AUTH_TOKEN"] };
await stampArrivals(connection);
await logRedactions(connection);
console.log(
  "The Store now stamps when each Business Event reaches it and logs each redaction.",
);
