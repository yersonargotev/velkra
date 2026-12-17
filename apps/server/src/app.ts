import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";

import type { DeviceRegistry } from "./devices/registry";
import { deviceRoutes } from "./devices/routes";
import type { StoreEvents } from "./store/store-events";
import { syncRoutes } from "./sync/routes";
import type { TokenIssuer } from "./sync/turso-tokens";

export type AppDependencies = {
  devices: DeviceRegistry;
  tokens: TokenIssuer;
  /** The Turso database Devices sync with, or null to keep each Device's records local. */
  syncUrl: string | null;
  /**
   * The Business Events in that database, or null without one: what the agent
   * routes (#92) run core against.
   */
  store: StoreEvents | null;
};

/** The API's routes, wired to their dependencies. */
export function createApp({ devices, tokens, syncUrl }: AppDependencies) {
  return new Hono()
    .get("/", (c) => c.text("OK"))
    .route("/", deviceRoutes(devices, syncUrl))
    .route("/", syncRoutes(devices, tokens));
}

/** The API as it runs: its routes, with request logging and CORS for the web app's origin. */
export function createServer({
  corsOrigin,
  ...dependencies
}: AppDependencies & { corsOrigin: string }) {
  return new Hono()
    .use(logger())
    .use(
      "/*",
      cors({ origin: corsOrigin, allowMethods: ["GET", "POST", "OPTIONS"] }),
    )
    .route("/", createApp(dependencies));
}
