import {
  listPayables,
  listPurchases,
  listSuppliers,
} from "@velkra/core/purchasing";

import { deviceEvents } from "./device-ports";
import { listedCollection } from "./event-collection";

/** Every Supplier this Device knows: a new one appears, and an edit changes one. */
export const suppliersCollection = listedCollection("suppliers", () =>
  listSuppliers({ events: deviceEvents }),
);

/** Every Purchase this Device knows, newest first, as it records or syncs them. */
export const purchasesCollection = listedCollection("purchases", () =>
  listPurchases({ events: deviceEvents }),
);

/** Each Purchase's Payable, by its Purchase's id. */
export const payablesCollection = listedCollection("payables", async () =>
  (await listPayables({ events: deviceEvents })).map((payable) =>
    Object.assign(payable, { id: payable.purchaseId }),
  ),
);
