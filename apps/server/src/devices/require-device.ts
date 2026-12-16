import { createMiddleware } from "hono/factory";

import type { DeviceRegistry } from "./registry";

/**
 * Admits only enrolled Devices, identified by the bearer credential they got
 * at enrollment, and hands the route the Device's id.
 */
export function requireDevice(devices: DeviceRegistry) {
  return createMiddleware<{ Variables: { deviceId: string } }>(
    async (c, next) => {
      const secret = c.req.header("authorization")?.match(/^Bearer (.+)$/)?.[1];
      const deviceId = secret ? await devices.authenticate(secret) : null;
      if (!deviceId) return c.json({ error: "DeviceNotEnrolled" }, 401);
      c.set("deviceId", deviceId);
      return next();
    },
  );
}
