import { Hono } from "hono";

import type { DeviceRegistry } from "./registry";

/** The enrolled Device behind a request's bearer credential, or null. */
export async function requestingDevice(
  devices: DeviceRegistry,
  authorization: string | undefined,
) {
  const secret = authorization?.match(/^Bearer (.+)$/)?.[1];
  return secret ? devices.authenticate(secret) : null;
}

/** A string field of a JSON body, or "" when it is missing. */
function text(body: unknown, key: string) {
  const value: unknown =
    typeof body === "object" && body !== null
      ? Reflect.get(body, key)
      : undefined;
  return typeof value === "string" ? value : "";
}

/** Enrollment: issuing one-time codes and redeeming them. */
export function deviceRoutes(devices: DeviceRegistry, syncUrl: string | null) {
  return new Hono()
    .post("/enrollment-codes", async (c) => {
      const deviceId = await requestingDevice(
        devices,
        c.req.header("authorization"),
      );
      if (!deviceId) return c.json({ error: "DeviceNotEnrolled" }, 401);
      const body: unknown = await c.req.json().catch(() => null);
      const result = await devices.issueEnrollmentCode(
        deviceId,
        text(body, "receiptPrefix"),
      );
      if (!result.ok)
        return c.json(
          { error: result.error.kind },
          result.error.kind === "ReceiptPrefixTaken" ? 409 : 400,
        );
      return c.json(
        {
          code: result.issued.code,
          expiresAt: result.issued.expiresAt.toISOString(),
        },
        201,
      );
    })
    .post("/devices", async (c) => {
      const body: unknown = await c.req.json().catch(() => null);
      const result = await devices.redeem(text(body, "code"));
      if (!result.ok)
        return c.json(
          { error: result.error.kind },
          result.error.kind === "ReceiptPrefixTaken" ? 409 : 400,
        );
      return c.json({ ...result.device, syncUrl }, 201);
    });
}
