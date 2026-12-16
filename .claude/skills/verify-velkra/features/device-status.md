# Device status

Home shows, in the region `Sincronización`, the Device's receipt prefix, when it last received the Store's records, and how many of its records are not yet sent. Synced Devices exchange Business Events, so an Expense recorded offline on one appears on the other after both sync. The region warns when the browser refuses to keep the Device's data, and a second tab waits while another holds the Device database.

## Sub-features

- `sync-local` shows `Sin servidor de sincronización` and `Aún no se ha sincronizado` when the API has no `SYNC_URL`.
- `sync-pending` shows `<n> sin sincronizar` while records wait to be sent, then `Sincronizado`.
- `sync-time` shows `Última sincronización: <day>, <Bogota time>` after a sync.
- `sync-exchange` shows an Expense recorded offline on one Device in the other's Expense list after both sync.
- `storage-warning` shows a note in the region when `navigator.storage.persist()` is refused.
- `one-tab` covers a second tab with `Velkra está abierta en otra pestaña` until the first closes.

## How to get to it (user POV)

- Open Home on an enrolled Device.
- Open Velkra in a second tab while the first is open.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md). The baseline API has no `SYNC_URL`, so only `sync-local` is reachable.
- For the other sub-features, a sync server and an API that points at it, both started by this run as background tasks with their task ids kept for cleanup:
  - `bun packages/db/scripts/tursodb.ts $PWD/.verify-artifacts/<run-id>/store.db --sync-server 127.0.0.1:$VELKRA_SYNC_PORT` (downloads `tursodb` on first use). It sends permissive CORS headers, so the page can reach it.
  - The API as in Launch step 3, plus `SYNC_URL=http://127.0.0.1:$VELKRA_SYNC_PORT`. Enroll Devices after it starts.

- **Local.** Snapshot Home. The region `Sincronización` contains `Sin servidor de sincronización` and `Teléfono A · Aún no se ha sincronizado`.
- **Synced.** Right after enrolling, the region reads `Sincronizado` and `Última sincronización:` with the current Bogota time.
- **Offline start.** Go offline as in [Offline app](./offline-app.md) and `reload`. Home opens, and the region adds `Sin internet`.
- **Pending.** Still offline, record an Expense as in [Record an Expense](./record-expense.md). The region reads `1 sin sincronizar`.
- **Time.** Go online. Within a few seconds (at most 30) the region reads `Sincronizado` and `Última sincronización:` with the current Bogota time.
- **Exchange.** In a second session (`-s=$VELKRA_SESSION-b`) enrolled with an enrollment code and unlocked as `Marta` (its first pull brought her), record an Expense offline too, then put both online. After both sync, each Expense list shows both Expenses.
- **First pull.** Enroll a third session with a new enrollment code and unlock it as `Marta`. Its first Home already lists every Expense.
- **Storage warning.** The `$VELKRA_SESSION` session is an uninstalled site, so Chromium refuses persistent storage: `eval "() => navigator.storage.persisted()"` returns `false`, and the region shows a note starting `Este navegador puede borrar los registros`.
- **One tab.** `tab-new $VELKRA_APP_URL/`. The new tab shows the dialog `Velkra está abierta en otra pestaña`. `tab-close 0` closes the first; the remaining tab drops the dialog, asks `¿Quién usa el teléfono?` (a session belongs to its tab), and after unlocking records an Expense.
- **Proof.** Snapshot and screenshot the region before and after syncing, and both Expense lists.

## Gotchas

- `turso dev` (`bun run db:local`) answers Turso Sync with 404: it is not a sync server.
- Offline, the console shows `ERR_INTERNET_DISCONNECTED` for `/sync/token`. That is the sync attempt failing as expected, not a defect.
- `tursodb` locks its database file while serving, so read the Store's rows from a Device, not with a second `tursodb`.
- A Device's first start with sync downloads the Store's database, so it must be online right after enrolling.
- `bun run test:e2e` drives `sync-exchange`, first pull, `storage-warning`, and `one-tab` on every CI build (`apps/web/e2e/two-device-proof.e2e.ts`); this recipe is for proving a change to them by hand.
- An installed PWA on Android usually gets persistent storage, so the note is expected only in a browser tab.
- The Device database answers one call at a time, syncs included, so a record made during a sync waits for it (#88). A sync request that receives nothing for 15 seconds fails and the Device tries again at its next sync, so a network that only looks connected holds a record for about 15 seconds at most. `apps/web/e2e/sync-under-load.e2e.ts` proves records and screens during syncs on every CI build.
- `tursodb` logs `no such table: turso_sync_last_change_id` once per Device whose push first reaches a new database: the table does not exist until that push creates it. It is not a defect.
