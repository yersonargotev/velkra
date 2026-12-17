import { Hono } from "hono";
import { z } from "zod";

import type { AgentConnections } from "../agents/connections";
import type { DeviceRegistry } from "./registry";
import { requireDevice } from "./require-device";

/** Conflicts with another Device or this one, an unknown Device, or else a bad request. */
function errorStatus(kind: string) {
  if (kind === "ReceiptPrefixTaken" || kind === "RevokingThisDevice")
    return 409;
  return kind === "DeviceNotFound" ? 404 : 400;
}

/** The body's string field, or "" when the body lacks it, so the registry refuses it. */
async function field(request: Request, key: string) {
  const body = z
    .object({ [key]: z.string() })
    .safeParse(await request.json().catch(() => null));
  return body.success ? (body.data[key] ?? "") : "";
}

/**
 * Enrollment: issuing one-time codes and redeeming them; listing and revoking
 * Devices, and beside them the Agent Connections they approved.
 */
export function deviceRoutes(
  devices: DeviceRegistry,
  agents: AgentConnections,
  syncUrl: string | null,
) {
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
    })
    .get("/devices", requireDevice(devices), async (c) => {
      const [listed, connections] = await Promise.all([
        devices.list(),
        agents.list(),
      ]);
      return c.json({
        devices: listed.map((device) => ({
          deviceId: device.deviceId,
          receiptPrefix: device.receiptPrefix,
          enrolledAt: device.enrolledAt.toISOString(),
          revokedAt: device.revokedAt?.toISOString() ?? null,
        })),
        // Apart from phones: no Receipt Prefix, and an end of their own.
        agentConnections: connections.map((connection) => ({
          agentConnectionId: connection.id,
          clientName: connection.clientName,
          approvedAt: connection.approvedAt.toISOString(),
          endsAt: connection.endsAt.toISOString(),
          revokedAt: connection.revokedAt?.toISOString() ?? null,
        })),
      });
    })
    .post("/devices/:deviceId/revoke", requireDevice(devices), async (c) => {
      const deviceId = c.req.param("deviceId");
      let result = await devices.revoke(deviceId, c.var.deviceId);
      // Agent Connections are revoked through the same route, by their id.
      if (!result.ok && result.error.kind === "DeviceNotFound") {
        const revoked = await agents.revoke(deviceId);
        if (revoked.ok) result = revoked;
      }
      if (!result.ok)
        return c.json(
          { error: result.error.kind },
          errorStatus(result.error.kind),
        );
      return c.json({ deviceId, revokedAt: result.revokedAt.toISOString() });
    });
}
