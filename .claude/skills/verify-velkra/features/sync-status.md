# Sync status

Home shows, in the region `Sincronización`, the Device's receipt prefix, when it last received the Store's records, and how many of its records are not yet sent. Synced Devices exchange Business Events, so an Expense recorded offline on one appears on the other after both sync.

## Sub-features

- `sync-local` shows `Sin servidor de sincronización` and `Aún no se ha sincronizado` when the API has no `SYNC_URL`.
- `sync-pending` shows `<n> sin sincronizar` while records wait to be sent, then `Sincronizado`.
- `sync-time` shows `Última sincronización: <day>, <Bogota time>` after a sync.
- `sync-exchange` shows an Expense recorded offline on one Device in the other's Expense list after both sync.

## How to get to it (user POV)

- Open Home on an enrolled Device.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md). The baseline API has no `SYNC_URL`, so only `sync-local` is reachable.
- For the other sub-features, a sync server and an API that points at it, both started by this run as background tasks with their task ids kept for cleanup:
  - `tursodb $PWD/.verify-artifacts/<run-id>/store.db --sync-server 127.0.0.1:8091` (install `tursodb` as in the README's Enrollment and sync section). It sends permissive CORS headers, so the page can reach it.
  - The API as in Launch step 3, plus `SYNC_URL=http://127.0.0.1:8091`. Enroll Devices after it starts.

- **Local.** Snapshot Home. The region `Sincronización` contains `Sin servidor de sincronización` and `Teléfono A · Aún no se ha sincronizado`.
- **Synced.** Right after enrolling, the region reads `Sincronizado` and `Última sincronización:` with the current Bogota time.
- **Offline start.** Go offline as in [Offline app](./offline-app.md) and `reload`. Home opens, and the region adds `Sin internet`.
- **Pending.** Still offline, record an Expense as in [Record an Expense](./record-expense.md). The region reads `1 sin sincronizar`.
- **Time.** Go online. Within a few seconds (at most 30) the region reads `Sincronizado` and `Última sincronización:` with the current Bogota time.
- **Exchange.** In a second session (`-s=velkra-verify-b`) enrolled with an enrollment code, record an Expense offline too, then put both online. After both sync, each Expense list shows both Expenses.
- **First pull.** Enroll a third session with a new enrollment code. Its first Home already lists every Expense.
- **Proof.** Snapshot and screenshot the region before and after syncing, and both Expense lists.

## Gotchas

- `turso dev` (`bun run db:local`) answers Turso Sync with 404: it is not a sync server.
- Offline, the console shows `ERR_INTERNET_DISCONNECTED` for `/sync/token`. That is the sync attempt failing as expected, not a defect.
- `tursodb` locks its database file while serving, so read the Store's rows from a Device, not with a second `tursodb`.
- A Device's first start with sync downloads the Store's database, so it must be online right after enrolling.
- Without a sync server, report `sync-pending`, `sync-time`, and `sync-exchange` as not reachable; the two-device exchange is also proven at the core seam in `packages/db/test/sync.test.ts`.
