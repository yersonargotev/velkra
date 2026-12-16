/**
 * Cash Movements and Transfer Accounts. So far: Expenses, paid in cash or
 * from a Transfer Account, which their recorder or the Administrator may void;
 * the Administrator's Worker Payments, Owner Withdrawals, Owner
 * Contributions, Internal Transfers, and Other Income, which their recorder
 * may void; the Administrator's reversals of either once a Daily Close covered
 * them; and the Transfer Accounts and Expense Categories the Administrator
 * manages.
 */
import { expenseCategories, transferAccounts } from "./lists";

export {
  appendCashMovementReversal,
  CASH_MOVEMENT_KINDS,
  type CashMovement,
  type CashMovementInput,
  type CashMovementKind,
  type CashMovementReversal,
  type CashMovementVoid,
  listCashMovements,
  recordCashMovement,
  type RecordCashMovementError,
  type RecordCashMovementResult,
  voidCashMovement,
  type VoidCashMovementError,
} from "./cash-movements";
export {
  type Expense,
  type ExpenseInput,
  listExpenses,
  recordExpense,
  type RecordExpenseError,
  type RecordExpenseResult,
  type ExpenseVoid,
  voidExpense,
  type VoidExpenseError,
  type VoidExpenseResult,
} from "./expenses";
export {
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
