import type { ArrivedEvent } from "@velkra/core/events";
import {
  type ListEventStore,
  openStoreEvents,
  type StoreCursor,
  type StoreEventLog,
} from "@velkra/db/store";

import type { TokenIssuer } from "../sync/turso-tokens";

/**
 * The Store's Business Events, read and appended on the Store's database
 * itself, for running core on an agent's behalf (ADR 0005). Each call opens
 * them with a current token, so none outlives the token it was opened with.
 */
export type StoreEvents = () => Promise<ListEventStore>;

/**
 * By Device time, as the Store reads them. Sorting is stable, so events
 * recorded in the same millisecond keep the order the log learned them in;
 * the Store orders those by their random ids, so nothing relies on it.
 */
function byDeviceTime(a: ArrivedEvent, b: ArrivedEvent) {
  return a.deviceTime.getTime() - b.deviceTime.getTime();
}

/**
 * The Store's event log, kept between calls: the first call reads it whole,
 * and each later one reads only what the Store recorded or redacted since
 * (`StoreEventLog.changes`), so a warm call costs one request and the
 * fold whatever the log's size. Redactions change events in place (ADR 0004), and
 * phones make them too; a Store without the redaction log is read whole on
 * every call.
 *
 * Each call gets a view of its own (`view`): the log as of the call's first
 * query, with the events it appends or redacts taken in, as a Device sees its
 * own database. Calls catch up one at a time, so none undoes a later one.
 */
export function keptLog() {
  let kept: ArrivedEvent[] = [];
  let cursor: StoreCursor | null = null;
  let caughtUp: Promise<unknown> = Promise.resolve();

  async function catchUp(store: StoreEventLog) {
    const changes = await store.changes(cursor);
    if (cursor && changes.cursor) {
      if (changes.events.length === 0) return kept;
      // A redacted event keeps its place; a new one joins at the end.
      const byId = new Map(kept.map((event) => [event.id, event]));
      for (const event of changes.events) byId.set(event.id, event);
      kept = [...byId.values()].toSorted(byDeviceTime);
    } else kept = changes.events.toSorted(byDeviceTime);
    cursor = changes.cursor;
    return kept;
  }

  return function view(store: StoreEventLog): ListEventStore {
    let snapshot: Promise<ArrivedEvent[]> | null = null;
    function events() {
      if (snapshot) return snapshot;
      const read = caughtUp.then(() => catchUp(store));
      caughtUp = read.catch(() => undefined);
      return (snapshot = read.then((log) => [...log]));
    }
    return {
      async append(event) {
        // Read first, so a read after the append cannot see it twice.
        const log = await events();
        const appended = await store.append(event);
        log.push({ ...appended, arrivedAt: null });
        return appended;
      },
      async appendAll(list) {
        const log = await events();
        const appended = await store.appendAll(list);
        for (const event of appended) log.push({ ...event, arrivedAt: null });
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
        const log = await events();
        const at = log.findIndex((event) => event.id === id);
        // A copy: the kept log hears of it from the Store.
        const found = log[at];
        if (found) log[at] = { ...found, payload };
      },
    };
  };
}

/**
 * The Store's events on the database Devices sync with, with tokens minted
 * as theirs are, and the log kept for as long as this lives: a Worker's
 * isolate.
 */
export function storeEvents(syncUrl: string, tokens: TokenIssuer): StoreEvents {
  const view = keptLog();
  return async () => {
    const { token } = await tokens.issue();
    // A local sync server's empty token means none.
    return view(
      openStoreEvents({ url: syncUrl, authToken: token || undefined }),
    );
  };
}
