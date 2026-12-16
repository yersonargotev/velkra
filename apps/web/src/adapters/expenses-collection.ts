import { listExpenses } from "@velkra/core/cash";

import { deviceEvents } from "./device-ports";
import { listedCollection } from "./event-collection";

/**
 * Every Expense: those recorded here and those other Devices synced in, with
 * the current names of their category and Transfer Account.
 */
export const expensesCollection = listedCollection("expenses", () =>
  listExpenses({ events: deviceEvents }),
);
