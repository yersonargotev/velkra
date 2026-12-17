import { z } from "zod";

import { ENV } from "../env";

const ENROLLMENT_KEY = "velkra.enrollment";
/** The receipt prefix of each Device in the Store's list, as last fetched. */
const DEVICE_PREFIXES_KEY = "velkra.devicePrefixes";
/** The client name of each Agent Connection in the Store's list, as last fetched. */
const AGENT_NAMES_KEY = "velkra.agentNames";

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
  agentConnections: z.array(
    z.object({
      agentConnectionId: z.string(),
      clientName: z.string(),
      approvedAt: z.coerce.date(),
      endsAt: z.coerce.date(),
      revokedAt: z.coerce.date().nullable(),
    }),
  ),
});
const revokedSchema = z.object({ revokedAt: z.coerce.date() });
const agentApprovalSchema = z.object({
  clientName: z.string(),
  returnsTo: z.string(),
});
const agentConnectionSchema = z.object({
  clientName: z.string(),
  endsAt: z.coerce.date(),
});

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

/**
 * The API's answer, or null when it could not be reached or failed. An
 * enrolled Device sends its credential.
 */
async function call(method: "GET" | "POST", path: string, body?: unknown) {
  try {
    const deviceSecret = enrollment()?.deviceSecret;
    const headers = {
      "content-type": "application/json",
      ...(deviceSecret ? { authorization: `Bearer ${deviceSecret}` } : {}),
    };
    const response = await fetch(
      new URL(path, ENV.VITE_SERVER_URL),
      method === "GET"
        ? { method, headers }
        : { method, headers, body: JSON.stringify(body ?? {}) },
    );
    if (response.status >= 500) return null;
    const json: unknown = await response.json();
    return { ok: response.ok, json };
  } catch {
    return null;
  }
}

/** The API could not be reached: no connection, or the server failed. */
type Unreachable = { kind: "Unreachable" };

/**
 * Asks the API and reads its answer with `schema`, or its refusal as one of
 * `kinds`; any other answer counts as unreachable.
 */
async function ask<T, K extends string>(
  request: { method: "GET" | "POST"; path: string; body?: unknown },
  schema: z.ZodType<T>,
  kinds: readonly [K, ...K[]],
): Promise<
  { ok: true; value: T } | { ok: false; error: { kind: K } | Unreachable }
> {
  const response = await call(request.method, request.path, request.body);
  if (!response) return { ok: false, error: { kind: "Unreachable" } };
  const answer = schema.safeParse(response.json);
  if (response.ok && answer.success) return { ok: true, value: answer.data };
  const refusal = z.enum(kinds).safeParse(errorKind(response.json));
  return {
    ok: false,
    error: refusal.success ? { kind: refusal.data } : { kind: "Unreachable" },
  };
}

function errorKind(json: unknown) {
  const parsed = errorSchema.safeParse(json);
  return parsed.success ? parsed.data.error : "";
}

/** The API's refusal of this Device: never enrolled, or revoked since. */
const DEVICE_REFUSALS = ["DeviceNotEnrolled", "DeviceRevoked"] as const;

/** Why a request only an enrolled Device makes failed. */
export type DeviceRequestError =
  { kind: (typeof DEVICE_REFUSALS)[number] } | Unreachable;

export type EnrollError = { kind: "CodeNotRedeemable" } | Unreachable;

/** Redeems a bootstrap or enrollment code online and keeps the enrollment on this Device. */
export async function enrollThisDevice(
  code: string,
): Promise<
  { ok: true; enrollment: Enrollment } | { ok: false; error: EnrollError }
> {
  const response = await call("POST", "/devices", { code });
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
  const answer = await ask(
    { method: "POST", path: "/enrollment-codes", body: { receiptPrefix } },
    issuedCodeSchema,
    ISSUE_CODE_ERRORS,
  );
  return answer.ok ? { ok: true, ...answer.value } : answer;
}

export type SyncToken = z.infer<typeof syncTokenSchema>;

/** A Turso token for this Device, lasting 60 minutes or less. A revoked Device is refused. */
export async function requestSyncToken(): Promise<
  { ok: true; token: SyncToken } | { ok: false; error: DeviceRequestError }
> {
  const answer = await ask(
    { method: "POST", path: "/sync/token" },
    syncTokenSchema,
    DEVICE_REFUSALS,
  );
  return answer.ok ? { ok: true, token: answer.value } : answer;
}

export type StoreDevice = z.infer<typeof devicesSchema>["devices"][number];

/** An AI agent's link to the Store, acting as the Administrator who approved it. */
export type AgentConnection = z.infer<
  typeof devicesSchema
>["agentConnections"][number];

/** The Store's Devices, and apart from them its Agent Connections. */
export type StoreDevices = z.infer<typeof devicesSchema>;

/**
 * Every Device enrolled in the Store and every Agent Connection approved,
 * revoked and ended ones included. Needs a connection.
 */
export async function listDevices(): Promise<
  ({ ok: true } & StoreDevices) | { ok: false; error: DeviceRequestError }
> {
  const answer = await ask(
    { method: "GET", path: "/devices" },
    devicesSchema,
    DEVICE_REFUSALS,
  );
  if (!answer.ok) return answer;
  localStorage.setItem(
    DEVICE_PREFIXES_KEY,
    JSON.stringify(prefixesOf(answer.value.devices)),
  );
  localStorage.setItem(
    AGENT_NAMES_KEY,
    JSON.stringify(agentNamesOf(answer.value.agentConnections)),
  );
  return { ok: true, ...answer.value } as const;
}

/** Names or prefixes by id, as this Device keeps them. */
const namesSchema = z.record(z.string(), z.string());

/** A record of names by id kept on this Device, or none when it is unreadable. */
function cachedNames(key: string): Record<string, string> {
  try {
    const stored = namesSchema.safeParse(
      JSON.parse(localStorage.getItem(key) ?? "null"),
    );
    return stored.success ? stored.data : {};
  } catch {
    return {};
  }
}

/**
 * Each Device's receipt prefix, by Device id: from `listed`, else from the
 * Store's list as last fetched online, so Devices are named offline too.
 * This Device always knows its own.
 */
export function devicePrefixes(
  listed: StoreDevice[] | null,
): Record<string, string> {
  const own = enrollment();
  return {
    ...cachedNames(DEVICE_PREFIXES_KEY),
    ...(own ? { [own.deviceId]: own.receiptPrefix } : {}),
    ...prefixesOf(listed ?? []),
  };
}

function prefixesOf(devices: StoreDevice[]): Record<string, string> {
  return Object.fromEntries(
    devices.map((device) => [device.deviceId, device.receiptPrefix]),
  );
}

/**
 * Each Device's name as Activity History shows it, by Device id: a phone by
 * its receipt prefix, an Agent Connection by its client's name. From `listed`,
 * else from the Store's list as last fetched online, so they are named
 * offline too.
 */
export function deviceNames(
  listed: StoreDevices | null,
): Record<string, string> {
  const agents = {
    ...cachedNames(AGENT_NAMES_KEY),
    ...agentNamesOf(listed?.agentConnections ?? []),
  };
  const phones = devicePrefixes(listed?.devices ?? null);
  return {
    ...Object.fromEntries(
      Object.entries(agents).map(([id, name]) => [id, `Agente ${name}`]),
    ),
    ...Object.fromEntries(
      Object.entries(phones).map(([id, prefix]) => [id, `Teléfono ${prefix}`]),
    ),
  };
}

function agentNamesOf(connections: AgentConnection[]): Record<string, string> {
  return Object.fromEntries(
    connections.map((connection) => [
      connection.agentConnectionId,
      connection.clientName,
    ]),
  );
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
 * at its next sync. An Agent Connection's id revokes it at once: its next
 * call is refused. Needs a connection.
 */
export async function revokeDevice(
  deviceId: string,
): Promise<
  { ok: true; revokedAt: Date } | { ok: false; error: RevokeDeviceError }
> {
  const answer = await ask(
    {
      method: "POST",
      path: `/devices/${encodeURIComponent(deviceId)}/revoke`,
    },
    revokedSchema,
    REVOKE_ERRORS,
  );
  return answer.ok ? { ok: true, revokedAt: answer.value.revokedAt } : answer;
}

const APPROVE_AGENT_ERRORS = [
  "CodeNotApprovable",
  "AdministratorOnly",
  ...DEVICE_REFUSALS,
] as const;

export type ApproveAgentError =
  { kind: (typeof APPROVE_AGENT_ERRORS)[number] } | Unreachable;

export type ApprovedAgentConnection = z.infer<typeof agentConnectionSchema>;

export type WaitingAgentLogin = z.infer<typeof agentApprovalSchema>;

/**
 * The agent login a code belongs to, while it waits: the agent's name and
 * the host it returns to, shown before she confirms. Needs a connection.
 */
export async function findAgentLogin(
  code: string,
): Promise<
  | { ok: true; login: WaitingAgentLogin }
  | { ok: false; error: ApproveAgentError }
> {
  const answer = await ask(
    {
      method: "GET",
      path: `/agent-approvals/${encodeURIComponent(code.trim())}`,
    },
    agentApprovalSchema,
    APPROVE_AGENT_ERRORS,
  );
  return answer.ok ? { ok: true, login: answer.value } : answer;
}

/**
 * Approves the code an agent's authorization page shows, as the Administrator
 * `userId`: the API checks her role in the Store's events and creates an
 * Agent Connection that acts as her for 12 hours. Needs a connection.
 */
export async function approveAgentConnection(
  code: string,
  userId: string,
): Promise<
  | { ok: true; connection: ApprovedAgentConnection }
  | { ok: false; error: ApproveAgentError }
> {
  const answer = await ask(
    { method: "POST", path: "/agent-connections", body: { code, userId } },
    agentConnectionSchema,
    APPROVE_AGENT_ERRORS,
  );
  return answer.ok ? { ok: true, connection: answer.value } : answer;
}
