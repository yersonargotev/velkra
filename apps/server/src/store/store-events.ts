import type { EventStore } from "@velkra/core/events";
import { openStoreEvents } from "@velkra/db/store";

import type { TokenIssuer } from "../sync/turso-tokens";

/**
 * The Store's Business Events, read and appended on the Store's database
 * itself, for running core on an agent's behalf (ADR 0005). Each call opens
 * them with a current token, so none outlives the token it was opened with.
 */
export type StoreEvents = () => Promise<EventStore>;

/** The Store's events on the database Devices sync with, with tokens minted as theirs are. */
export function storeEvents(syncUrl: string, tokens: TokenIssuer): StoreEvents {
  return async () => {
    const { token } = await tokens.issue();
    // A local sync server's empty token means none.
    return openStoreEvents({ url: syncUrl, authToken: token || undefined });
  };
}
