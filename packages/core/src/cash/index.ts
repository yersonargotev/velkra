/**
 * Cash Movements. So far: Expenses paid in cash.
 */
import type { Actor, BusinessEvent, Ports } from "../events";
import { isPesos, type Pesos } from "../money";

const EXPENSE_RECORDED = "ExpenseRecorded";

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
};

export type RecordExpenseError =
  | { kind: "AmountNotPositivePesos" }
  | { kind: "CategoryMissing" }
  | { kind: "DescriptionMissing" };

export type RecordExpenseResult =
  { ok: true; expense: Expense } | { ok: false; error: RecordExpenseError };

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
  return { ok: true, expense: toExpense(event) };
}

/** Every Expense, oldest first. */
export async function listExpenses({ events }: Pick<Ports, "events">) {
  return (await events.ofType(EXPENSE_RECORDED)).map(toExpense);
}

/** The Expense a Business Event records, or null when it records something else. */
export function expenseFromEvent(event: BusinessEvent): Expense | null {
  return event.type === EXPENSE_RECORDED ? toExpense(event) : null;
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

function toExpense(event: BusinessEvent): Expense {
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
  };
}
