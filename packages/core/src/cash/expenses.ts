/**
 * Expenses: each in one active Expense Category, paid with exactly one
 * payment method, cash or one active Transfer Account.
 */
import type { Actor, BusinessEvent, Ports } from "../events";
import { isPesos, type Pesos } from "../money";
import { type CashMovementReversal, reversalsById } from "./cash-movements";
import { expenseCategories, STARTING_EXPENSE_CATEGORIES } from "./lists";
import {
  accountsById,
  byId,
  isPaymentMethod,
  isRecord,
  type Named,
  named,
  namedMethod,
  type PaymentMethod,
  storedMethod,
  usable,
} from "./payment-methods";

const EXPENSE_RECORDED = "ExpenseRecorded";
const EXPENSE_VOIDED = "ExpenseVoided";

export type ExpenseInput = {
  expenseCategoryId: string;
  /** Whole Colombian pesos. */
  amount: number;
  description: string;
  paidWith: PaymentMethod;
};

export type Expense = {
  id: string;
  category: Named;
  amount: Pesos;
  description: string;
  paidWith: "cash" | Named;
  recordedAt: Date;
  recordedBy: string;
  deviceId: string;
  /** The void that cancels this Expense, or null while it stands. */
  voided: ExpenseVoid | null;
  /** The Administrator's reversal after its Daily Close; null while it stands. */
  reversed: CashMovementReversal | null;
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
  /** No Device knows the category, or it was deactivated. */
  | { kind: "CategoryUnavailable" }
  /** No Device knows the Transfer Account, or it was deactivated. */
  | { kind: "TransferAccountUnavailable" }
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
  expenseCategoryId: string;
  amount: Pesos;
  description: string;
  paidWith: PaymentMethod;
};

/** The categories and Transfer Accounts Expenses name, by id. */
async function references(ports: Pick<Ports, "events">) {
  const [categories, accounts] = await Promise.all([
    expenseCategories.list(ports),
    accountsById(ports),
  ]);
  return { categories: byId(categories), accounts };
}

type References = Awaited<ReturnType<typeof references>>;

/** Records an Expense, or rejects it without recording anything. */
export async function recordExpense(
  ports: Ports,
  actor: Actor,
  input: ExpenseInput,
): Promise<RecordExpenseResult> {
  const description = input.description.trim();
  const { amount, expenseCategoryId, paidWith } = input;
  if (!isPesos(amount) || amount <= 0)
    return { ok: false, error: { kind: "AmountNotPositivePesos" } };
  if (!expenseCategoryId)
    return { ok: false, error: { kind: "CategoryMissing" } };
  const known = await references(ports);
  if (!known.categories.get(expenseCategoryId)?.active)
    return { ok: false, error: { kind: "CategoryUnavailable" } };
  if (!usable(paidWith, known.accounts))
    return { ok: false, error: { kind: "TransferAccountUnavailable" } };
  if (!description) return { ok: false, error: { kind: "DescriptionMissing" } };

  const payload: ExpenseRecorded = {
    expenseCategoryId,
    amount,
    description,
    paidWith: storedMethod(paidWith),
  };
  const event = await ports.events.append({
    id: ports.ids.next(),
    type: EXPENSE_RECORDED,
    domain: "cash",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: ports.clock.now(),
    authorization: null,
  });
  return { ok: true, expense: toExpense(event, known, null, null) };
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
  // Screens offer a void only before the Expense's Daily Close. One synced
  // after it gives the money back in the next close.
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

/**
 * Every Expense, oldest first, voided ones included, naming its category and
 * Transfer Account as they are named now.
 */
export async function listExpenses(ports: Pick<Ports, "events">) {
  const [events, voidEvents, reversals, known] = await Promise.all([
    ports.events.ofType(EXPENSE_RECORDED),
    ports.events.ofType(EXPENSE_VOIDED),
    reversalsById(ports),
    references(ports),
  ]);
  const voids = new Map<string, ExpenseVoid>();
  // Two offline Devices may void the same Expense; the earlier void stands.
  for (const event of voidEvents)
    if (event.corrects && !voids.has(event.corrects))
      voids.set(event.corrects, toVoid(event));
  return events.map((event) =>
    toExpense(
      event,
      known,
      voids.get(event.id) ?? null,
      reversals.get(event.id) ?? null,
    ),
  );
}

function toVoid(event: BusinessEvent): ExpenseVoid {
  const { payload } = event;
  if (!isRecord(payload) || typeof payload.reason !== "string")
    throw new Error(`Business Event ${event.id} is not a valid Expense void.`);
  return {
    id: event.id,
    reason: payload.reason,
    voidedAt: event.deviceTime,
    voidedBy: event.userId,
    deviceId: event.deviceId,
  };
}

/**
 * The Expense a Business Event records, or null when it is not one. Expenses
 * recorded before Expense Categories were managed name one of the five preset
 * categories, now the starting ones, and were paid in cash.
 */
function expenseRecorded(payload: unknown): ExpenseRecorded | null {
  if (
    !isRecord(payload) ||
    !isPesos(payload.amount) ||
    typeof payload.description !== "string" ||
    !isPaymentMethod(payload.paidWith)
  )
    return null;
  const { amount, description, paidWith } = payload;
  if (typeof payload.expenseCategoryId === "string")
    return {
      expenseCategoryId: payload.expenseCategoryId,
      amount,
      description,
      paidWith,
    };
  const preset = STARTING_EXPENSE_CATEGORIES.find(
    (category) => category.name === payload.category,
  );
  return preset && paidWith === "cash"
    ? { expenseCategoryId: preset.id, amount, description, paidWith }
    : null;
}

function toExpense(
  event: BusinessEvent,
  known: References,
  voided: ExpenseVoid | null,
  reversed: CashMovementReversal | null,
): Expense {
  // Payloads arrive through sync from other Devices, so they are checked.
  const payload = expenseRecorded(event.payload);
  if (!payload)
    throw new Error(`Business Event ${event.id} is not a valid Expense.`);
  return {
    id: event.id,
    category: named(known.categories.get(payload.expenseCategoryId), event.id),
    amount: payload.amount,
    description: payload.description,
    paidWith: namedMethod(payload.paidWith, known.accounts, event.id),
    recordedAt: event.deviceTime,
    recordedBy: event.userId,
    deviceId: event.deviceId,
    voided,
    reversed,
  };
}
