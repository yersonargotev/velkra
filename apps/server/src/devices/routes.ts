import { Hono } from "hono";
import { z } from "zod";

import type { DeviceRegistry } from "./registry";
import { requireDevice } from "./require-device";

/** A taken receipt prefix conflicts with another Device; anything else is a bad request. */
function errorStatus(kind: string) {
  return kind === "ReceiptPrefixTaken" ? 409 : 400;
}

/** The body's string field, or "" when the body lacks it, so the registry refuses it. */
async function field(request: Request, key: string) {
  const body = z
    .object({ [key]: z.string() })
    .safeParse(await request.json().catch(() => null));
  return body.success ? (body.data[key] ?? "") : "";
}

/** Enrollment: issuing one-time codes and redeeming them. */
export function deviceRoutes(devices: DeviceRegistry, syncUrl: string | null) {
  return new Hono()
    .post("/enrollment-codes", requireDevice(devices), async (c) => {
      const result = await devices.issueEnrollmentCode(
        c.var.deviceId,
        await field(c.req.raw, "receiptPrefix"),
      );
      if (!result.ok)
        return c.json(
          { error: result.error.kind },
          errorStatus(result.error.kind),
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
      const result = await devices.redeem(await field(c.req.raw, "code"));
      if (!result.ok)
        return c.json(
          { error: result.error.kind },
          errorStatus(result.error.kind),
        );
      return c.json({ ...result.device, syncUrl }, 201);
    });
}
