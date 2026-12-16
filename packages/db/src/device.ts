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

/** A sync request that receives nothing for this long has stalled, as on a network that only looks connected. */
const SYNC_STALL_MS = 15_000;

/**
 * Turso Sync's fetch, failing a request once it receives nothing for
 * SYNC_STALL_MS. The Device database waits for a sync to finish, so a stalled
 * one must not hold it; a slow download that keeps receiving goes on.
 */
async function fetchUntilStalled(
  input: Parameters<typeof fetch>[0],
  init?: Parameters<typeof fetch>[1],
) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const restart = () => {
    clearTimeout(timer);
    timer = setTimeout(
      () => controller.abort(new Error("The sync request stalled.")),
      SYNC_STALL_MS,
    );
  };
  restart();
  try {
    const signal = init?.signal
      ? AbortSignal.any([init.signal, controller.signal])
      : controller.signal;
    const response = await fetch(input, { ...init, signal });
    if (!response.body) {
      clearTimeout(timer);
      return response;
    }
    const body = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, stream) {
          restart();
          stream.enqueue(chunk);
        },
        flush() {
          clearTimeout(timer);
        },
      }),
    );
    return new Response(body, response);
  } catch (error) {
    clearTimeout(timer);
    throw error;
  }
}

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
    // Carries fetch's own extras, as Bun's types require its preconnect.
    fetch: Object.assign(fetchUntilStalled, fetch),
  });
  const db = construct(client);
  await migrate(db, { migrations });
  return { db, client };
}

export type DeviceDatabase = Awaited<ReturnType<typeof openDeviceDatabase>>;
