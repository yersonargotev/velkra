import { eraseAnonymizedCustomerData } from "@velkra/core/customers";
import type { EventStore, Ports } from "@velkra/core/events";
import { type DeviceDatabase, openDeviceDatabase } from "@velkra/db/device";
import { createEventStore } from "@velkra/db/event-store";

import {
  enrollment,
  markThisDeviceRevoked,
  requestSyncToken,
  type SyncToken,
} from "./enrollment";

/** How often an open app syncs, besides after each record and on reconnecting. */
const SYNC_EVERY_MS = 30_000;
/** A token this close to expiring is replaced before Turso Sync uses it. */
const TOKEN_MARGIN_MS = 5 * 60_000;

/** The name of the Web Lock that gives one tab at a time the Device database. */
const DATABASE_LOCK = "velkra-device-database";

export type DeviceStatus = {
  /**
   * `local-only`: no sync server is configured, so records stay on this Device.
   * `offline`: the last attempt found no connection; `failed`: it failed otherwise.
   * `revoked`: an Administrator revoked this Device; it never syncs again.
   */
  state:
    | "starting"
    | "local-only"
    | "syncing"
    | "synced"
    | "offline"
    | "failed"
    | "revoked";
  /** Records on this Device not yet sent to the Store's database. */
  pending: number | null;
  /** When this Device last received the Store's records. */
  lastSyncedAt: Date | null;
  /**
   * The database opens in one tab at a time (OPFS allows one writer);
   * `in-another-tab` waits until that tab closes.
   */
  access: "open" | "in-another-tab";
  /** Whether the browser promised not to evict this Device's data; null until asked. */
  persistentStorage: boolean | null;
};

const changeListeners = new Set<() => void>();
const statusListeners = new Set<() => void>();
let status: DeviceStatus = {
  state: enrollment()?.revoked ? "revoked" : "starting",
  pending: null,
  lastSyncedAt: null,
  access: "open",
  persistentStorage: null,
};
let opened:
  | Promise<{ store: EventStore; database: DeviceDatabase; syncs: boolean }>
  | undefined;

/** The last call queued on the Device database. */
let databaseQueue: Promise<unknown> = Promise.resolve();

/**
 * Runs a call on the Device database once every earlier one has finished.
 * Turso's browser engine panics or freezes when a statement runs while a push
 * or pull is in flight, and the database then never answers again (#88).
 * A queued call must not call `deviceEvents`: it would wait on itself.
 */
function oneAtATime<T>(call: () => Promise<T>) {
  const result = databaseQueue.then(call);
  databaseQueue = result.catch(() => undefined);
  return result;
}

function setStatus(next: Partial<DeviceStatus>) {
  status = { ...status, ...next };
  for (const listener of statusListeners) listener();
}

function announceChange() {
  for (const listener of changeListeners) listener();
}

let token: SyncToken | null = null;

/**
 * Asks the API for a token. The API refuses a revoked Device, so asking on
 * every sync is how this Device learns it was revoked.
 */
async function renewToken() {
  const result = await requestSyncToken();
  if (result.ok) token = result.token;
  return result;
}

/** Locks this Device out for good, as the API refused it. */
function lockOutRevokedDevice() {
  markThisDeviceRevoked();
  setStatus({ state: "revoked" });
}

async function authToken() {
  if (!token || token.expiresAt.getTime() - Date.now() < TOKEN_MARGIN_MS) {
    const renewed = await renewToken();
    if (!renewed.ok) {
      if (renewed.error.kind === "DeviceRevoked") lockOutRevokedDevice();
      throw new Error(`No sync token: ${renewed.error.kind}`);
    }
    return renewed.token.token;
  }
  return token.token;
}

/** Waits for this tab's turn with the Device database, then holds it until the tab closes. */
function exclusiveAccess() {
  return new Promise<void>((granted) => {
    const hold = () => {
      setStatus({ access: "open" });
      granted();
      return new Promise<never>(() => undefined);
    };
    void navigator.locks.request(
      DATABASE_LOCK,
      { ifAvailable: true },
      (lock) => {
        if (lock) return hold();
        setStatus({ access: "in-another-tab" });
        void navigator.locks.request(DATABASE_LOCK, hold);
        return undefined;
      },
    );
  });
}

/** Asks the browser to keep this Device's data under storage pressure. */
async function keepStoragePersistent() {
  try {
    const granted =
      (await navigator.storage.persisted()) ||
      (await navigator.storage.persist());
    setStatus({ persistentStorage: granted });
  } catch {
    setStatus({ persistentStorage: false });
  }
}

function device() {
  opened ??= (async () => {
    await exclusiveAccess();
    void keepStoragePersistent();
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
  const stats = await oneAtATime(() => database.client.stats());
  setStatus({
    // Changed rows not yet pushed; Business Events are the only rows a Device
    // writes: one per record, plus one per event an anonymization erases.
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
    if (!syncs || status.state === "revoked") return;
    setStatus({ state: "syncing" });
    const renewed = await renewToken();
    if (!renewed.ok && renewed.error.kind === "DeviceRevoked") {
      // What this Device recorded before learning it was revoked still goes
      // out while its last token lasts; it receives nothing more.
      await oneAtATime(() => database.client.push()).catch((error: unknown) =>
        console.warn("Last push failed", error),
      );
      await refreshStats(database).catch(() => undefined);
      lockOutRevokedDevice();
      return;
    }
    try {
      await oneAtATime(() => database.client.push());
      if (await oneAtATime(() => database.client.pull())) {
        // A Customer anonymized elsewhere loses what this Device still holds.
        await eraseAnonymizedCustomerData({ events: deviceEvents }).catch(
          (error: unknown) =>
            console.warn("Anonymized Customer data not erased", error),
        );
        announceChange();
      }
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

/**
 * Tells subscribers of a write here, and sends it on when the Device syncs.
 * The write's caller does not wait for either.
 */
function afterWrite(database: DeviceDatabase, syncs: boolean) {
  announceChange();
  if (syncs) {
    refreshStats(database).catch(() => undefined);
    void syncNow();
  }
}

/** This Device's state, for screens to subscribe to. Reading it never opens the database. */
export const deviceStatus = {
  current: () => status,
  subscribe: (listener: () => void) => {
    statusListeners.add(listener);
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
    const stored = await oneAtATime(() => store.append(event));
    afterWrite(database, syncs);
    return stored;
  },
  async redact(id, payload) {
    const { store, database, syncs } = await device();
    await oneAtATime(() => store.redact(id, payload));
    afterWrite(database, syncs);
  },
  async ofType(type) {
    const { store } = await device();
    return oneAtATime(() => store.ofType(type));
  },
  async byId(id) {
    const { store } = await device();
    return oneAtATime(() => store.byId(id));
  },
  async all() {
    const { store } = await device();
    return oneAtATime(() => store.all());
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
