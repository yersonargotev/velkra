/**
 * The Store's Transfer Accounts and Expense Categories, each a named list the
 * Administrator manages.
 */
import { namedList } from "./named-list";

export const transferAccounts = namedList({
  subject: "TransferAccount",
  key: "transferAccountId",
});

export const expenseCategories = namedList({
  subject: "ExpenseCategory",
  key: "expenseCategoryId",
  // Every Store can record Expenses from the start. These ids are the same on
  // every Device, as no Business Event creates them.
  starting: [
    { id: "starting-servicios", name: "Servicios" },
    { id: "starting-transporte", name: "Transporte" },
    { id: "starting-aseo", name: "Aseo" },
    { id: "starting-arriendo", name: "Arriendo" },
    { id: "starting-otro", name: "Otro" },
  ],
});
