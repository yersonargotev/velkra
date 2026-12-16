import { listPendingDeliveries } from "@velkra/core/sales";

import { deviceEvents } from "./device-ports";
import { listedCollection } from "./event-collection";

/**
 * Every Pending Delivery this Device knows, by its Sale and line: a Sale with
 * a line delivered later adds one, and its delivery changes it, as the Device
 * records or syncs them.
 */
export const pendingDeliveriesCollection = listedCollection(
  "pending-deliveries",
  async () =>
    (await listPendingDeliveries({ events: deviceEvents })).map((delivery) =>
      Object.assign(delivery, { id: `${delivery.saleId}:${delivery.line}` }),
    ),
);
