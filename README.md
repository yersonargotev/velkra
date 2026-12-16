# Velkra

Offline-first phone POS for one Store. See the [v1 spec](https://github.com/yersonargotev/velkra/issues/16), [GLOSSARY.md](./GLOSSARY.md), and the ADRs in [docs/adr](./docs/adr).

## Getting started

Requires [Bun](https://bun.sh).

```sh
bun install
bun run dev          # web app on http://localhost:3001, API on http://localhost:3000
bun run check        # format check, lint, typecheck, architecture guardrails, and bun test
bun fmt              # format the repo
bun run test:e2e     # Playwright against the production build (run `bunx playwright install chromium` in apps/web once)
```

Agents prove each change in the real app with the `verify-velkra` skill (`.claude/skills/verify-velkra`), which drives the production build with `playwright-cli`.

Environment variables are declared with defaults in each workspace's `.env.schema` ([varlock](https://varlock.dev)). Put local overrides, such as Turso Cloud credentials, in a git-ignored `.env` next to it.

## Layout

| Workspace         | Holds                                                                                                                       |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`        | The PWA: React with React Compiler, TanStack Router (SPA), Query, Form, Table, Charts, DB, and Devtools (development only). |
| `apps/server`     | The Hono API on Bun: Device enrollment and revocation (`devices`) and Turso tokens (`sync`). One folder per capability.     |
| `packages/core`   | The domains as pure TypeScript. No React, Drizzle, or Turso.                                                                |
| `packages/db`     | The Drizzle schema, migrations, and the EventStore adapter on Turso.                                                        |
| `packages/ui`     | The design system: Base UI and Tailwind, no domain logic.                                                                   |
| `packages/config` | Shared TypeScript configuration.                                                                                            |

## Local database

Each Device stores its Business Events in Turso's local database in the browser (OPFS), through `@tursodatabase/sync-wasm`. Its WebAssembly runs threads, so every page must be cross-origin isolated: the dev and preview servers send `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`, and production hosting must send them too. The root `overrides` pin `@emnapi/core` and `@emnapi/runtime` to the 1.8.1 that Turso's runtime is built against; newer versions fail to start its thread pool.

Tests of `core` commands live in `packages/db/test`, because they run against an in-memory Turso database through the real EventStore adapter, and `core` cannot import `db`.

## Enrollment and sync

Every screen but `/vincular` needs an enrolled Device and an unlocked session. The developer enrolls the Store's first Device with a single-use bootstrap code, valid for 24 hours, issued on the server:

```sh
bun run --cwd apps/server bootstrap-code A   # A is the Device's receipt prefix
```

A Device in a Store with no Users asks for the Store's first Administrator, who creates herself with a personal 4-digit PIN and then creates the other Users under **Usuarios**. Users and their PIN hashes (PBKDF2-SHA256, salted) are Business Events, so they sync to every Device, and a User unlocks offline against the hashes the Device last synced. Sessions belong to the tab, survive a reload, and lock after 10 idle minutes or with **Cambiar usuario**.

An Administrator's session then issues single-use enrollment codes, valid for 10 minutes, under **Vincular teléfono**, assigning each new Device its own receipt prefix. The API keeps Devices and code hashes in its own access database (`ACCESS_DATABASE_URL`, a local `access.db` by default). That database never syncs to Devices.

An Administrator removes a departed User under **Usuarios** and revokes a lost Device under **Teléfonos**; both take effect on each Device at its next sync, and nothing recorded before is deleted. A removal is a Business Event: once a Device syncs it, the User drops off its list and an open session of theirs locks. A revocation lives in the access database: the API refuses the Device new tokens and every other request (`DeviceRevoked`), and codes it issued stop enrolling. A Device asks for a token on every sync, so its next sync is when it learns; it then pushes what it recorded while its last token lasts and shows **Este teléfono fue desvinculado** for good. The API reuses each Turso token it mints until five minutes before it expires, so asking every sync mints no extra tokens.

With `SYNC_URL` set, Devices sync their Business Events with that Turso database: they push and pull on start, after each record, every 30 seconds, and on reconnecting, using tokens from `POST /sync/token` that last 60 minutes or less. The API mints them through the Turso Platform API with `TURSO_ORGANIZATION`, `TURSO_DATABASE`, and `TURSO_API_TOKEN`. Home shows the Device's prefix, its last sync time, and its count of records not yet sent. A Device's first start downloads the Store's database, so enrollment happens online; later starts work offline.

`turso dev` (`bun run db:local`) does not speak the Turso Sync protocol. To sync phones locally, run `tursodb`'s sync server, the engine Turso Cloud runs:

```sh
bun run db:sync                                # sync server on http://127.0.0.1:8081, data in packages/db/sync.db
SYNC_URL=http://127.0.0.1:8081 bun run dev     # Devices enrolled from now on sync through it
```

[packages/db/scripts/tursodb.ts](./packages/db/scripts/tursodb.ts) downloads `tursodb` on first use, at the version `@tursodatabase/sync-wasm` speaks, and checks its SHA-256. `bun run test:e2e` starts one too, so the two-device proof in [two-device-proof.e2e.ts](./apps/web/e2e/two-device-proof.e2e.ts) runs on every CI build: phone-sized browsers as Devices, offline and back, a Device enrolled later, a second tab, and refused persistent storage. Real Android phones and Turso Cloud tokens stay with the human proof (#23).

The local sync server checks no tokens and allows any origin. The Device database opens in one tab at a time (a Web Lock); a second tab waits and says so. Devices apply the schema migrations to their own database and Turso Sync replicates them, so the first Device creates the schema in an empty Store database; do not run `db:migrate` against the synced database.

## Formatting and linting

Bun covers the toolchain: `bun fmt` formats (Prettier style, configured in [bunfig.toml](./bunfig.toml), with sorted imports and Tailwind classes), `bun check` type checks each workspace, and `bun test` runs the tests. Bun 1.4 has no linter yet, so `bun run lint` runs [Oxlint](https://oxc.rs) with the rules in [.oxlintrc.json](./.oxlintrc.json): React, React Compiler, jsx-a11y, TanStack Router and Query, and type-aware TypeScript rules. `bun lint` reads the same file once it ships in a stable Bun.

## Architecture guardrails

`bun run lint:boundaries` runs [dependency-cruiser](./.dependency-cruiser.cjs) and fails CI when a rule from [ADR 0003](./docs/adr/0003-domain-first-hexagonal-architecture.md) is broken. `tests/architecture.test.ts` proves every rule fails on a deliberate violation.

- **Dependencies point inward**: apps → db → core, and apps → ui. `core` never imports React, Drizzle, Turso, `db`, `ui`, or an app. `ui` never imports `core` or `db`.
- **Domains keep their internals private.** A `core` domain lives in `packages/core/src/<domain>/`, named as in GLOSSARY.md, and its `index.ts` is its public interface of commands and queries. Shared modules follow the same shape: `money` holds integer Colombian pesos for every domain, and `events` holds the Business Event and the three ports (EventStore, Clock, IdGenerator). Everything else in the folder is private: other domains, apps, and tests import only the `index.ts` (`@velkra/core/<domain>` from other workspaces).
- **Web slices** live in `apps/web/src/features/<domain>/<use-case>/`; other domains and routes import a slice only through its `index.ts(x)`. Routes compose features; features never import routes. Device-side adapters live in `apps/web/src/adapters` and never import features or routes.
- **Workspaces meet through package names**, never relative paths, and there are no dependency cycles.
