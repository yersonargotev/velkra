import { createCollection } from "@tanstack/react-db";

import { deviceEvents } from "./device-ports";

/**
 * A collection read reactively from Turso's local database: what this Device
 * recorded and what other Devices synced in. It re-reads `list` whenever the
 * Device's events change, inserts what it has not seen, updates what a later
 * event changed, as a renamed Transfer Account is, and deletes what left the
 * list, as a removed User does.
 */
export function listedCollection<T extends { id: string }>(
  id: string,
  list: () => Promise<T[]>,
) {
  return createCollection<T, string>({
    id,
    getKey: (item) => item.id,
    sync: {
      sync: ({ begin, write, commit, markReady, fail }) => {
        const seen = new Map<string, T>();
        const applyList = async () => {
          const listed = await list();
          const ids = new Set(listed.map((item) => item.id));
          const fresh = listed.filter((item) => !seen.has(item.id));
          const changed = listed.filter((item) => {
            const before = seen.get(item.id);
            return before !== undefined && !sameItem(before, item);
          });
          const gone = [...seen.values()].filter((item) => !ids.has(item.id));
          if (fresh.length + changed.length + gone.length === 0) return;
          begin();
          for (const item of fresh) {
            seen.set(item.id, item);
            write({ type: "insert", value: item });
          }
          for (const item of changed) {
            seen.set(item.id, item);
            write({ type: "update", value: item });
          }
          for (const item of gone) {
            seen.delete(item.id);
            write({ type: "delete", value: item });
          }
          // The receipt only says when the rows become visible; nothing waits on it.
          void commit();
        };

        // Reads run one after another, so two never write the same item.
        let reading = Promise.resolve();
        const read = () => {
          // A failed read does not stop the next one.
          reading = reading.then(applyList, applyList);
          return reading;
        };

        const unsubscribe = deviceEvents.subscribe(() => {
          read().catch((error: unknown) =>
            console.warn(`${id} not read`, error),
          );
        });
        read().then(markReady, fail);

        return unsubscribe;
      },
    },
  });
}

/** Whether two reads of an item hold the same values; Dates compare by time. */
function sameItem(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}
