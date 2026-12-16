import { discountLimit } from "@velkra/core/sales";

import { deviceEvents } from "./device-ports";
import { listedCollection } from "./event-collection";

/** The Discount Limit in effect, as its one item: zero until it is set. */
export const discountLimitCollection = listedCollection(
  "discount-limit",
  async () => [
    {
      id: "discount-limit",
      percent: await discountLimit({ events: deviceEvents }),
    },
  ],
);
