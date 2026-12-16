import { listExpenseCategories } from "@velkra/core/cash";

import { deviceEvents } from "./device-ports";
import { listedCollection } from "./event-collection";

/**
 * Every Expense Category, active or not, each with its change history and its
 * `position`: the Store's starting ones first, then in the order they were created.
 */
export const expenseCategoriesCollection = listedCollection(
  "expense-categories",
  async () =>
    (await listExpenseCategories({ events: deviceEvents })).map(
      (category, position) => Object.assign(category, { position }),
    ),
);
