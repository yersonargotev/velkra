import type { ArrivedEvent, EventStore } from "@velkra/core/events";
import { openStoreEvents } from "@velkra/db/store";

import type { TokenIssuer } from "../sync/turso-tokens";

/**
 * The Store's Business Events, read and appended on the Store's database
 * itself, for running core on an agent's behalf (ADR 0005). Each call opens
 * them with a current token, so none outlives the token it was opened with.
 */
export type StoreEvents = () => Promise<EventStore>;

/**
 * The Store's events read once, on the first query, and every later query
 * answered from that read: a call's queries cost one request, not one per
 * query, and see the Store as of that moment, as a Device sees its own
 * database. Appends and redactions still go to the Store, and the snapshot
 * takes them in.
 */
export function readOnce(store: EventStore): EventStore {
  let snapshot: Promise<ArrivedEvent[]> | null = null;
  const events = () => (snapshot ??= store.all());
  return {
    async append(event) {
      const appended = await store.append(event);
      (await events()).push({ ...appended, arrivedAt: null });
      return appended;
    },
    ofType: async (type) =>
      (await events()).filter((event) => event.type === type),
    async byId(id) {
      return (await events()).find((event) => event.id === id) ?? null;
    },
    all: async () => [...(await events())],
    async redact(id, payload) {
      await store.redact(id, payload);
      const found = (await events()).find((event) => event.id === id);
      if (found) found.payload = payload;
    },
  };
}

/** The Store's events on the database Devices sync with, with tokens minted as theirs are. */
export function storeEvents(syncUrl: string, tokens: TokenIssuer): StoreEvents {
  return async () => {
    const { token } = await tokens.issue();
    // A local sync server's empty token means none.
    return readOnce(
      openStoreEvents({ url: syncUrl, authToken: token || undefined }),
    );
  };
}
