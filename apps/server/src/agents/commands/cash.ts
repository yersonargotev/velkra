import {
  listCashMovements,
  listExpenseCategories,
  listExpenses,
  listTransferAccounts,
} from "@velkra/core/cash";

import { listed, noInput, read } from "./command";

export const CASH = [
  read({
    domain: "cash",
    does: "list_expenses",
    title: "Expenses",
    description:
      "Every Expense with its Expense Category, amount, and payment method, and its void or reversal.",
    input: noInput,
    run: async ({ ports }) => listed("expenses", await listExpenses(ports)),
  }),
  read({
    domain: "cash",
    does: "list_cash_movements",
    title: "Cash Movements",
    description:
      "Every Worker Payment, Owner Withdrawal, Owner Contribution, Internal Transfer, and Other Income, with its void or reversal.",
    input: noInput,
    run: async ({ ports }) =>
      listed("cashMovements", await listCashMovements(ports)),
  }),
  read({
    domain: "cash",
    does: "list_transfer_accounts",
    title: "Transfer Accounts",
    description:
      "Every Transfer Account, active or not, in the order they were created.",
    input: noInput,
    run: async ({ ports }) =>
      listed("transferAccounts", await listTransferAccounts(ports)),
  }),
  read({
    domain: "cash",
    does: "list_expense_categories",
    title: "Expense Categories",
    description:
      "Every Expense Category, active or not: the Store's starting ones first, then in the order they were created.",
    input: noInput,
    run: async ({ ports }) =>
      listed("expenseCategories", await listExpenseCategories(ports)),
  }),
];
