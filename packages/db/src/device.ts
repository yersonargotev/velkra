/**
 * The Device's own database: Turso's local database in the browser, stored in
 * OPFS and synced with the Store's Turso database through Turso Sync. Browser
 * only; the bundler must provide import.meta.glob (Vite does).
 */
import { connect, type Database } from "@tursodatabase/sync-wasm";
import * as tursoDriver from "drizzle-orm/tursodatabase";
import { migrate } from "drizzle-orm/tursodatabase/wasm-migrator";

type Glob = (
  pattern: string,
  options: { query: "?raw"; import: "default"; eager: true },
) => Record<string, string>;

/** drizzle-kit's migrations, keyed by their folder name as the migrator expects. */
const migrations = Object.fromEntries(
  Object.entries(
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Vite provides glob
    (import.meta as ImportMeta & { glob: Glob }).glob(
      "./migrations/*/migration.sql",
      { query: "?raw", import: "default", eager: true },
    ),
  ).map(([path, sql]) => [path.split("/").at(-2) ?? path, sql]),
);

/**
 * Drizzle ships no driver for sync-wasm, and its wasm driver would load a
 * second WebAssembly engine. Every Drizzle Turso driver wraps its client with
 * the same constructor, which the package exports without a type.
 */
const { construct } =
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see above
  tursoDriver as unknown as {
    construct: (client: Database) => tursoDriver.TursoDatabaseDatabase;
  };

export type DeviceSync = {
  /** The Store's Turso database. */
  url: string;
  /** A short-lived token, asked for whenever Turso Sync needs one. */
  authToken: () => Promise<string>;
};

/**
 * Opens (or creates) the Device database in OPFS and brings its schema up to
 * date. With sync, a clean start first downloads the Store's database, so it
 * needs a connection; later starts open offline.
 */
export async function openDeviceDatabase(sync: DeviceSync | null) {
  const client = await connect({
    path: "velkra-device.db",
    url: sync?.url,
    authToken: sync?.authToken,
  });
  const db = construct(client);
  await migrate(db, { migrations });
  return { db, client };
}

export type DeviceDatabase = Awaited<ReturnType<typeof openDeviceDatabase>>;
