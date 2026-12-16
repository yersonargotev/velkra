/**
 * Cash Movements. So far: Expenses paid in cash, and their voids.
 */
import type { Actor, BusinessEvent, Ports } from "../events";
import { isPesos, type Pesos } from "../money";

const EXPENSE_RECORDED = "ExpenseRecorded";
const EXPENSE_VOIDED = "ExpenseVoided";

export type PaymentMethod = "cash";

export type ExpenseInput = {
  category: string;
  /** Whole Colombian pesos. */
  amount: number;
  description: string;
  paidWith: PaymentMethod;
};

export type Expense = {
  id: string;
  category: string;
  amount: Pesos;
  description: string;
  paidWith: PaymentMethod;
  recordedAt: Date;
  recordedBy: string;
  deviceId: string;
  /** The void that cancels this Expense, or null while it stands. */
  voided: ExpenseVoid | null;
};

/** A reasoned void of an Expense, recorded beside it: the Expense is never deleted. */
export type ExpenseVoid = {
  /** The void's own Business Event. */
  id: string;
  reason: string;
  voidedAt: Date;
  voidedBy: string;
  deviceId: string;
};

export type RecordExpenseError =
  | { kind: "AmountNotPositivePesos" }
  | { kind: "CategoryMissing" }
  | { kind: "DescriptionMissing" };

export type RecordExpenseResult =
  { ok: true; expense: Expense } | { ok: false; error: RecordExpenseError };

export type VoidExpenseError =
  | { kind: "ExpenseNotFound" }
  | { kind: "ExpenseAlreadyVoided" }
  | { kind: "NotYourExpense" }
  | { kind: "ReasonMissing" };

export type VoidExpenseResult =
  { ok: true; expense: Expense } | { ok: false; error: VoidExpenseError };

type ExpenseVoided = { reason: string };

type ExpenseRecorded = {
  category: string;
  amount: Pesos;
  description: string;
  paidWith: PaymentMethod;
};

/** Records an Expense, or rejects it without recording anything. */
export async function recordExpense(
  { events, clock, ids }: Ports,
  actor: Actor,
  input: ExpenseInput,
): Promise<RecordExpenseResult> {
  const category = input.category.trim();
  const description = input.description.trim();
  const { amount } = input;
  if (!isPesos(amount) || amount <= 0)
    return { ok: false, error: { kind: "AmountNotPositivePesos" } };
  if (!category) return { ok: false, error: { kind: "CategoryMissing" } };
  if (!description) return { ok: false, error: { kind: "DescriptionMissing" } };

  const payload: ExpenseRecorded = {
    category,
    amount,
    description,
    paidWith: input.paidWith,
  };
  const event = await events.append({
    id: ids.next(),
    type: EXPENSE_RECORDED,
    domain: "cash",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: clock.now(),
    authorization: null,
  });
  return { ok: true, expense: toExpense(event, null) };
}

/**
 * Voids an Expense with a reason: a Seller only her own, an Administrator
 * any. The Expense stays, marked as voided.
 */
export async function voidExpense(
  ports: Ports,
  actor: Actor,
  input: { expenseId: string; reason: string },
): Promise<VoidExpenseResult> {
  const reason = input.reason.trim();
  const expense = (await listExpenses(ports)).find(
    (listed) => listed.id === input.expenseId,
  );
  if (!expense) return { ok: false, error: { kind: "ExpenseNotFound" } };
  if (actor.role !== "administrator" && expense.recordedBy !== actor.userId)
    return { ok: false, error: { kind: "NotYourExpense" } };
  if (expense.voided)
    return { ok: false, error: { kind: "ExpenseAlreadyVoided" } };
  // Daily Closes are not recorded yet; once they are, an Expense a confirmed
  // Daily Close covers can no longer be voided.
  if (!reason) return { ok: false, error: { kind: "ReasonMissing" } };

  const payload: ExpenseVoided = { reason };
  const event = await ports.events.append({
    id: ports.ids.next(),
    type: EXPENSE_VOIDED,
    domain: "cash",
    payload,
    corrects: expense.id,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: ports.clock.now(),
    authorization: null,
  });
  return { ok: true, expense: { ...expense, voided: toVoid(event) } };
}

/** Every Expense, oldest first, voided ones included. */
export async function listExpenses({ events }: Pick<Ports, "events">) {
  const voids = new Map<string, ExpenseVoid>();
  // Two offline Devices may void the same Expense; the earlier void stands.
  for (const event of await events.ofType(EXPENSE_VOIDED))
    if (event.corrects && !voids.has(event.corrects))
      voids.set(event.corrects, toVoid(event));
  return (await events.ofType(EXPENSE_RECORDED)).map((event) =>
    toExpense(event, voids.get(event.id) ?? null),
  );
}

function isExpenseRecorded(payload: unknown): payload is ExpenseRecorded {
  return (
    typeof payload === "object" &&
    payload !== null &&
    "category" in payload &&
    typeof payload.category === "string" &&
    "amount" in payload &&
    isPesos(payload.amount) &&
    "description" in payload &&
    typeof payload.description === "string" &&
    "paidWith" in payload &&
    payload.paidWith === "cash"
  );
}

function toVoid(event: BusinessEvent): ExpenseVoid {
  const { payload } = event;
  if (
    typeof payload !== "object" ||
    payload === null ||
    !("reason" in payload) ||
    typeof payload.reason !== "string"
  )
    throw new Error(`Business Event ${event.id} is not a valid Expense void.`);
  return {
    id: event.id,
    reason: payload.reason,
    voidedAt: event.deviceTime,
    voidedBy: event.userId,
    deviceId: event.deviceId,
  };
}

function toExpense(event: BusinessEvent, voided: ExpenseVoid | null): Expense {
  const { payload } = event;
  // Payloads arrive through sync from other Devices, so they are checked.
  if (!isExpenseRecorded(payload))
    throw new Error(`Business Event ${event.id} is not a valid Expense.`);
  return {
    id: event.id,
    ...payload,
    recordedAt: event.deviceTime,
    recordedBy: event.userId,
    deviceId: event.deviceId,
    voided,
  };
}
