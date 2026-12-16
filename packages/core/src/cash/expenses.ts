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
  return { ok: true, expense: toExpense(event, known) };
}

/** Every Expense, oldest first, naming its category and Transfer Account as they are named now. */
export async function listExpenses(ports: Pick<Ports, "events">) {
  const [events, known] = await Promise.all([
    ports.events.ofType(EXPENSE_RECORDED),
    references(ports),
  ]);
  return events.map((event) => toExpense(event, known));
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

function toExpense(event: BusinessEvent, known: References): Expense {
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
  };
}
