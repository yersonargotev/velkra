import { listCustomers } from "@velkra/core/customers";

import { deviceEvents } from "./device-ports";
import { listedCollection } from "./event-collection";

/**
 * Every Customer this Device knows: a new Customer appears, and an edit or an
 * anonymization changes one, as the Device records or syncs it.
 */
export const customersCollection = listedCollection("customers", () =>
  listCustomers({ events: deviceEvents }),
);
