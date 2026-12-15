import type { BusinessEvent, EventStore, Ports } from "@velkra/core/events";
import { openDeviceDatabase } from "@velkra/db/device";
import { createEventStore } from "@velkra/db/event-store";

type Listener = (event: BusinessEvent) => void;

const listeners = new Set<Listener>();
let store: Promise<EventStore> | undefined;

function deviceStore() {
  store ??= openDeviceDatabase().then(createEventStore);
  return store;
}

/** The Device's EventStore, which also tells subscribers about each event it appends. */
export const deviceEvents = {
  async append(event) {
    const stored = await (await deviceStore()).append(event);
    for (const listener of listeners) listener(stored);
    return stored;
  },
  async ofType(type) {
    return (await deviceStore()).ofType(type);
  },
  subscribe(listener: Listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
} satisfies EventStore & { subscribe(listener: Listener): () => void };

export const devicePorts: Ports = {
  events: deviceEvents,
  clock: { now: () => new Date() },
  ids: { next: () => crypto.randomUUID() },
};
