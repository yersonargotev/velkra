/**
 * The Store's Transfer Accounts and Expense Categories, each a named list the
 * Administrator manages.
 */
import { namedList } from "./named-list";

export const transferAccounts = namedList({
  subject: "TransferAccount",
  key: "transferAccountId",
});

/**
 * The Expense Categories every Store starts with, so it can record Expenses
 * from the start. No Business Event creates them, so their ids are the same
 * on every Device, and recorded Expenses depend on them: never change one.
 */
export const STARTING_EXPENSE_CATEGORIES = [
  { id: "starting-servicios", name: "Servicios" },
  { id: "starting-transporte", name: "Transporte" },
  { id: "starting-aseo", name: "Aseo" },
  { id: "starting-arriendo", name: "Arriendo" },
  { id: "starting-otro", name: "Otro" },
] as const;

export const expenseCategories = namedList({
  subject: "ExpenseCategory",
  key: "expenseCategoryId",
  starting: STARTING_EXPENSE_CATEGORIES,
});
