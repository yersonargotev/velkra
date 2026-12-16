/**
 * Devices as Business Events. The API's access database decides that a Device
 * is revoked; the Administrator's Device records it as an event too, so every
 * Device learns it at its next sync and can flag what the revoked Device
 * recorded afterwards. The Administrator also designates the Register Device,
 * the one Device that confirms Daily Closes.
 */
import type { Actor, BusinessEvent, Ports } from "../events";

const DEVICE_REVOKED = "DeviceRevoked";
const REGISTER_DEVICE_DESIGNATED = "RegisterDeviceDesignated";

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

/** The Device on which Daily Closes are confirmed, as the Administrator last designated it. */
export type RegisterDevice = {
  deviceId: string;
  receiptPrefix: string;
  designatedAt: Date;
  designatedBy: string;
};

type RegisterDeviceDesignated = { deviceId: string; receiptPrefix: string };

export type DesignateRegisterDeviceError =
  | { kind: "AdministratorOnly" }
  /** A revoked Device never syncs again, so it cannot be the Register Device. */
  | { kind: "DeviceRevoked" };

/**
 * The Administrator designates the Register Device. A designation replaces
 * the one before; once a Device has it, only that Device confirms Daily
 * Closes, offline too.
 */
export async function designateRegisterDevice(
  ports: Ports,
  actor: Actor,
  input: { deviceId: string; receiptPrefix: string },
): Promise<{ ok: true } | { ok: false; error: DesignateRegisterDeviceError }> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const revoked = await listRevokedDevices(ports);
  if (revoked.some((device) => device.deviceId === input.deviceId))
    return { ok: false, error: { kind: "DeviceRevoked" } };
  const payload: RegisterDeviceDesignated = {
    deviceId: input.deviceId,
    receiptPrefix: input.receiptPrefix,
  };
  await ports.events.append({
    id: ports.ids.next(),
    type: REGISTER_DEVICE_DESIGNATED,
    domain: "access",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: ports.clock.now(),
    authorization: null,
  });
  return { ok: true };
}

/**
 * The Register Device: the latest designation in Device time, or null before
 * any, or once the designated Device is revoked, until another is designated.
 */
export async function registerDevice({
  events,
}: Pick<Ports, "events">): Promise<RegisterDevice | null> {
  const [designations, revoked] = await Promise.all([
    events.ofType(REGISTER_DEVICE_DESIGNATED),
    listRevokedDevices({ events }),
  ]);
  const latest = designations.at(-1);
  if (!latest) return null;
  const { deviceId, receiptPrefix } = registerDeviceDesignated(latest);
  if (revoked.some((device) => device.deviceId === deviceId)) return null;
  return {
    deviceId,
    receiptPrefix,
    designatedAt: latest.deviceTime,
    designatedBy: latest.userId,
  };
}

function registerDeviceDesignated(
  event: BusinessEvent,
): RegisterDeviceDesignated {
  const { payload } = event;
  // Payloads arrive through sync from other Devices, so they are checked.
  if (
    typeof payload === "object" &&
    payload !== null &&
    "deviceId" in payload &&
    typeof payload.deviceId === "string" &&
    "receiptPrefix" in payload &&
    typeof payload.receiptPrefix === "string"
  )
    return { deviceId: payload.deviceId, receiptPrefix: payload.receiptPrefix };
  throw new Error(
    `Business Event ${event.id} is not a valid Register Device designation.`,
  );
}
