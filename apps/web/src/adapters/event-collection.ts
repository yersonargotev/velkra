import { createCollection } from "@tanstack/react-db";

import { deviceEvents } from "./device-ports";

/**
 * A collection read reactively from Turso's local database: what this Device
 * recorded and what other Devices synced in. It re-reads `list` whenever the
 * Device's events change and inserts what it has not seen; the items must never
 * change once listed, as Business Events are insert-only.
 */
export function insertOnlyCollection<T extends { id: string }>(
  id: string,
  list: () => Promise<T[]>,
) {
  return createCollection<T, string>({
    id,
    getKey: (item) => item.id,
    sync: {
      sync: ({ begin, write, commit, markReady, fail }) => {
        const seen = new Set<string>();
        const insertNew = async () => {
          const fresh = (await list()).filter((item) => !seen.has(item.id));
          if (fresh.length === 0) return;
          begin();
          for (const item of fresh) {
            seen.add(item.id);
            write({ type: "insert", value: item });
          }
          // The receipt only says when the rows become visible; nothing waits on it.
          void commit();
        };

        // Reads run one after another, so two never insert the same item.
        let reading = Promise.resolve();
        const read = () => {
          // A failed read does not stop the next one.
          reading = reading.then(insertNew, insertNew);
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
