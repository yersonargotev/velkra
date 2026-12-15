import { join } from "node:path";

import { connect } from "@tursodatabase/database";
import { drizzle } from "drizzle-orm/tursodatabase/database";
import { migrate } from "drizzle-orm/tursodatabase/migrator";

import type { Actor, Clock, IdGenerator, Ports } from "@velkra/core/events";

import { createEventStore } from "../src/event-store";

/** A Clock that reads a time the test sets. */
export function fixedClock(iso: string): Clock & { set(iso: string): void } {
  let now = new Date(iso);
  return {
    now: () => new Date(now),
    set: (next) => {
      now = new Date(next);
    },
  };
}

/** UUID-shaped ids in a predictable order. */
export function sequentialIds(): IdGenerator {
  let n = 0;
  return {
    next: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  };
}

/** core wired to a fresh in-memory Turso database through the real EventStore adapter. */
export async function inMemoryCore(
  clock: Clock = fixedClock("2026-12-15T15:00:00Z"),
) {
  const db = drizzle({ client: await connect(":memory:") });
  await migrate(db, {
    migrationsFolder: join(import.meta.dir, "../src/migrations"),
  });
  const ports: Ports = {
    events: createEventStore(db),
    clock,
    ids: sequentialIds(),
  };
  return { db, ports };
}

export const seller: Actor = {
  userId: "user-seller",
  role: "seller",
  deviceId: "device-a",
};
