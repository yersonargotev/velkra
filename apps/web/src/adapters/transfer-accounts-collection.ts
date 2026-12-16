import { listTransferAccounts } from "@velkra/core/cash";

import { deviceEvents } from "./device-ports";
import { listedCollection } from "./event-collection";

/**
 * Every Transfer Account, active or not, each with its change history and its
 * `position` in the order they were created.
 */
export const transferAccountsCollection = listedCollection(
  "transfer-accounts",
  async () =>
    (await listTransferAccounts({ events: deviceEvents })).map(
      (account, position) => Object.assign(account, { position }),
    ),
);
