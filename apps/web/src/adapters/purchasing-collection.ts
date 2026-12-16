import {
  listPayables,
  listPurchases,
  listSupplierAdvances,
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

/** Each Purchase's Payable, by its Purchase's id, with what has paid it down. */
export const payablesCollection = listedCollection("payables", async () =>
  (await listPayables({ events: deviceEvents })).map((payable) =>
    Object.assign(payable, { id: payable.purchaseId }),
  ),
);

/** Each Supplier holding a Supplier Advance not yet applied, by the Supplier's id. */
export const supplierAdvancesCollection = listedCollection(
  "supplier-advances",
  async () =>
    (await listSupplierAdvances({ events: deviceEvents })).map((advance) =>
      Object.assign(advance, { id: advance.supplierId }),
    ),
);
