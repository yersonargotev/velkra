import { expenseThreshold, reviewList } from "@velkra/core/oversight";

import { deviceEvents } from "./device-ports";
import { listedCollection } from "./event-collection";

/**
 * The Review List: every flagged record this Device knows, as it syncs. An
 * item changes once it is marked reviewed.
 */
export const reviewListCollection = listedCollection("review-list", () =>
  reviewList({ events: deviceEvents }),
);

/** The Expense threshold in effect, as its one item, or no item until it is set. */
export const expenseThresholdCollection = listedCollection(
  "expense-threshold",
  async () => {
    const amount = await expenseThreshold({ events: deviceEvents });
    return amount === null ? [] : [{ id: "expense-threshold", amount }];
  },
);
