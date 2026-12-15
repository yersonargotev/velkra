/**
 * The Device's own database: Turso's local database in the browser, stored in
 * OPFS. Browser only; the bundler must provide import.meta.glob (Vite does).
 */
import { connect } from "@tursodatabase/database-wasm";
import { drizzle } from "drizzle-orm/tursodatabase/wasm";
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

/** Opens (or creates) the Device database in OPFS and brings its schema up to date. */
export async function openDeviceDatabase(path = "velkra.db") {
  const db = drizzle({ client: await connect(path) });
  await migrate(db, { migrations });
  return db;
}
