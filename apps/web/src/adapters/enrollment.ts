import { z } from "zod";

import { ENV } from "../env";

const ENROLLMENT_KEY = "velkra.enrollment";

/** What this Device received when it was enrolled. */
const enrollmentSchema = z.object({
  deviceId: z.string(),
  /** The Device's credential for the API. */
  deviceSecret: z.string(),
  receiptPrefix: z.string(),
  /** The Store's Turso database, or null when Devices keep their records local. */
  syncUrl: z.string().nullable(),
  /** Set once the API refuses this Device as revoked; it never syncs again. */
  revoked: z.boolean().default(false),
});
export type Enrollment = z.infer<typeof enrollmentSchema>;

const issuedCodeSchema = z.object({
  code: z.string(),
  expiresAt: z.coerce.date(),
});
const syncTokenSchema = z.object({
  token: z.string(),
  expiresAt: z.coerce.date(),
});
const errorSchema = z.object({ error: z.string() });
const devicesSchema = z.object({
  devices: z.array(
    z.object({
      deviceId: z.string(),
      receiptPrefix: z.string(),
      enrolledAt: z.coerce.date(),
      revokedAt: z.coerce.date().nullable(),
    }),
  ),
});
const revokedSchema = z.object({ revokedAt: z.coerce.date() });

/** This Device's enrollment, or null before it is enrolled. */
export function enrollment(): Enrollment | null {
  try {
    const stored = enrollmentSchema.safeParse(
      JSON.parse(localStorage.getItem(ENROLLMENT_KEY) ?? "null"),
    );
    return stored.success ? stored.data : null;
  } catch {
    return null;
  }
}

/** Remembers that the API refused this Device as revoked, across reloads. */
export function markThisDeviceRevoked() {
  const enrolled = enrollment();
  if (enrolled)
    localStorage.setItem(
      ENROLLMENT_KEY,
      JSON.stringify({ ...enrolled, revoked: true }),
    );
}

/** This enrolled Device's id. Throws before enrollment. */
export function thisDeviceId() {
  const enrolled = enrollment();
  if (!enrolled) throw new Error("This Device is not enrolled.");
  return enrolled.deviceId;
}

/** The API's answer, or null when it could not be reached or failed. */
async function call(
  method: "GET" | "POST",
  path: string,
  body: unknown,
  deviceSecret?: string,
) {
  try {
    const headers = {
      "content-type": "application/json",
      ...(deviceSecret ? { authorization: `Bearer ${deviceSecret}` } : {}),
    };
    const response = await fetch(
      new URL(path, ENV.VITE_SERVER_URL),
      method === "GET"
        ? { method, headers }
        : { method, headers, body: JSON.stringify(body) },
    );
    if (response.status >= 500) return null;
    const json: unknown = await response.json();
    return { ok: response.ok, json };
  } catch {
    return null;
  }
}

function post(path: string, body: unknown, deviceSecret?: string) {
  return call("POST", path, body, deviceSecret);
}

function errorKind(json: unknown) {
  const parsed = errorSchema.safeParse(json);
  return parsed.success ? parsed.data.error : "";
}

/** The API's refusal as one of `kinds`; anything else counts as unreachable. */
function refusal<K extends string>(
  json: unknown,
  kinds: readonly [K, ...K[]],
): { kind: K } | Unreachable {
  const kind = z.enum(kinds).safeParse(errorKind(json));
  return kind.success ? { kind: kind.data } : { kind: "Unreachable" };
}

/** The API's refusal of this Device: never enrolled, or revoked since. */
const DEVICE_REFUSALS = ["DeviceNotEnrolled", "DeviceRevoked"] as const;

/** The API could not be reached: no connection, or the server failed. */
type Unreachable = { kind: "Unreachable" };

export type EnrollError = { kind: "CodeNotRedeemable" } | Unreachable;

/** Redeems a bootstrap or enrollment code online and keeps the enrollment on this Device. */
export async function enrollThisDevice(
  code: string,
): Promise<
  { ok: true; enrollment: Enrollment } | { ok: false; error: EnrollError }
> {
  const response = await post("/devices", { code });
  if (!response) return { ok: false, error: { kind: "Unreachable" } };
  const enrolled = enrollmentSchema.safeParse(response.json);
  if (!response.ok || !enrolled.success)
    return { ok: false, error: { kind: "CodeNotRedeemable" } };
  localStorage.setItem(ENROLLMENT_KEY, JSON.stringify(enrolled.data));
  return { ok: true, enrollment: enrolled.data };
}

const ISSUE_CODE_ERRORS = [
  "ReceiptPrefixInvalid",
  "ReceiptPrefixTaken",
  ...DEVICE_REFUSALS,
] as const;

export type IssueCodeError =
  { kind: (typeof ISSUE_CODE_ERRORS)[number] } | Unreachable;

/** Asks the API for a one-time code, valid for 10 minutes, that enrolls another Device. */
export async function issueEnrollmentCode(
  receiptPrefix: string,
): Promise<
  | { ok: true; code: string; expiresAt: Date }
  | { ok: false; error: IssueCodeError }
> {
  const response = await post(
    "/enrollment-codes",
    { receiptPrefix },
    enrollment()?.deviceSecret,
  );
  if (!response) return { ok: false, error: { kind: "Unreachable" } };
  const issued = issuedCodeSchema.safeParse(response.json);
  if (response.ok && issued.success) return { ok: true, ...issued.data };
  return { ok: false, error: refusal(response.json, ISSUE_CODE_ERRORS) };
}

export type SyncToken = z.infer<typeof syncTokenSchema>;

export type SyncTokenError =
  { kind: (typeof DEVICE_REFUSALS)[number] } | Unreachable;

/** A Turso token for this Device, lasting 60 minutes or less. A revoked Device is refused. */
export async function requestSyncToken(): Promise<
  { ok: true; token: SyncToken } | { ok: false; error: SyncTokenError }
> {
  const response = await post("/sync/token", {}, enrollment()?.deviceSecret);
  if (!response) return { ok: false, error: { kind: "Unreachable" } };
  const token = syncTokenSchema.safeParse(response.json);
  if (response.ok && token.success) return { ok: true, token: token.data };
  return { ok: false, error: refusal(response.json, DEVICE_REFUSALS) };
}

export type StoreDevice = z.infer<typeof devicesSchema>["devices"][number];

export type ListDevicesError =
  { kind: (typeof DEVICE_REFUSALS)[number] } | Unreachable;

/** Every Device enrolled in the Store, revoked ones included. Needs a connection. */
export async function listDevices(): Promise<
  { ok: true; devices: StoreDevice[] } | { ok: false; error: ListDevicesError }
> {
  const response = await call(
    "GET",
    "/devices",
    null,
    enrollment()?.deviceSecret,
  );
  if (!response) return { ok: false, error: { kind: "Unreachable" } };
  const listed = devicesSchema.safeParse(response.json);
  if (response.ok && listed.success)
    return { ok: true, devices: listed.data.devices };
  return { ok: false, error: refusal(response.json, DEVICE_REFUSALS) };
}

const REVOKE_ERRORS = [
  "DeviceNotFound",
  "RevokingThisDevice",
  ...DEVICE_REFUSALS,
] as const;

export type RevokeDeviceError =
  { kind: (typeof REVOKE_ERRORS)[number] } | Unreachable;

/**
 * Revokes another Device: the API refuses it new tokens, so it loses access
 * at its next sync. Needs a connection.
 */
export async function revokeDevice(
  deviceId: string,
): Promise<
  { ok: true; revokedAt: Date } | { ok: false; error: RevokeDeviceError }
> {
  const response = await post(
    `/devices/${encodeURIComponent(deviceId)}/revoke`,
    {},
    enrollment()?.deviceSecret,
  );
  if (!response) return { ok: false, error: { kind: "Unreachable" } };
  const revoked = revokedSchema.safeParse(response.json);
  if (response.ok && revoked.success)
    return { ok: true, revokedAt: revoked.data.revokedAt };
  return { ok: false, error: refusal(response.json, REVOKE_ERRORS) };
}
