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
- For the other sub-features: a Turso database reachable by sync (Turso Cloud, or a local `tursodb` sync server), the API restarted with `SYNC_URL` (and `TURSO_ORGANIZATION`, `TURSO_DATABASE`, `TURSO_API_TOKEN` for Turso Cloud), and Devices enrolled after that restart.

- **Local.** Snapshot Home. The region `Sincronización` contains `Sin servidor de sincronización` and `Teléfono A · Aún no se ha sincronizado`.
- **Pending.** With sync: go offline as in [Offline app](./offline-app.md), record two Expenses as in [Record an Expense](./record-expense.md). The region reads `2 sin sincronizar` and `Sin internet`.
- **Time.** Go online. Within 30 seconds the region reads `Sincronizado` and `Última sincronización:` with the current Bogota time.
- **Exchange.** In a second session enrolled with an enrollment code, record an Expense offline, then go online. After both sessions sync (30 seconds, or a reload), each Expense list shows both Expenses.
- **Proof.** Snapshot and screenshot the region before and after syncing, and both Expense lists.

## Gotchas

- `turso dev` (`bun run db:local`) answers Turso Sync with 404: it is not a sync server.
- A Device's first start with sync downloads the Store's database, so it must be online right after enrolling.
- Without a sync server, report `sync-pending`, `sync-time`, and `sync-exchange` as not reachable; the two-device exchange is also proven at the core seam in `packages/db/test/sync.test.ts`.
