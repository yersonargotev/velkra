import { listCashMovements } from "@velkra/core/cash";

import { deviceEvents } from "./device-ports";
import { listedCollection } from "./event-collection";

/**
 * Every Cash Movement but Expenses, recorded here or synced in: a void
 * changes one, and a renamed Transfer Account shows its current name.
 */
export const cashMovementsCollection = listedCollection("cash-movements", () =>
  listCashMovements({ events: deviceEvents }),
);
