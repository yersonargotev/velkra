import type { EventStore, Ports } from "@velkra/core/events";
import { type DeviceDatabase, openDeviceDatabase } from "@velkra/db/device";
import { createEventStore } from "@velkra/db/event-store";

import { enrollment, requestSyncToken } from "./enrollment";

/** How often an open app syncs, besides after each record and on reconnecting. */
const SYNC_EVERY_MS = 30_000;
/** A token this close to expiring is replaced before Turso Sync uses it. */
const TOKEN_MARGIN_MS = 5 * 60_000;

export type SyncStatus = {
  /**
   * `local-only`: no sync server is configured, so records stay on this Device.
   * `offline`: the last attempt found no connection; `failed`: it failed otherwise.
   */
  state:
    "starting" | "local-only" | "syncing" | "synced" | "offline" | "failed";
  /** Records on this Device not yet sent to the Store's database. */
  pending: number | null;
  /** When this Device last received the Store's records. */
  lastSyncedAt: Date | null;
};

const changeListeners = new Set<() => void>();
const statusListeners = new Set<() => void>();
let status: SyncStatus = {
  state: "starting",
  pending: null,
  lastSyncedAt: null,
};
let opened:
  | Promise<{ store: EventStore; database: DeviceDatabase; syncs: boolean }>
  | undefined;

function setStatus(next: Partial<SyncStatus>) {
  status = { ...status, ...next };
  for (const listener of statusListeners) listener();
}

function announceChange() {
  for (const listener of changeListeners) listener();
}

let token: { token: string; expiresAt: Date } | null = null;
async function authToken() {
  if (!token || token.expiresAt.getTime() - Date.now() < TOKEN_MARGIN_MS)
    token = await requestSyncToken();
  return token.token;
}

function device() {
  opened ??= (async () => {
    const url = enrollment()?.syncUrl ?? null;
    const database = await openDeviceDatabase(url ? { url, authToken } : null);
    const syncs = url !== null;
    if (syncs) {
      setInterval(() => void syncNow(), SYNC_EVERY_MS);
      window.addEventListener("online", () => void syncNow());
      void syncNow();
    } else setStatus({ state: "local-only" });
    return { store: createEventStore(database.db), database, syncs };
  })();
  return opened;
}

async function refreshStats(database: DeviceDatabase) {
  const stats = await database.client.stats();
  setStatus({
    // Changed rows not yet pushed; Business Events are the only rows a Device
    // writes, one per record.
    pending: stats.cdcOperations,
    // Turso reports Unix seconds; zero means never.
    lastSyncedAt: stats.lastPullUnixTime
      ? new Date(stats.lastPullUnixTime * 1000)
      : null,
  });
}

let syncing: Promise<void> | null = null;
let syncAgain = false;

/** Sends this Device's new records and receives everyone else's. */
async function syncNow(): Promise<void> {
  if (syncing) {
    syncAgain = true;
    return syncing;
  }
  syncing = (async () => {
    const { database, syncs } = await device();
    if (!syncs) return;
    setStatus({ state: "syncing" });
    try {
      await database.client.push();
      if (await database.client.pull()) announceChange();
      setStatus({ state: "synced" });
    } catch (error) {
      console.warn("Sync failed", error);
      setStatus({ state: navigator.onLine ? "failed" : "offline" });
    }
    await refreshStats(database).catch((error: unknown) =>
      console.warn("Sync stats failed", error),
    );
  })().finally(() => {
    syncing = null;
    if (syncAgain) {
      syncAgain = false;
      void syncNow();
    }
  });
  return syncing;
}

/** This Device's sync state, for screens to subscribe to. */
export const deviceSync = {
  status: () => status,
  subscribe: (listener: () => void) => {
    statusListeners.add(listener);
    void device();
    return () => {
      statusListeners.delete(listener);
    };
  },
};

/**
 * The Device's EventStore. Subscribers hear whenever its events change: a
 * record made here, or records received from other Devices.
 */
export const deviceEvents = {
  async append(event) {
    const { store, database, syncs } = await device();
    const stored = await store.append(event);
    announceChange();
    if (syncs) {
      await refreshStats(database).catch(() => undefined);
      void syncNow();
    }
    return stored;
  },
  async ofType(type) {
    return (await device()).store.ofType(type);
  },
  subscribe(listener: () => void) {
    changeListeners.add(listener);
    return () => {
      changeListeners.delete(listener);
    };
  },
} satisfies EventStore & { subscribe(listener: () => void): () => void };

export const devicePorts: Ports = {
  events: deviceEvents,
  clock: { now: () => new Date() },
  ids: { next: () => crypto.randomUUID() },
};
