import { listLayaways } from "@velkra/core/layaways";

import { deviceEvents } from "./device-ports";
import { listedCollection } from "./event-collection";

/**
 * Every Layaway this Device knows, with its Installments: a new one appears,
 * and an Installment changes it, as the Device records or syncs them.
 */
export const layawaysCollection = listedCollection("layaways", () =>
  listLayaways({ events: deviceEvents }),
);
