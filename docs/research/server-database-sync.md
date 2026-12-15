# Server database and sync engine for Velkra v1

Research date: 2026-12-15. Answers [#15](https://github.com/yersonargotev/velkra/issues/15) and revisits [Local-first data architecture for Velkra v1](local-first-architecture.md) (#11).

## Decision

**Keep PowerSync with PostgreSQL for v1.** No SQLite-family backend available today gives Velkra all three things it needs:

- a **GA** browser SQLite persistence and offline-write path;
- a **server-mediated write path** where Velkra's own code validates, deduplicates, and flags each uploaded business event;
- an operational story one developer can run with daily backups and a tested restore.

PowerSync supplies all three. Its self-hosted service became Apache-2.0 on 2026-11-03, which removes the main reason to reconsider it.

- **Turso Sync** is the only SQLite-family option with a ready-made sync engine. It now works in the browser, but it is labelled **Beta**, ships as `@tursodatabase/sync-wasm` 0.8.4 (pre-1.0), and its official docs don't document browser use. Its model is raw row replication with "last push wins" and no server-side hook: devices write straight into the authoritative database.
- **Cloudflare D1** (or a SQLite-backed Durable Object) is a solid, cheap, GA server database. But Cloudflare offers no client sync, and no maintained third-party engine targets it with GA offline writes. Choosing it means building and owning the sync protocol.

### When to reconsider

Reopen the decision if any of the following happens:

1. **PowerSync fails the two-device offline vertical proof** on the store's actual Android devices, or its terms change for the worse. The fallback is then a **SQLite-family custom event sync**: one Cloudflare Durable Object with SQLite storage (or D1) behind a Worker, plus client SQLite on OPFS with an outbox and a cursor-based pull (sketched below). This replaces RxDB as the fallback named in #11, because Velkra's write model is now explicitly append-only events, and that keeps a hand-built protocol small.
2. **Turso Sync reaches GA, with supported and documented browser persistence**, and either gains a server-side push hook or validation step, or the owner accepts that devices write directly to the authoritative database and all validation happens after the fact.
3. **PowerSync adds a SQLite, libSQL, Turso, or D1 source connector** at Beta or better. Today its sources are Postgres (GA), MongoDB (GA), MySQL (Beta), SQL Server (Beta), Azure DocumentDB (Alpha), and Convex (Experimental).
4. **Velkra moves to a native runtime** (Node/Electron/React Native). There Turso Sync's native packages and Drizzle support are further along than in the browser.

## Fixed constraints used to judge

- Android PWA (TanStack Start), with persistent on-device SQLite in the browser (OPFS or IndexedDB), working offline for days.
- Append-only, idempotent business events. Concurrent offline discrepancies are preserved and surfaced, never discarded. For example, the same serial sold on two offline Devices goes to the Administrator's Review List.
- Implementation is gated on the two-device offline vertical proof.
- Single-tenant hosting for one Store, operated by one developer, with daily backups, a tested restore, and low cost.
- Offline credential verification (the Administrator PIN is checked on the Device against credentials from the last sync) and per-Device revocation that takes effect at the next sync.

## Comparison

|                                     | PowerSync + PostgreSQL                                                                            | Turso Cloud + Turso Sync                                                                                               | Cloudflare D1 / Durable Object + custom sync                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Server DB maturity                  | Postgres: GA source                                                                               | Turso Cloud is production ready. Turso Database (Rust engine) on Cloud is an opt-in beta                               | D1 GA since 2024-04-01; SQLite-backed Durable Objects GA since 2025-04-07        |
| Sync engine maturity                | Service and JS Web SDK GA; Sync Streams GA                                                        | Turso Sync **Beta**; `sync-wasm` 0.8.4, pre-1.0                                                                        | None. Velkra builds it                                                           |
| Browser persistence                 | IndexedDB or OPFS VFSs; `vfs: 'auto'` recommended since 2.7.0                                     | OPFS through `createSyncAccessHandle` in a Worker; sync metadata in `localStorage`; the example requires COOP/COEP     | Velkra picks one (official `sqlite-wasm` `opfs-sahpool`, or wa-sqlite)           |
| Offline writes                      | Local upload queue, retried until the backend calls `complete()`                                  | Local writes, explicit `push()`/`pull()`                                                                               | Velkra's own outbox                                                              |
| Who applies writes to the server DB | **Velkra's backend** (`uploadData` connector → API)                                               | **The sync protocol** replays SQL; no server hook                                                                      | **Velkra's Worker**                                                              |
| Conflict model                      | Backend-defined; the simple default is per-field LWW                                              | "Last push wins"; client-side `transform` only                                                                         | Backend-defined                                                                  |
| Fit for "never discard"             | Yes, with insert-only event rows and a backend that flags duplicates                              | Only if every event has a unique key and duplicates are detected afterwards; natural-key rows are overwritten silently | Yes, by design                                                                   |
| Per-device revocation               | Refuse to mint the device's JWT (it expires within 60 min or less) and reject it at the write API | No per-token revocation (`invalidate` revokes all tokens); needs short-lived tokens minted by Velkra's server          | A revocation table checked on every push and pull                                |
| Data scoping per device             | Sync Streams with JWT auth parameters                                                             | Whole database replicated (partial sync is experimental and page-based, not a row filter)                              | Velkra decides                                                                   |
| Backups                             | Back up Postgres only; PowerSync storage is rebuildable                                           | PITR: 1 day Free, 10 days Developer; restore creates a **new** database                                                | D1 Time Travel: 7 days Free, 30 days Paid, restored in place; daily export to R2 |
| Low-cost configuration              | Self-host Open Edition + Postgres on one small server, or PowerSync Cloud Pro from $49/month      | Developer plan $4.99/month                                                                                             | Workers Paid $5/month                                                            |
| Vendor news                         | Service relicensed FSL → Apache-2.0 (v1.28.0, 2026-11-03)                                         | Turso is being acquired by Supabase (2026-10-02)                                                                       | —                                                                                |

## PowerSync + PostgreSQL (recommended)

**Maturity.** `@powersync/web` 2.7.2 is current on npm (modified 2026-12-12), and PowerSync's [feature status](https://docs.powersync.com/resources/feature-status) lists the JavaScript/Web SDK, React hooks, Postgres and MongoDB sources, Sync Streams, and the self-hosted Open Edition as **GA**. `@powersync/drizzle-driver` 0.8.0 (2026-07-21) is **Beta**. In TanStack integration, `@tanstack/powersync-db-collection` is **Beta** and `@powersync/tanstack-react-query` is **Alpha** ([TanStack integration](https://docs.powersync.com/client-sdks/frameworks/tanstack)). Sync Rules are being phased out in favour of Sync Streams: new Cloud instances must use Streams from 2027-03-15, and support ends 2027-12-15 ([announcement](https://releases.powersync.com/announcements/our-plan-for-phasing-out-sync-rules)). Velkra should start on Sync Streams.

**Browser storage.** [Web storage options](https://docs.powersync.com/client-sdks/reference/javascript-web-storage):

- Omitting `vfs` keeps IndexedDB (`IDBBatchAtomicVFS`) for backward compatibility. New apps are advised to use `vfs: 'auto'`, which picks an OPFS VFS when available.
- When neither OPFS nor workers are available, `'auto'` falls back to a **non-persistent in-memory database**. The app must detect this and refuse offline operation.
- VFS choices cannot be migrated between, so choose once before the vertical proof.
- Shared-worker sync is off by default on Android, so only one tab syncs at a time. That is acceptable for an installed single-window PWA.

**Write path.** Local writes enter an upload queue. Velkra's `uploadData` connector sends them to Velkra's own API, and an entry leaves the queue only after `complete()` is called. The docs state that uploads may arrive more than once and "the operations must be idempotent", and that the simple default behaves as per-field last-write-wins ([conflict handling](https://docs.powersync.com/handling-writes/handling-update-conflicts), [write-path concepts](https://docs.powersync.com/handling-writes/write-path/concepts)). Rejected writes should still be acknowledged and recorded (a dead-letter or synced-back reason table), because the queue is ordered and a stuck head blocks everything behind it. This is exactly the seam Velkra needs:

- the API inserts each event by its client UUID with `ON CONFLICT DO NOTHING`;
- it never rejects a second sale of the same serial;
- instead it writes a Review List item that syncs back to every Device.

**Auth, revocation, offline PIN.**

- Authentication uses JWTs. PowerSync's [custom auth docs](https://docs.powersync.com/configuration/auth/custom) require `exp` and recommend lifetimes of 60 minutes or less. They also say a JWT cannot be revoked once issued, and recommend short expirations. The sync service ends an open stream when the token expires.
- Per-Device revocation therefore means:
  - Velkra's token endpoint refuses a revoked Device and tells it so, so the Device can lock itself;
  - Velkra's write API also checks the Device, because "PowerSync does not authenticate or authorize writes" ([write-path concepts](https://docs.powersync.com/handling-writes/write-path/concepts)).
- Offline PIN verification is application-owned under every option. Sync a table of per-User PIN hashes (a slow KDF such as Argon2id or PBKDF2) through a Sync Stream scoped by a JWT auth parameter.

**Operations and cost.**

- [Cloud pricing](https://www.powersync.com/pricing): Free is $0 (2 GB synced per month, 500 MB hosted, 50 concurrent clients). Pro starts at $49/month.
- **The Free plan deactivates inactive instances.** The pricing page says both "1 week" and "2 weeks", and [the billing docs](https://docs.powersync.com/resources/usage-and-billing#inactive-instances) say a reactivated instance reprocesses from scratch. A store closed for a holiday week could hit this. Do not use Free in production.
- The low-cost path is the **Open Edition**:
  - It is Apache-2.0 since [v1.28.0](https://github.com/powersync-ja/powersync-service/releases/tag/v1.28.0) (2026-11-03); the repo license reads Apache-2.0. Latest stable is v1.31.1 (2026-12-07).
  - It runs as the Docker image `journeyapps/powersync-service` (pin a version tag). The minimum is about 1 vCPU and 512 MiB ([deployment architecture](https://docs.powersync.com/maintenance-ops/self-hosting/deployment-architecture)).
  - It can use Postgres (GA) for its bucket storage.
- Containers hold no local state, and sync data is recovered by re-replicating from the source database. **Only Postgres needs backup and restore drills** (daily `pg_dump` to off-site storage, plus a periodic restore into a scratch instance).
- Postgres needs `wal_level = logical` and a `powersync` publication ([source DB setup](https://docs.powersync.com/configuration/source-db/setup)).
- Caveats with hosted providers:
  - Hosted Supabase allows direct connections over IPv6 only, and PowerSync cannot use its pooler.
  - On Neon, the replication connection keeps compute from scaling to zero, so it consumes compute hours.

**What it costs Velkra.** Postgres is not SQLite. The server schema is written in Postgres SQL while the client schema is SQLite, so Drizzle carries two dialects. Running it means three components: Postgres, the PowerSync service, and the app API. The extra component is the price of a GA browser sync engine that leaves the write path under Velkra's control.

## Turso Cloud + Turso Sync

**What changed since #11.** #11 rejected Turso because its TypeScript sync package was Node-only. Today npm publishes `@tursodatabase/sync-wasm` and `@tursodatabase/database-wasm` at **0.8.4** (GitHub release "0.8.4 -- 2026-11-20", marked Latest), with `0.9.0-pre.10` on the `next` tag. The browser build stores the database in **OPFS**: the source calls `navigator.storage.getDirectory()` and `createSyncAccessHandle()` and never uses IndexedDB ([wasm-common/index.ts](https://github.com/tursodatabase/turso/blob/main/bindings/javascript/packages/wasm-common/index.ts)). The official example ([sync-wasm-vite](https://github.com/tursodatabase/turso/tree/main/examples/javascript/sync-wasm-vite)) requires COOP/COEP headers. The older `@tursodatabase/sync-browser` package stopped at prereleases. The [TypeScript reference](https://docs.turso.tech/sdk/ts/reference) still lists `@tursodatabase/sync` as native Node.js only. No docs page covers browser sync; only the example does.

**Maturity.**

- [Feature status](https://docs.turso.tech/feature-status) (updated 2026-11-29) labels **Turso Sync: Beta**, **Turso Database on Turso Cloud: Opt-in beta**, and concurrent writes on Cloud as Beta.
- The engine README says it has not reached 1.0 and recommends independent backups.
- Open issues relevant to Velkra (in the [turso repo](https://github.com/tursodatabase/turso/issues)):
  - a broken first `pull()` after a fresh `sync-wasm` bootstrap (#8366);
  - a sync pull that rewrites an identical row and trips an append-only trigger (#9376);
  - no multi-tab or SharedWorker support (#5679, #3580);
  - OPFS failures above 2 GiB (#13130).

**Write and conflict model.**

- [Conflict resolution](https://docs.turso.tech/sync/conflict-resolution) is "last push wins". On `pull()`, unpushed local changes are rolled back, remote changes are applied, and the local changes are replayed on top.
- The replay generator turns inserts into `INSERT … ON CONFLICT(pk) DO UPDATE` ([database_replay_generator.rs](https://github.com/tursodatabase/turso/blob/main/sync/engine/src/database_replay_generator.rs)). Pushes are recorded per client change ID, which makes retries exactly-once.
- Customisation is client-side only: a `transform` callback can skip or rewrite each mutation before push.
- The server runs no application logic on push. A Device's events enter the authoritative database directly, constrained only by SQLite constraints and token permissions.
- "Never discard" is achievable only by discipline:
  - every business event is an insert with a client UUID primary key;
  - no UNIQUE constraint on serials (a constraint would most likely fail the whole push batch; this is unverified);
  - a separate server process derives Review List items after the fact.
- A mistaken mutable row keyed by a natural key would be overwritten silently.

**Auth and revocation.**

- Tokens are JWTs scoped to a database or group, with table-level [fine-grained permissions](https://docs.turso.tech/sdk/authorization/fine-grained-permissions). There is **no row-level security**.
- `turso db tokens invalidate` revokes _all_ tokens for a database.
- Per-Device revocation therefore requires Velkra's own server to mint short-lived tokens through the Platform API ([create token](https://docs.turso.tech/api-reference/databases/create-token)) and stop renewing them.
- Partial sync is `partialSyncExperimental` and fetches pages lazily; it is not a per-user filter ([partial sync](https://docs.turso.tech/sync/partial)). Every Device holds the whole database, including every User's credential hashes. That is tolerable for one Store but leaves no scoping option.

**Operations and cost.**

- [Pricing](https://turso.tech/pricing): Free $0 (5 GB storage, 3 GB syncs per month, 1-day PITR) and Developer $4.99/month (10-day PITR). The listed paid prices appear to be the annual-billing rates.
- [Point-in-time recovery](https://docs.turso.tech/features/point-in-time-recovery) restores into a **new** database, so the app must switch URL and tokens. `turso db export` produces a SQLite snapshot ([export](https://docs.turso.tech/cli/db/export)).
- Self-hosting the sync server (`tursodb --sync-server`) is documented as "for development and testing" ([local sync server](https://docs.turso.tech/sync/local-sync-server)).
- Drizzle has a driver for `@tursodatabase/sync` on Node and one for `database-wasm`, but none for `sync-wasm` ([Turso Drizzle docs](https://docs.turso.tech/sdk/ts/orm/drizzle)).
- Turso announced on 2026-10-02 that it "is being acquired by Supabase". The post says the platform keeps running and the database stays open source, but it says nothing about Turso Sync or pricing ([blog](https://turso.tech/blog/turso-is-joining-supabase)).

**Verdict.** This is the most attractive SQLite-family option on cost and conceptual simplicity, but it is not ready for v1. The browser path is Beta and pre-1.0 with open bootstrap and sync bugs, and it takes away the server-side write seam Velkra uses to enforce business rules.

## Cloudflare D1 / Durable Objects

**Server side.**

- D1 is GA ([release notes](https://developers.cloudflare.com/d1/platform/release-notes/)). Limits: 10 GB per database on Paid and 500 MB on Free ([limits](https://developers.cloudflare.com/d1/platform/limits/)).
- Pricing: the Free plan allows 100k rows written per day, with a hard daily cutoff since 2026-09-01. Workers Paid starts at $5/month ([pricing](https://developers.cloudflare.com/d1/platform/pricing/)).
- D1 has no interactive transactions. `batch()` runs its statements in one transaction, and `BEGIN` is rejected ([D1 Worker API](https://developers.cloudflare.com/d1/worker-api/d1-database/)).
- [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) restores to any minute within 7 days on Free or 30 days on Paid. The restore overwrites the database in place, and clone/fork is "not yet" supported. A tested restore therefore means importing a daily `wrangler d1 export` (or REST export) into a scratch database ([import/export](https://developers.cloudflare.com/d1/best-practices/import-export-data/)). A running export blocks other queries.
- SQLite-backed Durable Objects are GA (2025-04-07). They offer synchronous `transactionSync()` and 30-day point-in-time recovery, but no built-in export command ([SQLite storage API](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/), [release notes](https://developers.cloudflare.com/durable-objects/release-notes/)).
- One Store maps naturally to one Durable Object, which serialises all writes.

**Client sync.** Cloudflare has no official client-sync or offline product. The Agents SDK state sync and PartyServer are WebSocket transports with no client-side offline persistence ([Agents state](https://developers.cloudflare.com/agents/api-reference/store-and-sync-state/)). Third-party engines that target Cloudflare:

- **PowerSync** does not support D1 or SQLite as a source.
- **LiveStore** 0.5.1 (2026-11-23) has an official Cloudflare provider (`@livestore/sync-cf`, events in Durable Object SQLite or D1) and an OPFS-only web adapter. Its event-sourced model suits Velkra, but it is not ready for v1:
  - its own [state of the project](https://github.com/livestorejs/livestore/blob/main/docs/src/content/docs/misc/state-of-the-project.md) says **beta**, "not yet ready for all production scenarios";
  - minor releases may change the client storage format, which resets and rebuilds local data;
  - merge-conflict handling "isn't implemented yet", and the auth docs are TODO;
  - by default, a backend identity mismatch **clears local storage**, which risks unsynced events after a server restore.
- **TinyBase** 10.1.0 has a Durable Object synchronizer and an OPFS persister, but resolves conflicts by last-writer-wins on a key-value/tabular store ([MergeableStore](https://tinybase.org/guides/synchronization/using-a-mergeablestore/)).
- **cr-sqlite** has had no release since v0.16.3 (2024-01-17). Treat it as unmaintained.

**Custom event sync (the fallback design).** Velkra's events are append-only and idempotent, so a small protocol suffices:

- **Client:** SQLite on OPFS, using the official `@sqlite.org/sqlite-wasm` (3.55.0-build1, 2026-12-09) `opfs-sahpool` VFS, which needs no COOP/COEP ([persistence](https://sqlite.org/wasm/doc/trunk/persistence.md)). Events go into a local outbox with client UUID, Device ID, actor, and per-Device sequence.
- **Push:** a Worker endpoint inserts each event with `ON CONFLICT(event_id) DO NOTHING`, assigns a server sequence, and appends Review List items for detected discrepancies, all in one transaction.
- **Pull:** returns events and projection rows after the client's server-sequence cursor, paged.
- **Auth:** a revocation table is checked on every push and pull, and the pull payload carries the PIN hashes.

TanStack DB pieces could cover parts of the client: `@tanstack/offline-transactions` 1.2.1 is a durable IndexedDB outbox with idempotency keys, and `@tanstack/browser-db-sqlite-persistence` gives OPFS SQLite persistence. But `@tanstack/db` itself is still `1.0.0-rc.1.8` (2026-12-10) ([offline transactions](https://github.com/TanStack/db/blob/main/docs/guides/offline-transactions.md), [SQLite persistence](https://github.com/TanStack/db/blob/main/docs/guides/sqlite-persistence.md)).

**Verdict.** This is the right SQLite-family **fallback**, and the cheapest to run ($5/month). Velkra would own checkpoints, retries, schema migrations on Devices, storage-loss recovery, and multi-tab coordination. #11 chose not to own those, and nothing has changed that outweighs PowerSync's GA status.

## Other engines

- **Zero** (`@rocicorp/zero` 1.13.0; 1.0 on 2026-03-24) supports only Postgres and states "Zero does not support offline writes" and "is not designed for long periods offline" ([offline](https://zero.rocicorp.dev/docs/offline)). **Rejected.**
- **Replicache** is in maintenance mode, and users are told to migrate to Zero ([replicache.dev](https://replicache.dev/)). **Rejected.**
- **ElectricSQL** (now electric.ax; `@electric-sql/client` 1.5.28, 2026-09-09):
  - It is a read-path sync engine for Postgres only, with no write path; offline writes are left to the app ([writes guide](https://electric.ax/docs/guides/writes)).
  - On 2026-08-11 Electric announced it is joining Databricks (via Neon), and "Electric Cloud is winding down" ([blog](https://electric.ax/blog/2026/08/11/electric-joining-databricks)).
  - **Rejected** as the primary engine.
- **Instant** announces it is sunsetting, with services until 2027-08-31 ([instantdb.com](https://www.instantdb.com/)). **Rejected.**
- **Triplit** has had no release since 2025-07-31. Treat it as dormant. **Rejected.**
- **Jazz 2** is 2.0 beta (`jazz-tools` 2.0.0-beta.10, 2026-12-14), too new for v1. **Rejected.**

## Browser storage facts that hold for every option

- On Chrome for Android, OPFS (`StorageManager.getDirectory`, `createSyncAccessHandle`) is supported from Chrome 109.
- Data in a best-effort origin is evicted whole, least-recently-used first, under storage pressure. Persistent origins are exempt ([MDN storage quotas and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)).
- Chrome grants `navigator.storage.persist()` silently when it judges a site "important", using signals such as being installed or bookmarked and engagement, and otherwise silently denies it ([web.dev persistent storage](https://web.dev/articles/persistent-storage)). No source guarantees the grant for an installed Android PWA.
- The vertical proof should therefore call `persist()`, check `persisted()`, and surface a warning when it returns false.
- Under every option, the Device is not the backup. The server database is.

## Additions to the vertical proof

On top of the seven acceptance checks in #11:

1. Assert that the chosen PowerSync VFS is persistent on the Store's Android devices: `'auto'` must not have fallen back to memory, and `navigator.storage.persisted()` must be true.
2. Revoke a Device while it is offline. When it reconnects, its token request is refused and it locks itself, and its queued events are handled by the rule the product specification sets for revoked Devices.
3. Verify an Administrator PIN offline against the hash from the last sync. Change the PIN online, then confirm a Device that has synced rejects the old PIN.
4. Restore the Postgres daily backup into a scratch instance, point a PowerSync instance at it, and confirm that a clean Device rebuilds.

## Open questions for the product specification

- What happens to events queued on a Device that is revoked while offline: accepted and flagged to the Review List, or held? This is a domain decision, not an engine decision.
- The Postgres host and the choice between self-hosted PowerSync Open Edition and PowerSync Cloud Pro are left to the hosting ticket. The constraints are logical replication, and not using the PowerSync Cloud Free plan in production.
