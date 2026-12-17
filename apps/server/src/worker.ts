/**
 * The API on Cloudflare Workers, where it runs in production
 * (README.md#deployment). Its settings are the Worker's secrets, its access
 * database is a Turso Cloud database it reaches over HTTP, and agents' OAuth
 * state lives in its KV namespace.
 */
import { createClient } from "@libsql/client/web";
import { z } from "zod";

import { openAccess } from "./access";
import type { OAuthKv } from "./agents/memory-kv";
import { createServer } from "./app";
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
  OAUTH_KV: z.custom<OAuthKv>(
    (binding) => typeof binding === "object" && binding !== null,
    "OAUTH_KV must be a KV namespace binding",
  ),
});

const clock = { now: () => new Date() };

/** The API, on the origin the Worker is served at, where agents reach its MCP server. */
async function start(env: unknown, origin: string) {
  const config = settings.parse(env);
  const access = await openAccess(
    createClient({
      url: config.ACCESS_DATABASE_URL,
      authToken: config.ACCESS_DATABASE_AUTH_TOKEN,
    }),
    clock,
  );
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
    ...access,
    tokens,
    syncUrl: config.SYNC_URL,
    store: storeEvents(config.SYNC_URL, tokens),
    oauthKv: config.OAUTH_KV,
    origin,
  });
}

/** Started on the isolate's first request, since a Worker does no I/O before one. */
let server: ReturnType<typeof start> | undefined;

export default {
  async fetch(
    request: Request,
    env: unknown,
    context: Parameters<Awaited<ReturnType<typeof start>>["fetch"]>[1],
  ) {
    server ??= start(env, new URL(request.url).origin).catch(
      (error: unknown) => {
        server = undefined;
        throw error;
      },
    );
    return (await server).fetch(request, context);
  },
};
