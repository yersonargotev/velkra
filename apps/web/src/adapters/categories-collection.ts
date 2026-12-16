import { listCategories } from "@velkra/core/catalog";

import { deviceEvents } from "./device-ports";
import { listedCollection } from "./event-collection";

/** Every Category of Products, active or not, by name, each with its change history. */
export const categoriesCollection = listedCollection("categories", () =>
  listCategories({ events: deviceEvents }),
);
