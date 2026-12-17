/**
 * The API on Cloudflare Workers, where it runs in production
 * (README.md#deployment). Its settings are the Worker's secrets, and its access
 * database is a Turso Cloud database it reaches over HTTP.
 */
import { createClient } from "@libsql/client/web";
import { z } from "zod";

import { createServer } from "./app";
import { createDeviceRegistry } from "./devices/registry";
import { storeEvents } from "./store/store-events";
import { platformTokens } from "./sync/turso-tokens";

const settings = z.object({
  // An origin as browsers send it, so a trailing slash or path cannot break CORS.
  CORS_ORIGIN: z.url().transform((url) => new URL(url).origin),
  ACCESS_DATABASE_URL: z.string().min(1),
  ACCESS_DATABASE_AUTH_TOKEN: z.string().min(1),
  SYNC_URL: z.string().min(1),
  TURSO_ORGANIZATION: z.string().min(1),
  TURSO_DATABASE: z.string().min(1),
  TURSO_API_TOKEN: z.string().min(1),
});

const clock = { now: () => new Date() };

async function start(env: unknown) {
  const config = settings.parse(env);
  const devices = createDeviceRegistry(
    createClient({
      url: config.ACCESS_DATABASE_URL,
      authToken: config.ACCESS_DATABASE_AUTH_TOKEN,
    }),
    clock,
  );
  await devices.prepare();
  const tokens = platformTokens(
    {
      organization: config.TURSO_ORGANIZATION,
      database: config.TURSO_DATABASE,
      apiToken: config.TURSO_API_TOKEN,
    },
    clock,
  );
  return createServer({
    corsOrigin: config.CORS_ORIGIN,
    devices,
    tokens,
    syncUrl: config.SYNC_URL,
    store: storeEvents(config.SYNC_URL, tokens),
  });
}

/** Started on the isolate's first request, since a Worker does no I/O before one. */
let server: ReturnType<typeof start> | undefined;

export default {
  async fetch(request: Request, env: unknown) {
    server ??= start(env).catch((error: unknown) => {
      server = undefined;
      throw error;
    });
    return (await server).fetch(request);
  },
};
