import { ENV } from "../env";

const ENROLLMENT_KEY = "velkra.enrollment";

/** What this Device received when it was enrolled. */
export type Enrollment = {
  deviceId: string;
  /** The Device's credential for the API. */
  deviceSecret: string;
  receiptPrefix: string;
  /** The Store's Turso database, or null when Devices keep their records local. */
  syncUrl: string | null;
};

function isEnrollment(value: unknown): value is Enrollment {
  return (
    typeof value === "object" &&
    value !== null &&
    "deviceId" in value &&
    typeof value.deviceId === "string" &&
    "deviceSecret" in value &&
    typeof value.deviceSecret === "string" &&
    "receiptPrefix" in value &&
    typeof value.receiptPrefix === "string" &&
    "syncUrl" in value &&
    (value.syncUrl === null || typeof value.syncUrl === "string")
  );
}

/** This Device's enrollment, or null before it is enrolled. */
export function enrollment(): Enrollment | null {
  const stored = localStorage.getItem(ENROLLMENT_KEY);
  if (!stored) return null;
  try {
    const value: unknown = JSON.parse(stored);
    return isEnrollment(value) ? value : null;
  } catch {
    return null;
  }
}

/** The API could not be reached: no connection, or the server failed. */
type Unreachable = { kind: "Unreachable" };

async function post(path: string, body: unknown, deviceSecret?: string) {
  try {
    const response = await fetch(new URL(path, ENV.VITE_SERVER_URL), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(deviceSecret ? { authorization: `Bearer ${deviceSecret}` } : {}),
      },
      body: JSON.stringify(body),
    });
    if (response.status >= 500) return null;
    const json: unknown = await response.json();
    return { ok: response.ok, json };
  } catch {
    return null;
  }
}

function errorKind(json: unknown) {
  return typeof json === "object" && json !== null && "error" in json
    ? String(json.error)
    : "";
}

export type EnrollError = { kind: "CodeNotRedeemable" } | Unreachable;

/** Redeems a bootstrap or enrollment code online and keeps the enrollment on this Device. */
export async function enrollThisDevice(
  code: string,
): Promise<
  { ok: true; enrollment: Enrollment } | { ok: false; error: EnrollError }
> {
  const response = await post("/devices", { code });
  if (!response) return { ok: false, error: { kind: "Unreachable" } };
  if (!response.ok || !isEnrollment(response.json))
    return { ok: false, error: { kind: "CodeNotRedeemable" } };
  localStorage.setItem(ENROLLMENT_KEY, JSON.stringify(response.json));
  return { ok: true, enrollment: response.json };
}

export type IssueCodeError =
  | { kind: "ReceiptPrefixInvalid" }
  | { kind: "ReceiptPrefixTaken" }
  | { kind: "DeviceNotEnrolled" }
  | Unreachable;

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
  const { json } = response;
  if (
    response.ok &&
    typeof json === "object" &&
    json !== null &&
    "code" in json &&
    typeof json.code === "string" &&
    "expiresAt" in json &&
    typeof json.expiresAt === "string"
  )
    return { ok: true, code: json.code, expiresAt: new Date(json.expiresAt) };
  const kind = errorKind(json);
  return {
    ok: false,
    error:
      kind === "ReceiptPrefixInvalid" ||
      kind === "ReceiptPrefixTaken" ||
      kind === "DeviceNotEnrolled"
        ? { kind }
        : { kind: "Unreachable" },
  };
}

/** A Turso token for this Device, lasting 60 minutes or less. Throws when refused. */
export async function requestSyncToken() {
  const response = await post("/sync/token", {}, enrollment()?.deviceSecret);
  const json = response?.json;
  if (
    !response?.ok ||
    typeof json !== "object" ||
    json === null ||
    !("token" in json) ||
    typeof json.token !== "string" ||
    !("expiresAt" in json) ||
    typeof json.expiresAt !== "string"
  )
    throw new Error(
      `No sync token: ${errorKind(json) || "the API is unreachable"}`,
    );
  return { token: json.token, expiresAt: new Date(json.expiresAt) };
}
