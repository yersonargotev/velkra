import { Hono } from "hono";

import type { DeviceRegistry } from "../devices/registry";
import { requireDevice } from "../devices/require-device";
import type { TokenIssuer } from "./turso-tokens";

/** Short-lived Turso tokens, for enrolled Devices only. */
export function syncRoutes(devices: DeviceRegistry, tokens: TokenIssuer) {
  return new Hono().post("/sync/token", requireDevice(devices), async (c) => {
    const { token, expiresAt } = await tokens.issue();
    return c.json({ token, expiresAt: expiresAt.toISOString() });
  });
}
