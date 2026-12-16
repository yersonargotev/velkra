import { createMiddleware } from "hono/factory";

import type { DeviceRegistry } from "./registry";

/**
 * Admits only enrolled Devices that are not revoked, identified by the bearer
 * credential they got at enrollment, and hands the route the Device's id.
 */
export function requireDevice(devices: DeviceRegistry) {
  return createMiddleware<{ Variables: { deviceId: string } }>(
    async (c, next) => {
      const secret = c.req.header("authorization")?.match(/^Bearer (.+)$/)?.[1];
      const device = secret ? await devices.authenticate(secret) : null;
      if (!device) return c.json({ error: "DeviceNotEnrolled" }, 401);
      if (device.revoked) return c.json({ error: "DeviceRevoked" }, 403);
      c.set("deviceId", device.deviceId);
      return next();
    },
  );
}
