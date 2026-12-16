/**
 * Cash Movements and Transfer Accounts. So far: Expenses, paid in cash or
 * from a Transfer Account, and the Transfer Accounts and Expense Categories
 * the Administrator manages, and voids of Expenses.
 */
import { expenseCategories, transferAccounts } from "./lists";

export {
  type Expense,
  type ExpenseInput,
  listExpenses,
  type PaymentMethod,
  recordExpense,
  type RecordExpenseError,
  type RecordExpenseResult,
  type ExpenseVoid,
  voidExpense,
  type VoidExpenseError,
  type VoidExpenseResult,
} from "./expenses";
export type {
  CreateNamedError,
  DeactivateNamedError,
  NamedChange,
  NamedItem,
  RenameNamedError,
} from "./named-list";

export const createTransferAccount = transferAccounts.create;
export const renameTransferAccount = transferAccounts.rename;
export const deactivateTransferAccount = transferAccounts.deactivate;
/** Every Transfer Account, active or not, in the order they were created. */
export const listTransferAccounts = transferAccounts.list;

export const createExpenseCategory = expenseCategories.create;
export const renameExpenseCategory = expenseCategories.rename;
export const deactivateExpenseCategory = expenseCategories.deactivate;
/** Every Expense Category, active or not: the Store's starting ones first, then in the order they were created. */
export const listExpenseCategories = expenseCategories.list;
