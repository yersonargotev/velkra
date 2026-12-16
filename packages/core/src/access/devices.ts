/**
 * Device revocations as Business Events. The API's access database decides
 * that a Device is revoked; the Administrator's Device records it as an event
 * too, so every Device learns it at its next sync and can flag what the
 * revoked Device recorded afterwards.
 */
import type { Actor, BusinessEvent, Ports } from "../events";

const DEVICE_REVOKED = "DeviceRevoked";

/** A Device an Administrator revoked, and when the API revoked it. */
export type RevokedDevice = {
  deviceId: string;
  receiptPrefix: string;
  revokedAt: Date;
};

type DeviceRevoked = {
  deviceId: string;
  receiptPrefix: string;
  /** ISO 8601, as the API answered. */
  revokedAt: string;
};

export type RecordDeviceRevocationError = { kind: "AdministratorOnly" };

/** Records a revocation the API confirmed, so it syncs to every Device. */
export async function recordDeviceRevocation(
  { events, clock, ids }: Ports,
  actor: Actor,
  input: RevokedDevice,
): Promise<{ ok: true } | { ok: false; error: RecordDeviceRevocationError }> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const payload: DeviceRevoked = {
    deviceId: input.deviceId,
    receiptPrefix: input.receiptPrefix,
    revokedAt: input.revokedAt.toISOString(),
  };
  await events.append({
    id: ids.next(),
    type: DEVICE_REVOKED,
    domain: "access",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: clock.now(),
    authorization: null,
  });
  return { ok: true };
}

/** Every revoked Device this Device knows of, each with its earliest revocation. */
export async function listRevokedDevices({
  events,
}: Pick<Ports, "events">): Promise<RevokedDevice[]> {
  const revoked = new Map<string, RevokedDevice>();
  for (const event of await events.ofType(DEVICE_REVOKED)) {
    const device = deviceRevoked(event);
    const known = revoked.get(device.deviceId);
    if (!known || device.revokedAt < known.revokedAt)
      revoked.set(device.deviceId, device);
  }
  return [...revoked.values()];
}

function deviceRevoked(event: BusinessEvent): RevokedDevice {
  const { payload } = event;
  // Payloads arrive through sync from other Devices, so they are checked.
  if (
    typeof payload === "object" &&
    payload !== null &&
    "deviceId" in payload &&
    typeof payload.deviceId === "string" &&
    "receiptPrefix" in payload &&
    typeof payload.receiptPrefix === "string" &&
    "revokedAt" in payload &&
    typeof payload.revokedAt === "string" &&
    !Number.isNaN(Date.parse(payload.revokedAt))
  )
    return {
      deviceId: payload.deviceId,
      receiptPrefix: payload.receiptPrefix,
      revokedAt: new Date(payload.revokedAt),
    };
  throw new Error(
    `Business Event ${event.id} is not a valid Device revocation.`,
  );
}
