# Recover from a backup

The developer backs up the Store's database, restores it into a separate, empty database, and points the API at it, as in [README.md#backup-and-restore](../../../../README.md#backup-and-restore). A replacement Device enrolls against the restored database and recovers the Store as it was at the backup: its Users, who unlock with their own PINs, and its records. Devices enrolled before the switch stop syncing.

## Sub-features

- `restore-check` `bun run db:backup` backs up the Store's database, restores it into a new one, and `compare` finds exactly the backup's tables and Business Events there.
- `restore-replacement` a replacement Device enrolled against the restored database lists the records synced before the backup, not those after, and its Users unlock with their PINs.
- `restore-new-records` the replacement records an Expense, offline too, and it syncs into the restored database.
- `restore-old-device` a Device enrolled before the switch shows `La última sincronización falló` at its next sync, as the API mints tokens only for the restored database (Turso Cloud only; a local sync server checks no tokens).

## How to get to it (user POV)

- The developer runs the restore; the User enrolls a replacement phone on `Vincular este teléfono` and unlocks it.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md) up to the open session, before enrolling.
- A sync server for the Store and an API on it, started as in [Device status](./device-status.md). The session enrolls with a bootstrap code, creates `Marta` with PIN `4821`, and records the Expense `Agua`; the region reads `Sincronizado`.
- For `restore-old-device`: a Turso Cloud database instead, with the API started with `SYNC_URL`, `TURSO_ORGANIZATION`, `TURSO_DATABASE`, and `TURSO_API_TOKEN=$(turso auth token)`, and `SYNC_AUTH_TOKEN=$(turso db tokens create <db> -e 1d)` for every `db:backup` command.

- **Back up.** `bun run db:backup pull http://127.0.0.1:$VELKRA_SYNC_PORT .verify-artifacts/<run-id>/backup.db` prints `integrity: ok` and `UserCreated: 1`, `ExpenseRecorded: 1`. Then record the Expense `Hielo` and wait for `Sincronizado`: it is after the backup.
- **Restore.** Start a second sync server on an empty file at another port, `bun packages/db/scripts/tursodb.ts $PWD/.verify-artifacts/<run-id>/restored.db --sync-server 127.0.0.1:<port>`, as a background task. Run `bun run db:backup restore http://127.0.0.1:<port> .verify-artifacts/<run-id>/backup.db`, then `compare` with the same arguments: it prints `holds exactly the backup's tables and Business Events`. Save both outputs to the evidence folder.
- **Switch.** Stop the API (by its task id) and start it again on the same access database with `SYNC_URL=http://127.0.0.1:<port>`.
- **Replacement.** Open a second session (`-s=$VELKRA_SESSION-b`) and enroll it with a new bootstrap code (`bootstrap-code B`). It shows `¿Quién usa el teléfono?` with `Marta`; unlock with `4821`. Home lists `Agua` and not `Hielo`.
- **New records.** Record an Expense `Pan` on the replacement, offline as in [Record an Expense](./record-expense.md): the region reads `1 sin sincronizar`, and after an offline `reload` and unlock Home still lists `Pan`. Go online: the region reads `Sincronizado`. `bun run db:backup pull http://127.0.0.1:<port> <new-file>` counts `ExpenseRecorded: 2`.
- **Old Device.** On Turso Cloud, after the switch, `reload` the first session and unlock: within 30 seconds the region reads `La última sincronización falló`.
- **Proof.** Snapshot and screenshot the code before `Vincular` and the User picker after it, the replacement's first Home, the Expense form before `Pan` and Home after it, Home after the offline `reload`, and the old Device's region; keep the command outputs.

## Gotchas

- A sync server does not serve a database file it was handed: copying `backup.db` and serving it shows an empty Store. Restore writes the backup through Turso Sync into an empty database instead.
- `restore` refuses a database that already holds tables, such as the Store's own.
- `bun run test:e2e` drives `restore-check`, `restore-replacement`, and `restore-new-records` online on every CI build (`apps/web/e2e/backup-restore.e2e.ts`), with a second API on its own access database instead of a restart; the offline record and `restore-old-device` stay with this recipe.
- Scratch Turso Cloud databases for this recipe are yours to destroy afterwards (`turso db destroy <db> --yes`). Never run `turso db tokens invalidate`: it rotates the keys of the whole group, cutting every other database in it.
