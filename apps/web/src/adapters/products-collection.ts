import { listProducts } from "@velkra/core/catalog";
import { listStock } from "@velkra/core/stock";

import { deviceEvents } from "./device-ports";
import { listedCollection } from "./event-collection";

/**
 * Every Product this Device knows, by name: a new Product appears, and an
 * edit, a photo, a price, or a renamed Category changes one, as the Device
 * records or syncs it.
 */
export const productsCollection = listedCollection("products", () =>
  listProducts({ events: deviceEvents }),
);

/**
 * Each Product's Stock and the serials of its units, by Product id: a null
 * quantity is an Uncounted Product.
 */
export const stockCollection = listedCollection("stock", async () =>
  (await listStock({ events: deviceEvents })).map((stock) =>
    Object.assign(stock, { id: stock.productId }),
  ),
);
