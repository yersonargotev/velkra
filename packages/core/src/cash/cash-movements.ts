/**
 * The Administrator's Cash Movements: Worker Payments, Owner Withdrawals,
 * Owner Contributions, Internal Transfers, and Other Income. Each moves money
 * through exactly one payment method, or, for an Internal Transfer, from one
 * to another. Sellers record only Expenses. Before its Daily Close, the User
 * who recorded a Cash Movement may void it with a reason.
 */
import type { Actor, BusinessEvent, Ports } from "../events";
import { isPesos, type Pesos } from "../money";
import { isPhoto, storePhoto } from "../photos";
import {
  accountsById,
  isPaymentMethod,
  isRecord,
  type Named,
  namedMethod,
  type PaymentMethod,
  sameMethod,
  storedMethod,
  usable,
} from "./payment-methods";

const CASH_MOVEMENT_RECORDED = "CashMovementRecorded";
const CASH_MOVEMENT_VOIDED = "CashMovementVoided";

export const CASH_MOVEMENT_KINDS = [
  "workerPayment",
  "ownerWithdrawal",
  "ownerContribution",
  "internalTransfer",
  "otherIncome",
] as const;

export type CashMovementKind = (typeof CASH_MOVEMENT_KINDS)[number];

export type CashMovementInput = {
  /** Whole Colombian pesos. */
  amount: number;
  /** Required for Other Income only. */
  description: string;
  /** A compressed photo as a data URL, or null. */
  evidencePhoto: string | null;
} & (
  | { kind: "workerPayment"; worker: string; paidWith: PaymentMethod }
  | { kind: "ownerWithdrawal"; paidWith: PaymentMethod }
  | { kind: "ownerContribution"; receivedIn: PaymentMethod }
  | { kind: "otherIncome"; receivedIn: PaymentMethod }
  | { kind: "internalTransfer"; from: PaymentMethod; to: PaymentMethod }
);

export type CashMovement = {
  id: string;
  kind: CashMovementKind;
  amount: Pesos;
  /** Where the money leaves the Register; null for money entering it. */
  from: "cash" | Named | null;
  /** Where the money enters the Register; null for money leaving it. */
  to: "cash" | Named | null;
  /** Who a Worker Payment paid; null for every other kind. */
  worker: string | null;
  description: string;
  /** Read it with `readPhoto` from photos. */
  evidencePhotoId: string | null;
  recordedAt: Date;
  recordedBy: string;
  deviceId: string;
  voided: CashMovementVoid | null;
};

/** A reasoned void of a Cash Movement; `id` is the void's own Business Event. */
export type CashMovementVoid = {
  id: string;
  reason: string;
  at: Date;
  by: string;
};

export type RecordCashMovementError =
  | { kind: "AdministratorOnly" }
  | { kind: "AmountNotPositivePesos" }
  /** No Device knows the Transfer Account, or it was deactivated. */
  | { kind: "TransferAccountUnavailable" }
  | { kind: "SameSourceAndDestination" }
  | { kind: "WorkerMissing" }
  | { kind: "DescriptionMissing" }
  | { kind: "PhotoInvalid" };

export type RecordCashMovementResult =
  | { ok: true; cashMovement: CashMovement }
  | { ok: false; error: RecordCashMovementError };

export type VoidCashMovementError =
  | { kind: "CashMovementNotFound" }
  /** Only the User who recorded a Cash Movement voids it. */
  | { kind: "RecorderOnly" }
  | { kind: "AlreadyVoided" }
  | { kind: "ReasonMissing" };

type CashMovementRecorded = {
  kind: CashMovementKind;
  amount: Pesos;
  from: PaymentMethod | null;
  to: PaymentMethod | null;
  worker: string | null;
  description: string;
  evidencePhotoId: string | null;
};

/** Where the input's money leaves and enters the Register. */
function route(input: CashMovementInput) {
  if (input.kind === "internalTransfer")
    return { from: input.from, to: input.to };
  if (input.kind === "ownerContribution" || input.kind === "otherIncome")
    return { from: null, to: input.receivedIn };
  return { from: input.paidWith, to: null };
}

/** Records an Administrator's Cash Movement, or rejects it without recording anything. */
export async function recordCashMovement(
  ports: Ports,
  actor: Actor,
  input: CashMovementInput,
): Promise<RecordCashMovementResult> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  if (!isPesos(input.amount) || input.amount <= 0)
    return { ok: false, error: { kind: "AmountNotPositivePesos" } };
  const { from, to } = route(input);
  const accounts = await accountsById(ports);
  if ((from && !usable(from, accounts)) || (to && !usable(to, accounts)))
    return { ok: false, error: { kind: "TransferAccountUnavailable" } };
  if (from && to && sameMethod(from, to))
    return { ok: false, error: { kind: "SameSourceAndDestination" } };
  const worker = input.kind === "workerPayment" ? input.worker.trim() : null;
  if (worker === "") return { ok: false, error: { kind: "WorkerMissing" } };
  const description = input.description.trim();
  if (input.kind === "otherIncome" && !description)
    return { ok: false, error: { kind: "DescriptionMissing" } };
  if (input.evidencePhoto !== null && !isPhoto(input.evidencePhoto))
    return { ok: false, error: { kind: "PhotoInvalid" } };

  const evidencePhotoId =
    input.evidencePhoto === null
      ? null
      : await storePhoto(ports, actor, input.evidencePhoto);
  const payload: CashMovementRecorded = {
    kind: input.kind,
    amount: input.amount,
    from: from && storedMethod(from),
    to: to && storedMethod(to),
    worker,
    description,
    evidencePhotoId,
  };
  const event = await ports.events.append({
    id: ports.ids.next(),
    type: CASH_MOVEMENT_RECORDED,
    domain: "cash",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: ports.clock.now(),
    authorization: null,
  });
  return {
    ok: true,
    cashMovement: toCashMovement(event, accounts, new Map()),
  };
}

/**
 * The User who recorded a Cash Movement voids it with a reason, recorded
 * beside it. The void moves money in the Daily Close that covers it: a void
 * synced after the Cash Movement's close gives its money back in the next one.
 * Screens offer it only before the close; after it, the Administrator
 * reverses it instead.
 */
export async function voidCashMovement(
  ports: Ports,
  actor: Actor,
  input: { cashMovementId: string; reason: string },
): Promise<{ ok: true } | { ok: false; error: VoidCashMovementError }> {
  const movement = (await listCashMovements(ports)).find(
    ({ id }) => id === input.cashMovementId,
  );
  if (!movement) return { ok: false, error: { kind: "CashMovementNotFound" } };
  if (movement.recordedBy !== actor.userId)
    return { ok: false, error: { kind: "RecorderOnly" } };
  if (movement.voided) return { ok: false, error: { kind: "AlreadyVoided" } };
  const reason = input.reason.trim();
  if (!reason) return { ok: false, error: { kind: "ReasonMissing" } };

  await ports.events.append({
    id: ports.ids.next(),
    type: CASH_MOVEMENT_VOIDED,
    domain: "cash",
    payload: { reason },
    corrects: movement.id,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: ports.clock.now(),
    authorization: null,
  });
  return { ok: true };
}

/** Every Cash Movement but Expenses, oldest first, voided ones included. */
export async function listCashMovements(
  ports: Pick<Ports, "events">,
): Promise<CashMovement[]> {
  const [recorded, voids, accounts] = await Promise.all([
    ports.events.ofType(CASH_MOVEMENT_RECORDED),
    ports.events.ofType(CASH_MOVEMENT_VOIDED),
    accountsById(ports),
  ]);
  // Two offline Devices may void the same one; the first void stands.
  const voided = new Map<string, CashMovementVoid>();
  for (const event of voids) {
    const reason = isRecord(event.payload) ? event.payload.reason : undefined;
    if (!event.corrects || typeof reason !== "string")
      throw new Error(`Business Event ${event.id} is not a valid void.`);
    if (!voided.has(event.corrects))
      voided.set(event.corrects, {
        id: event.id,
        reason,
        at: event.deviceTime,
        by: event.userId,
      });
  }
  return recorded.map((event) => toCashMovement(event, accounts, voided));
}

function isKind(value: unknown): value is CashMovementKind {
  return CASH_MOVEMENT_KINDS.some((kind) => kind === value);
}

function isOptionalMethod(value: unknown): value is PaymentMethod | null {
  return value === null || isPaymentMethod(value);
}

function isOptionalString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

/** The Cash Movement a Business Event records, or null when it is not one. */
function cashMovementRecorded(payload: unknown): CashMovementRecorded | null {
  if (!isRecord(payload)) return null;
  const { kind, amount, from, to, worker, description, evidencePhotoId } =
    payload;
  if (
    !isKind(kind) ||
    !isPesos(amount) ||
    !isOptionalMethod(from) ||
    !isOptionalMethod(to) ||
    !isOptionalString(worker) ||
    typeof description !== "string" ||
    !isOptionalString(evidencePhotoId)
  )
    return null;
  return { kind, amount, from, to, worker, description, evidencePhotoId };
}

function toCashMovement(
  event: BusinessEvent,
  accounts: Awaited<ReturnType<typeof accountsById>>,
  voided: Map<string, CashMovementVoid>,
): CashMovement {
  // Payloads arrive through sync from other Devices, so they are checked.
  const payload = cashMovementRecorded(event.payload);
  if (!payload)
    throw new Error(`Business Event ${event.id} is not a valid Cash Movement.`);
  const method = (value: PaymentMethod | null) =>
    value && namedMethod(value, accounts, event.id);
  return {
    id: event.id,
    kind: payload.kind,
    amount: payload.amount,
    from: method(payload.from),
    to: method(payload.to),
    worker: payload.worker,
    description: payload.description,
    evidencePhotoId: payload.evidencePhotoId,
    recordedAt: event.deviceTime,
    recordedBy: event.userId,
    deviceId: event.deviceId,
    voided: voided.get(event.id) ?? null,
  };
}
