/** The API on Bun, for development and the end-to-end tests; production runs worker.ts. */
import { memoryKv } from "./agents/memory-kv";
import { createServer } from "./app";
import { openAccessDatabase } from "./devices/open-registry";
import { ENV } from "./env.server";
import { storeEvents } from "./store/store-events";
import { platformTokens, unauthenticatedTokens } from "./sync/turso-tokens";

const clock = { now: () => new Date() };
const { TURSO_ORGANIZATION, TURSO_DATABASE, TURSO_API_TOKEN } = ENV;

function tokenIssuer() {
  if (TURSO_ORGANIZATION && TURSO_DATABASE && TURSO_API_TOKEN)
    return platformTokens(
      {
        organization: TURSO_ORGANIZATION,
        database: TURSO_DATABASE,
        apiToken: TURSO_API_TOKEN,
      },
      clock,
    );
  if (ENV.NODE_ENV === "production" && ENV.SYNC_URL)
    throw new Error(
      "SYNC_URL needs TURSO_ORGANIZATION, TURSO_DATABASE, and TURSO_API_TOKEN to issue tokens.",
    );
  return unauthenticatedTokens(clock);
}

const tokens = tokenIssuer();
const syncUrl = ENV.SYNC_URL || null;

// Bun serves the default export on PORT, 3000 unless set.
const origin = `http://localhost:${Bun.env["PORT"] ?? 3000}`;

export default createServer({
  corsOrigin: ENV.CORS_ORIGIN,
  ...(await openAccessDatabase(clock)),
  tokens,
  syncUrl,
  store: syncUrl ? storeEvents(syncUrl, tokens) : null,
  // Agents' logins last as long as the process.
  oauthKv: memoryKv(),
  origin,
});
