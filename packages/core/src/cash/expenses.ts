/**
 * Expenses: each in one active Expense Category, paid with exactly one
 * payment method, cash or one active Transfer Account.
 */
import type { Actor, BusinessEvent, Ports } from "../events";
import { isPesos, type Pesos } from "../money";
import {
  expenseCategories,
  STARTING_EXPENSE_CATEGORIES,
  transferAccounts,
} from "./lists";
import type { NamedItem } from "./named-list";

const EXPENSE_RECORDED = "ExpenseRecorded";
const EXPENSE_VOIDED = "ExpenseVoided";

/** How an Expense is paid: in cash, or from one Transfer Account. */
export type PaymentMethod = "cash" | { transferAccountId: string };

export type ExpenseInput = {
  expenseCategoryId: string;
  /** Whole Colombian pesos. */
  amount: number;
  description: string;
  paidWith: PaymentMethod;
};

/** A category or Transfer Account by id, with its current name. */
type Named = { id: string; name: string };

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

function byId(items: NamedItem[]) {
  return new Map(items.map((item) => [item.id, item]));
}

/** The categories and Transfer Accounts Expenses name, by id. */
async function references(ports: Pick<Ports, "events">) {
  const [categories, accounts] = await Promise.all([
    expenseCategories.list(ports),
    transferAccounts.list(ports),
  ]);
  return { categories: byId(categories), accounts: byId(accounts) };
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
  if (
    paidWith !== "cash" &&
    !known.accounts.get(paidWith.transferAccountId)?.active
  )
    return { ok: false, error: { kind: "TransferAccountUnavailable" } };
  if (!description) return { ok: false, error: { kind: "DescriptionMissing" } };

  const payload: ExpenseRecorded = {
    expenseCategoryId,
    amount,
    description,
    paidWith:
      paidWith === "cash"
        ? "cash"
        : { transferAccountId: paidWith.transferAccountId },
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
  return { ok: true, expense: toExpense(event, known, null) };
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

/**
 * Every Expense, oldest first, voided ones included, naming its category and
 * Transfer Account as they are named now.
 */
export async function listExpenses(ports: Pick<Ports, "events">) {
  const [events, voidEvents, known] = await Promise.all([
    ports.events.ofType(EXPENSE_RECORDED),
    ports.events.ofType(EXPENSE_VOIDED),
    references(ports),
  ]);
  const voids = new Map<string, ExpenseVoid>();
  // Two offline Devices may void the same Expense; the earlier void stands.
  for (const event of voidEvents)
    if (event.corrects && !voids.has(event.corrects))
      voids.set(event.corrects, toVoid(event));
  return events.map((event) =>
    toExpense(event, known, voids.get(event.id) ?? null),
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isPaymentMethod(value: unknown): value is PaymentMethod {
  return (
    value === "cash" ||
    (isRecord(value) && typeof value.transferAccountId === "string")
  );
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
): Expense {
  // Payloads arrive through sync from other Devices, so they are checked.
  const payload = expenseRecorded(event.payload);
  if (!payload)
    throw new Error(`Business Event ${event.id} is not a valid Expense.`);
  const named = (item: NamedItem | undefined): Named => {
    // Its creation syncs with or before the first Expense that names it.
    if (!item)
      throw new Error(
        `Expense ${event.id} names an unknown category or account.`,
      );
    return { id: item.id, name: item.name };
  };
  return {
    id: event.id,
    category: named(known.categories.get(payload.expenseCategoryId)),
    amount: payload.amount,
    description: payload.description,
    paidWith:
      payload.paidWith === "cash"
        ? "cash"
        : named(known.accounts.get(payload.paidWith.transferAccountId)),
    recordedAt: event.deviceTime,
    recordedBy: event.userId,
    deviceId: event.deviceId,
    voided,
  };
}
