/**
 * Makes the Store's database stamp when each Business Event reaches it. Run
 * it once, after the first Device has synced (the trigger needs its table):
 *
 *   bun run db:stamp-arrivals http://127.0.0.1:8081
 *   SYNC_AUTH_TOKEN=$(turso db tokens create <db> -e 1d) bun run db:stamp-arrivals <url>
 *
 * Events that reached the Store before it ran keep no arrival time.
 */
import { stampArrivals } from "../src/arrivals";

const [url] = process.argv.slice(2);
if (!url) {
  console.error("Usage: bun run db:stamp-arrivals <store-database-url>");
  process.exit(1);
}
await stampArrivals({ url, authToken: process.env["SYNC_AUTH_TOKEN"] });
console.log("The Store now stamps when each Business Event reaches it.");
