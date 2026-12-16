/**
 * Payables and what pays them down. Each Purchase creates one Payable. A
 * Supplier Payment, which the Administrator alone records, settles exactly
 * one Payable or, made before the products arrive, is a Supplier Advance
 * held for its Supplier. It never takes a Payable below zero: what it pays
 * beyond the balance is held as a Supplier Advance too. A Supplier Advance is
 * applied later to the Purchase that receives the products. A payment from
 * the Register is a Cash Movement the Daily Close counts; one paid outside it
 * records who paid and stays out of the close. A Supplier Return lowers its
 * Purchase's Payable by what the products sent back cost, never below zero:
 * money the Supplier hands back beyond it enters only when received, as Other
 * Income. A Purchase's void closes its Payable, and what was paid toward it
 * is held as the Supplier's advance, for the Purchase recorded again. The
 * Opening State brings Opening Payables, paid down like any other, and the
 * Supplier Advances Suppliers held when the Store started.
 */
import {
  accountsById,
  isPaymentMethod,
  type Named,
  namedMethod,
  type PaymentMethod,
  storedMethod,
  usable,
} from "../cash";
import type { Actor, BusinessEvent, Ports } from "../events";
import { isPesos, type Pesos } from "../money";
import {
  OPENING_PAYABLE_RECORDED,
  OPENING_SUPPLIER_ADVANCE_RECORDED,
  openingPayableRecorded,
  openingSupplierAdvanceRecorded,
} from "./opening";
import {
  listPurchases,
  type Purchase,
  returnValue,
  type SupplierReturn,
} from "./purchases";
import { append, invalid, isObject, pesos } from "./records";
import { knownSuppliers } from "./suppliers";

const SUPPLIER_PAYMENT_RECORDED = "SupplierPaymentRecorded";
const SUPPLIER_ADVANCE_APPLIED = "SupplierAdvanceApplied";

/** Where a Supplier Payment's money came from, as recorded. */
export type SupplierPaymentSourceInput =
  /** Cash or a Transfer Account of the Register: the Daily Close counts it. */
  | { kind: "register"; method: PaymentMethod }
  /** Outside the Register, by whoever paid, such as the owner from her own account. */
  | { kind: "outside"; paidBy: string };

/** Where a Supplier Payment's money came from, with its Transfer Account's current name. */
export type SupplierPaymentSource =
  | { kind: "register"; method: "cash" | Named }
  | { kind: "outside"; paidBy: string };

export type SupplierPaymentInput = {
  supplierId: string;
  /** The Payable it pays; null for a Supplier Advance before the products arrive. */
  payableId: string | null;
  /** Whole Colombian pesos. */
  amount: number;
  source: SupplierPaymentSourceInput;
};

export type SupplierPayment = {
  /** The id of the event that recorded it. */
  id: string;
  supplierId: string;
  payableId: string | null;
  amount: Pesos;
  /** What went to its Payable. */
  applied: Pesos;
  /** What its Supplier holds from it as a Supplier Advance. */
  advance: Pesos;
  source: SupplierPaymentSource;
  recordedAt: Date;
  recordedBy: string;
  deviceId: string;
};

/** One payment toward a Payable: a Supplier Payment, or a Supplier Advance applied. */
export type PayablePayment = {
  /** The Business Event that paid it. */
  id: string;
  at: Date;
  by: string;
  /** What went to the Payable. */
  amount: Pesos;
  source: SupplierPaymentSource | { kind: "advance" };
};

/** A Supplier Return's effect on its Purchase's Payable. */
export type PayableReturn = {
  /** The Supplier Return's id. */
  id: string;
  at: Date;
  by: string;
  /** What the products sent back cost. */
  value: Pesos;
  /** What it took off the Payable: its value, up to the balance then. */
  credited: Pesos;
};

/** The unpaid balance of one Purchase, or an Opening Payable, with at most one due date. */
export type Payable = {
  /** Its Purchase's id, or the id of the event that recorded the Opening Payable. */
  id: string;
  /** Null for an Opening Payable, which has no Purchase lines. */
  purchaseId: string | null;
  supplierId: string;
  recordedAt: Date;
  /** The Purchase's total, or the Opening Payable's balance when the Store started. */
  amount: Pesos;
  /** What has been paid toward it. */
  paid: Pesos;
  /** What Supplier Returns took off it. */
  returned: Pesos;
  /** What is still owed: zero once its Purchase is voided. */
  balance: Pesos;
  /** As a Bogota date "YYYY-MM-DD"; null for none. */
  dueDate: string | null;
  /** Oldest first. */
  payments: PayablePayment[];
  /** Oldest first. */
  returns: PayableReturn[];
  /**
   * Its Purchase's void: what was paid toward it is held as the Supplier's
   * advance, less what Supplier Returns left the Supplier owing back beyond
   * it, which enters only as Other Income; null while it stands.
   */
  voided: { heldAsAdvance: Pesos } | null;
};

/** What a Supplier holds from Supplier Advances not yet applied. */
export type SupplierAdvance = { supplierId: string; held: Pesos };

export type RecordSupplierPaymentError =
  | { kind: "AdministratorOnly" }
  | { kind: "SupplierNotFound" }
  /** No Payable of that Supplier has the id. */
  | { kind: "PayableNotFound" }
  /** Its balance is zero: a payment before new products arrive is an advance. */
  | { kind: "PayableSettled" }
  /** Its Purchase was voided: pay the one recorded again. */
  | { kind: "PurchaseVoided" }
  | { kind: "AmountNotPositivePesos" }
  /** No Device knows the Transfer Account, or it was deactivated. */
  | { kind: "TransferAccountUnavailable" }
  /** A payment outside the Register says who paid. */
  | { kind: "PaidByMissing" };

export type ApplySupplierAdvanceError =
  | { kind: "AdministratorOnly" }
  | { kind: "PayableNotFound" }
  | { kind: "PayableSettled" }
  | { kind: "PurchaseVoided" }
  | { kind: "AmountNotPositivePesos" }
  | { kind: "AmountAboveBalance"; balance: Pesos }
  | { kind: "AmountAboveAdvance"; held: Pesos };

type SupplierPaymentRecorded = {
  supplierId: string;
  payableId: string | null;
  amount: Pesos;
  source: SupplierPaymentSourceInput;
};

type SupplierAdvanceApplied = { payableId: string; amount: Pesos };

/**
 * The Administrator records a Supplier Payment toward one of the Supplier's
 * Payables, or as a Supplier Advance with no Payable. What it pays beyond
 * the Payable's balance is held as a Supplier Advance.
 */
export async function recordSupplierPayment(
  ports: Ports,
  actor: Actor,
  input: SupplierPaymentInput,
): Promise<
  | { ok: true; payment: SupplierPayment }
  | { ok: false; error: RecordSupplierPaymentError }
> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const [suppliers, current, accounts] = await Promise.all([
    knownSuppliers(ports),
    ledger(ports),
    accountsById(ports),
  ]);
  if (!suppliers.has(input.supplierId))
    return { ok: false, error: { kind: "SupplierNotFound" } };
  if (input.payableId !== null) {
    const payable = current.payables.get(input.payableId);
    if (payable?.supplierId !== input.supplierId)
      return { ok: false, error: { kind: "PayableNotFound" } };
    if (payable.voided) return { ok: false, error: { kind: "PurchaseVoided" } };
    if (payable.balance === 0)
      return { ok: false, error: { kind: "PayableSettled" } };
  }
  if (!isPesos(input.amount) || input.amount <= 0)
    return { ok: false, error: { kind: "AmountNotPositivePesos" } };
  const { source } = input;
  let stored: SupplierPaymentSourceInput;
  if (source.kind === "register") {
    if (!usable(source.method, accounts))
      return { ok: false, error: { kind: "TransferAccountUnavailable" } };
    stored = { kind: "register", method: storedMethod(source.method) };
  } else {
    const paidBy = source.paidBy.trim();
    if (!paidBy) return { ok: false, error: { kind: "PaidByMissing" } };
    stored = { kind: "outside", paidBy };
  }

  const payload: SupplierPaymentRecorded = {
    supplierId: input.supplierId,
    payableId: input.payableId,
    amount: input.amount,
    source: stored,
  };
  const event = await append(ports, actor, SUPPLIER_PAYMENT_RECORDED, payload);
  const payment = (await ledger(ports)).payments.find(
    ({ id }) => id === event.id,
  );
  if (!payment) throw new Error("The Supplier Payment was not stored.");
  return { ok: true, payment };
}

/**
 * The Administrator applies part or all of a Supplier's held Supplier
 * Advance to one of its Payables, such as the Purchase that received the
 * products paid for in advance.
 */
export async function applySupplierAdvance(
  ports: Ports,
  actor: Actor,
  input: { payableId: string; amount: number },
): Promise<{ ok: true } | { ok: false; error: ApplySupplierAdvanceError }> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const current = await ledger(ports);
  const payable = current.payables.get(input.payableId);
  if (!payable) return { ok: false, error: { kind: "PayableNotFound" } };
  if (payable.voided) return { ok: false, error: { kind: "PurchaseVoided" } };
  if (payable.balance === 0)
    return { ok: false, error: { kind: "PayableSettled" } };
  if (!isPesos(input.amount) || input.amount <= 0)
    return { ok: false, error: { kind: "AmountNotPositivePesos" } };
  if (input.amount > payable.balance)
    return {
      ok: false,
      error: { kind: "AmountAboveBalance", balance: payable.balance },
    };
  const held = current.advances.get(payable.supplierId) ?? pesos(0);
  if (input.amount > held)
    return { ok: false, error: { kind: "AmountAboveAdvance", held } };

  const payload: SupplierAdvanceApplied = {
    payableId: payable.id,
    amount: input.amount,
  };
  await append(ports, actor, SUPPLIER_ADVANCE_APPLIED, payload);
  return { ok: true };
}

/**
 * Each Purchase's Payable, newest first, then each Opening Payable, with what
 * has paid it down, voided ones included.
 */
export async function listPayables(
  ports: Pick<Ports, "events">,
): Promise<Payable[]> {
  return [...(await ledger(ports)).payables.values()];
}

/** Every Supplier Payment, oldest first in Device time. */
export async function listSupplierPayments(
  ports: Pick<Ports, "events">,
): Promise<SupplierPayment[]> {
  return (await ledger(ports)).payments;
}

/** Each Supplier holding a Supplier Advance not yet applied. */
export async function listSupplierAdvances(
  ports: Pick<Ports, "events">,
): Promise<SupplierAdvance[]> {
  return [...(await ledger(ports)).advances]
    .filter(([, held]) => held > 0)
    .map(([supplierId, held]) => ({ supplierId, held }));
}

/**
 * Every Payable, Supplier Payment, and held Supplier Advance, from the
 * payments, applications, Supplier Returns, and voids in Device time. Two
 * offline Devices may pay the same balance: the later payment's excess is
 * held as an advance, so no Payable goes below zero, and an application
 * never takes more than is held.
 */
export async function ledger(ports: Pick<Ports, "events">) {
  const [
    purchases,
    paymentEvents,
    applicationEvents,
    openingPayables,
    openingAdvances,
    accounts,
  ] = await Promise.all([
    listPurchases(ports),
    ports.events.ofType(SUPPLIER_PAYMENT_RECORDED),
    ports.events.ofType(SUPPLIER_ADVANCE_APPLIED),
    ports.events.ofType(OPENING_PAYABLE_RECORDED),
    ports.events.ofType(OPENING_SUPPLIER_ADVANCE_RECORDED),
    accountsById(ports),
  ]);
  // A Purchase pending costs has no Payable until its costs are completed.
  const payables = new Map<string, Payable>(
    purchases.flatMap(({ id, supplierId, recordedAt, total, dueDate }) =>
      total === null
        ? []
        : [
            [
              id,
              {
                id,
                purchaseId: id,
                supplierId,
                recordedAt,
                amount: total,
                paid: pesos(0),
                returned: pesos(0),
                balance: total,
                dueDate,
                payments: [],
                returns: [],
                voided: null,
              },
            ],
          ],
    ),
  );
  for (const event of openingPayables) {
    const { supplierId, balance, dueDate } = openingPayableRecorded(event);
    payables.set(event.id, {
      id: event.id,
      purchaseId: null,
      supplierId,
      recordedAt: event.deviceTime,
      amount: balance,
      paid: pesos(0),
      returned: pesos(0),
      balance,
      dueDate,
      payments: [],
      returns: [],
      voided: null,
    });
  }
  const advances = new Map<string, Pesos>();
  const hold = (supplierId: string, amount: number) =>
    advances.set(supplierId, pesos((advances.get(supplierId) ?? 0) + amount));
  const pay = (
    payable: Payable,
    event: BusinessEvent,
    amount: Pesos,
    source: PayablePayment["source"],
  ) => {
    payable.paid = pesos(payable.paid + amount);
    payable.balance = pesos(payable.balance - amount);
    payable.payments.push({
      id: event.id,
      at: event.deviceTime,
      by: event.userId,
      amount,
      source,
    });
  };

  // A Supplier Return lowers its Payable, never below zero; a void closes it
  // and holds what was paid as the Supplier's advance.
  const returnProducts = (
    purchase: Purchase,
    supplierReturn: SupplierReturn,
  ) => {
    const payable = payables.get(purchase.id);
    if (!payable || payable.voided) return;
    const value = returnValue(purchase, supplierReturn.lines);
    const credited = pesos(Math.min(value, payable.balance));
    payable.returned = pesos(payable.returned + credited);
    payable.balance = pesos(payable.balance - credited);
    payable.returns.push({
      id: supplierReturn.id,
      at: supplierReturn.at,
      by: supplierReturn.by,
      value,
      credited,
    });
  };
  const voidPayable = (purchase: Purchase) => {
    const payable = payables.get(purchase.id);
    if (!payable || payable.voided) return;
    const owedBack = payable.returns.reduce(
      (sum, { value, credited }) => sum + value - credited,
      0,
    );
    const heldAsAdvance = pesos(Math.max(0, payable.paid - owedBack));
    payable.voided = { heldAsAdvance };
    payable.balance = pesos(0);
    if (heldAsAdvance > 0) hold(payable.supplierId, heldAsAdvance);
  };

  const payments: SupplierPayment[] = [];
  const timeline: ({ at: Date; id: string } & (
    { event: BusinessEvent } | { correct: () => void }
  ))[] = [...paymentEvents, ...applicationEvents].map((event) => ({
    at: event.deviceTime,
    id: event.id,
    event,
  }));
  for (const purchase of purchases) {
    for (const supplierReturn of purchase.returns)
      timeline.push({
        at: supplierReturn.at,
        id: supplierReturn.id,
        correct: () => returnProducts(purchase, supplierReturn),
      });
    if (purchase.voided)
      timeline.push({
        at: purchase.voided.at,
        id: purchase.voided.id,
        correct: () => voidPayable(purchase),
      });
  }
  // A Supplier Advance held when the Store started is there from its Opening State on.
  for (const event of openingAdvances) {
    const { supplierId, amount } = openingSupplierAdvanceRecorded(event);
    timeline.push({
      at: event.deviceTime,
      id: event.id,
      correct: () => hold(supplierId, amount),
    });
  }
  timeline.sort(
    (a, b) => a.at.getTime() - b.at.getTime() || a.id.localeCompare(b.id),
  );
  for (const timed of timeline) {
    if ("correct" in timed) {
      timed.correct();
      continue;
    }
    const { event } = timed;
    if (event.type === SUPPLIER_ADVANCE_APPLIED) {
      const { payableId, amount } = supplierAdvanceApplied(event);
      const payable = payables.get(payableId);
      if (!payable) continue;
      const applied = pesos(
        Math.min(
          amount,
          payable.balance,
          advances.get(payable.supplierId) ?? 0,
        ),
      );
      if (applied === 0) continue;
      hold(payable.supplierId, 0 - applied);
      pay(payable, event, applied, { kind: "advance" });
      continue;
    }
    const recorded = supplierPaymentRecorded(event);
    const source: SupplierPaymentSource =
      recorded.source.kind === "register"
        ? {
            kind: "register",
            method: namedMethod(recorded.source.method, accounts, event.id),
          }
        : recorded.source;
    const payable =
      recorded.payableId === null
        ? undefined
        : payables.get(recorded.payableId);
    const applied = pesos(
      payable ? Math.min(recorded.amount, payable.balance) : 0,
    );
    if (payable && applied > 0) pay(payable, event, applied, source);
    const advance = pesos(recorded.amount - applied);
    if (advance > 0) hold(recorded.supplierId, advance);
    payments.push({
      id: event.id,
      supplierId: recorded.supplierId,
      payableId: recorded.payableId,
      amount: recorded.amount,
      applied,
      advance,
      source,
      recordedAt: event.deviceTime,
      recordedBy: event.userId,
      deviceId: event.deviceId,
    });
  }
  return { payables, payments, advances };
}

function isSupplierPaymentSourceInput(
  value: unknown,
): value is SupplierPaymentSourceInput {
  if (!isObject(value)) return false;
  if (value.kind === "register") return isPaymentMethod(value.method);
  return value.kind === "outside" && typeof value.paidBy === "string";
}

function supplierPaymentRecorded(
  event: BusinessEvent,
): SupplierPaymentRecorded {
  const { payload } = event;
  // Payloads arrive through sync from other Devices, so they are checked.
  if (
    isObject(payload) &&
    typeof payload.supplierId === "string" &&
    (payload.payableId === null || typeof payload.payableId === "string") &&
    isPesos(payload.amount) &&
    payload.amount > 0 &&
    isSupplierPaymentSourceInput(payload.source)
  )
    return {
      supplierId: payload.supplierId,
      payableId: payload.payableId,
      amount: payload.amount,
      source: payload.source,
    };
  return invalid(event);
}

function supplierAdvanceApplied(event: BusinessEvent): SupplierAdvanceApplied {
  const { payload } = event;
  if (
    isObject(payload) &&
    typeof payload.payableId === "string" &&
    isPesos(payload.amount) &&
    payload.amount > 0
  )
    return { payableId: payload.payableId, amount: payload.amount };
  return invalid(event);
}
