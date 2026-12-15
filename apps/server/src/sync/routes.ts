import { Hono } from "hono";

import type { DeviceRegistry } from "../devices/registry";
import { requestingDevice } from "../devices/routes";
import type { TokenIssuer } from "./turso-tokens";

/** Short-lived Turso tokens, for enrolled Devices only. */
export function syncRoutes(devices: DeviceRegistry, tokens: TokenIssuer) {
  return new Hono().post("/sync/token", async (c) => {
    const deviceId = await requestingDevice(
      devices,
      c.req.header("authorization"),
    );
    if (!deviceId) return c.json({ error: "DeviceNotEnrolled" }, 401);
    const { token, expiresAt } = await tokens.issue();
    return c.json({ token, expiresAt: expiresAt.toISOString() });
  });
}
