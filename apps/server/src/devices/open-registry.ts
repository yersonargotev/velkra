import { createClient } from "@libsql/client";

import type { Clock } from "@velkra/core/events";

import { openAccess } from "../access";
import { ENV } from "../env.server";

/** The registries on the configured access database, ready to use. */
export async function openAccessDatabase(clock: Clock) {
  const client = createClient({
    url: ENV.ACCESS_DATABASE_URL,
    authToken: ENV.ACCESS_DATABASE_AUTH_TOKEN,
  });
  if (ENV.ACCESS_DATABASE_URL.startsWith("file:")) {
    // The running API and the bootstrap-code command share a local file: wait
    // for each other's writes instead of failing.
    await client.execute("pragma journal_mode = wal");
    await client.execute("pragma busy_timeout = 5000");
  }
  return openAccess(client, clock);
}
