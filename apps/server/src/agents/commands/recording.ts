import { createHash } from "node:crypto";

import type {
  BusinessEvent,
  EventStore,
  IdGenerator,
} from "@velkra/core/events";
import type { ListEventStore } from "@velkra/db/store";

/**
 * The Store's events as one write sees them: every event it appends is kept
 * apart, numbered as the Store would number it, and its later reads see them
 * as the Store would, so the command runs exactly as against the Store.
 * Nothing reaches the Store until `commit`, which only a write whose
 * commands all succeeded calls: a Purchase whose payment is refused records
 * nothing, and a dry run never commits.
 */
export function recording(store: ListEventStore) {
  const appended: BusinessEvent[] = [];
  const redactions = new Map<string, unknown>();
  const own = (match: (event: BusinessEvent) => boolean) =>
    appended.filter(match);
  const lastStored = new Map<string, Promise<number>>();

  /** The sequence the Store would give the event: its Device's next. */
  async function nextSeq(deviceId: string) {
    let last = lastStored.get(deviceId);
    if (!last) {
      last = store
        .all()
        .then((all) =>
          all.reduce(
            (max, event) =>
              event.deviceId === deviceId
                ? Math.max(max, event.deviceSeq)
                : max,
            0,
          ),
        );
      lastStored.set(deviceId, last);
    }
    return (
      (await last) + own((event) => event.deviceId === deviceId).length + 1
    );
  }

  const events: EventStore = {
    async append(event) {
      const kept = { ...event, deviceSeq: await nextSeq(event.deviceId) };
      appended.push(kept);
      return kept;
    },
    ofType: async (type) => [
      ...(await store.ofType(type)),
      ...own((event) => event.type === type),
    ],
    byId: async (id) =>
      (await store.byId(id)) ?? own((event) => event.id === id)[0] ?? null,
    async all() {
      const all = await store.all();
      for (const event of own(() => true))
        all.push({ ...event, arrivedAt: null });
      return all;
    },
    async redact(id, payload) {
      const kept = own((event) => event.id === id)[0];
      if (kept) kept.payload = payload;
      else redactions.set(id, payload);
    },
  };

  /**
   * Stores what the write kept, in order and in one request, and answers the
   * events as the Store numbered them.
   */
  async function commit() {
    const stored = await store.appendAll(
      appended.map((event) => {
        const { deviceSeq: _, ...recorded } = event;
        return recorded;
      }),
    );
    for (const [id, payload] of redactions)
      // oxlint-disable-next-line eslint/no-await-in-loop -- one at a time, as the command made them
      await store.redact(id, payload);
    return stored;
  }

  return { events, appended, commit };
}

/**
 * The ids a write draws for a request id: the request id itself, then ids
 * derived from it in order. A retry draws the same ids, so the Store, which
 * keeps one event per id, never records its events twice.
 */
export function requestIds(requestId: string): IdGenerator {
  let drawn = 0;
  return { next: () => requestEventId(requestId, drawn++) };
}

/** The `n`th id a request draws, from 0: a UUID (version 8) derived from the request id. */
function requestEventId(requestId: string, n: number) {
  if (n === 0) return requestId;
  const hex = createHash("sha256")
    .update(`${requestId}/${n}`)
    .digest("hex")
    .slice(0, 32)
    .split("");
  hex[12] = "8";
  hex[16] = ((Number.parseInt(hex[16] ?? "0", 16) & 0x3) | 0x8).toString(16);
  const id = hex.join("");
  return `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;
}

/**
 * The events a request id already recorded, in the order it drew their ids;
 * none when it recorded nothing. Every id a write draws names one
 * of its events, so the first id the Store lacks ends them.
 */
export async function recordedFor(store: EventStore, requestId: string) {
  const byId = new Map(
    (await store.all()).map((event) => {
      const { arrivedAt: _, ...recorded } = event;
      return [event.id, recorded];
    }),
  );
  const recorded: BusinessEvent[] = [];
  for (let n = 0; ; n++) {
    // As the write answered them when it recorded them, before any arrival.
    const event = byId.get(requestEventId(requestId, n));
    if (!event) return recorded;
    recorded.push(event);
  }
}
