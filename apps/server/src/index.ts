/** The API on Bun, for development and the end-to-end tests; production runs worker.ts. */
import { createServer } from "./app";
import { openDeviceRegistry } from "./devices/open-registry";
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

export default createServer({
  corsOrigin: ENV.CORS_ORIGIN,
  devices: await openDeviceRegistry(clock),
  tokens,
  syncUrl,
  store: syncUrl ? storeEvents(syncUrl, tokens) : null,
});
