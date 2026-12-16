/**
 * Split payments, as Sales and Installments take them: cash and any number of
 * active Transfer Accounts, each method once, each with a positive amount, and
 * a transfer optionally with a photo of its evidence.
 */
import {
  type accountsById,
  isPaymentMethod,
  isRecord,
  type Named,
  namedMethod,
  type PaymentMethod,
  sameMethod,
  storedMethod,
  usable,
} from "../cash";
import type { Actor, Ports } from "../events";
import { isPesos, type Pesos } from "../money";
import { isPhoto, storePhoto } from "../photos";

export type SalePaymentInput = {
  method: PaymentMethod;
  /** Whole Colombian pesos. */
  amount: number;
  /** A compressed photo of the transfer, as a data URL; transfers only. */
  evidencePhoto: string | null;
};

/** One payment, naming its Transfer Account as it is named now. */
export type SalePayment = {
  method: "cash" | Named;
  amount: Pesos;
  /** The transfer's evidence, read with `readPhoto` from photos. */
  evidencePhotoId: string | null;
};

/** A payment as a Business Event's payload records it. */
export type StoredPayment = {
  method: PaymentMethod;
  amount: Pesos;
  evidencePhotoId: string | null;
};

export type PaymentError =
  | { kind: "NoPayments" }
  | { kind: "PaymentNotPositivePesos" }
  /** Each payment method pays once: cash once, each Transfer Account once. */
  | { kind: "PaymentMethodRepeated" }
  /** No Device knows the Transfer Account, or it was deactivated. */
  | { kind: "TransferAccountUnavailable" }
  /** Evidence goes with transfers only. */
  | { kind: "EvidenceOnCash" }
  | { kind: "PhotoInvalid" };

/** Payments checked, not yet stored: their photos are stored only once the record is. */
export type CheckedPayments = {
  payments: (SalePaymentInput & { amount: Pesos })[];
  /** What they add up to. */
  paid: Pesos;
};

type Accounts = Awaited<ReturnType<typeof accountsById>>;

/** Checks split payments without recording anything. */
export function checkPayments(
  payments: readonly SalePaymentInput[],
  accounts: Accounts,
): { ok: true; checked: CheckedPayments } | { ok: false; error: PaymentError } {
  if (payments.length === 0)
    return { ok: false, error: { kind: "NoPayments" } };
  const checked: CheckedPayments["payments"] = [];
  for (const payment of payments) {
    const { amount, method, evidencePhoto } = payment;
    if (!isPesos(amount) || amount <= 0)
      return { ok: false, error: { kind: "PaymentNotPositivePesos" } };
    if (checked.some((earlier) => sameMethod(earlier.method, method)))
      return { ok: false, error: { kind: "PaymentMethodRepeated" } };
    if (!usable(method, accounts))
      return { ok: false, error: { kind: "TransferAccountUnavailable" } };
    if (method === "cash" && evidencePhoto !== null)
      return { ok: false, error: { kind: "EvidenceOnCash" } };
    if (evidencePhoto !== null && !isPhoto(evidencePhoto))
      return { ok: false, error: { kind: "PhotoInvalid" } };
    checked.push({ ...payment, amount });
  }
  const paid = checked.reduce((sum, p) => sum + p.amount, 0);
  if (!isPesos(paid)) throw new Error(`${paid} is not whole pesos.`);
  return { ok: true, checked: { payments: checked, paid } };
}

/** Stores each checked payment's evidence photo, and returns the payments as a payload records them. */
export async function storePayments(
  ports: Ports,
  actor: Actor,
  { payments }: CheckedPayments,
): Promise<StoredPayment[]> {
  const stored: StoredPayment[] = [];
  for (const { method, amount, evidencePhoto } of payments)
    stored.push({
      method: storedMethod(method),
      amount,
      evidencePhotoId:
        evidencePhoto === null
          ? null
          : // oxlint-disable-next-line eslint/no-await-in-loop -- photos are stored in order
            await storePhoto(ports, actor, evidencePhoto),
    });
  return stored;
}

// Payloads arrive through sync from other Devices, so they are checked.
export function isStoredPayment(value: unknown): value is StoredPayment {
  return (
    isRecord(value) &&
    isPaymentMethod(value.method) &&
    isPesos(value.amount) &&
    (value.evidencePhotoId === null ||
      typeof value.evidencePhotoId === "string")
  );
}

/** A stored payment with its Transfer Account's current name. */
export function namedPayment(
  { method, amount, evidencePhotoId }: StoredPayment,
  accounts: Accounts,
  recordId: string,
): SalePayment {
  return {
    method: namedMethod(method, accounts, recordId),
    amount,
    evidencePhotoId,
  };
}
