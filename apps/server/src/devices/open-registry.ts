import { createClient } from "@libsql/client";

import type { Clock } from "@velkra/core/events";

import { ENV } from "../env.server";
import { createDeviceRegistry } from "./registry";

/** The device registry on the configured access database, ready to use. */
export async function openDeviceRegistry(clock: Clock) {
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
  const devices = createDeviceRegistry(client, clock);
  await devices.prepare();
  return devices;
}
