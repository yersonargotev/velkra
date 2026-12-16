import { listSales } from "@velkra/core/sales";

import { deviceEvents } from "./device-ports";
import { listedCollection } from "./event-collection";

/** Every Sale this Device knows, as it records or syncs them. */
export const salesCollection = listedCollection("sales", () =>
  listSales({ events: deviceEvents }),
);
