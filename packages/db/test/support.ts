import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { connect } from "@tursodatabase/database";
import { connect as connectSynced } from "@tursodatabase/sync";
import { drizzle } from "drizzle-orm/tursodatabase/database";
import { migrate } from "drizzle-orm/tursodatabase/migrator";

import { listExpenseCategories } from "@velkra/core/cash";
import type { Actor, Clock, IdGenerator, Ports } from "@velkra/core/events";

import { ensureTursodb } from "../scripts/tursodb";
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

/** UUID-shaped ids in a predictable order; each Device gets its own block. */
export function sequentialIds(block = 0): IdGenerator {
  let n = 0;
  const prefix = `00000000-0000-4000-8${String(block).padStart(3, "0")}`;
  return {
    next: () => `${prefix}-${String(++n).padStart(12, "0")}`,
  };
}

const migrationsFolder = join(import.meta.dir, "../src/migrations");

/**
 * A test file's scratch folder, with the Turso Sync servers (the engine Turso
 * Cloud runs) and synced Devices it starts. `cleanUp` stops and removes them.
 */
export function scratchSpace() {
  const folder = mkdtempSync(join(tmpdir(), "velkra-db-test-"));
  const servers: Bun.Subprocess[] = [];
  let files = 0;
  const file = (name: string) => join(folder, `${files++}-${name}`);

  /** A Turso Sync server serving `database`, by its URL. */
  async function syncServer(database: string) {
    const probe = Bun.listen({
      hostname: "127.0.0.1",
      port: 0,
      socket: { data() {} },
    });
    const { port } = probe;
    probe.stop(true);
    servers.push(
      Bun.spawn(
        [await ensureTursodb(), database, "--sync-server", `127.0.0.1:${port}`],
        { stdio: ["ignore", "ignore", "ignore"] },
      ),
    );
    const url = `http://127.0.0.1:${port}`;
    const listening = async (attempts: number): Promise<string> => {
      if (
        await fetch(url).then(
          () => true,
          () => false,
        )
      )
        return url;
      if (attempts === 0) throw new Error(`No sync server answered at ${url}.`);
      await Bun.sleep(50);
      return listening(attempts - 1);
    };
    return listening(100);
  }

  /** A Device: core on a Turso database that syncs with `url`, migrated as the app does. */
  async function device(url: string, block: number) {
    const client = await connectSynced({ path: file("device.db"), url });
    const db = drizzle({ client });
    await migrate(db, { migrationsFolder });
    const ports: Ports = {
      events: createEventStore(db),
      clock: fixedClock("2026-12-15T15:00:00Z"),
      ids: sequentialIds(block),
    };
    return { client, ports };
  }

  function cleanUp() {
    for (const server of servers) server.kill();
    rmSync(folder, { recursive: true, force: true });
  }

  return { file, syncServer, device, cleanUp };
}

/** core wired to a fresh in-memory Turso database through the real EventStore adapter. */
export async function inMemoryCore(
  clock: Clock = fixedClock("2026-12-15T15:00:00Z"),
  ids: IdGenerator = sequentialIds(),
) {
  const db = drizzle({ client: await connect(":memory:") });
  await migrate(db, { migrationsFolder });
  const ports: Ports = {
    events: createEventStore(db),
    clock,
    ids,
  };
  return { db, ports };
}

export const seller: Actor = {
  userId: "user-seller",
  role: "seller",
  deviceId: "device-a",
};

/** The id of the active Expense Category named `name`, such as the starting "Transporte". */
export async function expenseCategoryId(
  ports: Pick<Ports, "events">,
  name: string,
) {
  const category = (await listExpenseCategories(ports)).find(
    (candidate) => candidate.active && candidate.name === name,
  );
  if (!category) throw new Error(`No active Expense Category ${name}.`);
  return category.id;
}

export const administrator: Actor = {
  userId: "user-administrator",
  role: "administrator",
  deviceId: "device-a",
};
