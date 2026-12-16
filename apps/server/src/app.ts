import { Hono } from "hono";

import type { DeviceRegistry } from "./devices/registry";
import { deviceRoutes } from "./devices/routes";
import { syncRoutes } from "./sync/routes";
import type { TokenIssuer } from "./sync/turso-tokens";

export type AppDependencies = {
  devices: DeviceRegistry;
  tokens: TokenIssuer;
  /** The Turso database Devices sync with, or null to keep each Device's records local. */
  syncUrl: string | null;
};

/** The API's routes, wired to their dependencies. */
export function createApp({ devices, tokens, syncUrl }: AppDependencies) {
  return new Hono()
    .get("/", (c) => c.text("OK"))
    .route("/", deviceRoutes(devices, syncUrl))
    .route("/", syncRoutes(devices, tokens));
}
