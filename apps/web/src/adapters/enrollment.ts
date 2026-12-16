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

/** This enrolled Device's id. Throws before enrollment. */
export function thisDeviceId() {
  const enrolled = enrollment();
  if (!enrolled) throw new Error("This Device is not enrolled.");
  return enrolled.deviceId;
}

/** The API's answer, or null when it could not be reached or failed. */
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
  const parsed = errorSchema.safeParse(json);
  return parsed.success ? parsed.data.error : "";
}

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
  "DeviceNotEnrolled",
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
  const kind = z.enum(ISSUE_CODE_ERRORS).safeParse(errorKind(response.json));
  return {
    ok: false,
    error: kind.success ? { kind: kind.data } : { kind: "Unreachable" },
  };
}

/** A Turso token for this Device, lasting 60 minutes or less. Throws when refused. */
export async function requestSyncToken() {
  const response = await post("/sync/token", {}, enrollment()?.deviceSecret);
  const token = syncTokenSchema.safeParse(response?.json);
  if (!response?.ok || !token.success)
    throw new Error(
      `No sync token: ${errorKind(response?.json) || "the API is unreachable"}`,
    );
  return token.data;
}
