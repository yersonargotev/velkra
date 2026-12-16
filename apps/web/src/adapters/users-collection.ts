import { listUsers } from "@velkra/core/access";

import { deviceEvents } from "./device-ports";
import { listedCollection } from "./event-collection";

/**
 * Every User this Device knows: a new User appears, and a removed one leaves,
 * once the Device syncs the event. A changed PIN changes no listed field.
 */
export const usersCollection = listedCollection("users", () =>
  listUsers({ events: deviceEvents }),
);
