import { listExpenses } from "@velkra/core/cash";

import { deviceEvents } from "./device-ports";
import { insertOnlyCollection } from "./event-collection";

/** Every Expense: those recorded here and those other Devices synced in. */
export const expensesCollection = insertOnlyCollection("expenses", () =>
  listExpenses({ events: deviceEvents }),
);
