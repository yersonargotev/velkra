import { listUsers } from "@velkra/core/access";

import { deviceEvents } from "./device-ports";
import { insertOnlyCollection } from "./event-collection";

/**
 * Every User this Device knows: a new User appears once the Device syncs the
 * event that created them. A changed PIN changes no listed field.
 */
export const usersCollection = insertOnlyCollection("users", () =>
  listUsers({ events: deviceEvents }),
);
