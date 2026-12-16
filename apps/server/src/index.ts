import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";

import { createApp } from "./app";
import { openDeviceRegistry } from "./devices/open-registry";
import { ENV } from "./env.server";
import {
  reusedTokens,
  tursoPlatformTokens,
  unauthenticatedTokens,
} from "./sync/turso-tokens";

const clock = { now: () => new Date() };
const { TURSO_ORGANIZATION, TURSO_DATABASE, TURSO_API_TOKEN } = ENV;

function tokenIssuer() {
  if (TURSO_ORGANIZATION && TURSO_DATABASE && TURSO_API_TOKEN)
    return reusedTokens(
      tursoPlatformTokens(
        {
          organization: TURSO_ORGANIZATION,
          database: TURSO_DATABASE,
          apiToken: TURSO_API_TOKEN,
        },
        clock,
      ),
      clock,
    );
  if (ENV.NODE_ENV === "production" && ENV.SYNC_URL)
    throw new Error(
      "SYNC_URL needs TURSO_ORGANIZATION, TURSO_DATABASE, and TURSO_API_TOKEN to issue tokens.",
    );
  return unauthenticatedTokens(clock);
}

const server = new Hono();

server.use(logger());
server.use(
  "/*",
  cors({
    origin: ENV.CORS_ORIGIN,
    allowMethods: ["GET", "POST", "OPTIONS"],
  }),
);
server.route(
  "/",
  createApp({
    devices: await openDeviceRegistry(clock),
    tokens: tokenIssuer(),
    syncUrl: ENV.SYNC_URL || null,
  }),
);

export default server;
