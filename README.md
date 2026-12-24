# Velkra

Offline-first phone POS for one Store. See the [v1 spec](https://github.com/yersonargotev/velkra/issues/16), [GLOSSARY.md](./GLOSSARY.md), the ADRs in [docs/adr](./docs/adr), and the [visual language](./docs/design/visual-language.md).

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

| Workspace         | Holds                                                                                                                                                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`        | The PWA: React with React Compiler, TanStack Router (SPA), Query, Form, Table, Charts, DB, and Devtools (development only).                                                                                               |
| `apps/server`     | The Hono API on Bun: Device enrollment and revocation (`devices`), Turso tokens (`sync`), the Store's Business Events for agents (`store`), and agents' OAuth login and MCP server (`agents`). One folder per capability. |
| `apps/cli`        | The `velkra` CLI, published to npm: a thin HTTP client of the API for agents with a shell ([apps/cli/README.md](./apps/cli/README.md)).                                                                                   |
| `packages/core`   | The domains as pure TypeScript. No React, Drizzle, or Turso.                                                                                                                                                              |
| `packages/db`     | The Drizzle schema, migrations, and the EventStore adapter on Turso.                                                                                                                                                      |
| `packages/ui`     | The design system: Base UI and Tailwind, no domain logic.                                                                                                                                                                 |
| `packages/config` | Shared TypeScript configuration.                                                                                                                                                                                          |

## Local database

Each Device stores its Business Events in Turso's local database in the browser (OPFS), through `@tursodatabase/sync-wasm`. Its WebAssembly runs threads, so every page must be cross-origin isolated: the dev and preview servers send `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`, and production hosting must send them too. The root `overrides` pin `@emnapi/core` and `@emnapi/runtime` to the 1.8.1 that Turso's runtime is built against; newer versions fail to start its thread pool.

Tests of `core` commands live in `packages/db/test`, because they run against an in-memory Turso database through the real EventStore adapter, and `core` cannot import `db`.

## Enrollment and sync

Every screen but `/vincular` needs an enrolled Device and an unlocked session. The developer enrolls the Store's first Device with a single-use bootstrap code, valid for 24 hours, issued on the server:

```sh
bun run --cwd apps/server bootstrap-code A   # A is the Device's receipt prefix
```

A Device in a Store with no Users asks for the Store's first Administrator, who creates herself with a personal 4-digit PIN and then creates the other Users under **Usuarios**. Users and their PIN hashes (PBKDF2-SHA256, salted) are Business Events, so they sync to every Device, and a User unlocks offline against the hashes the Device last synced. Sessions belong to the tab, survive a reload, and lock after 10 idle minutes or with **Cambiar usuario**.

An Administrator's session then issues single-use enrollment codes, valid for 10 minutes, under **Vincular teléfono**, assigning each new Device its own receipt prefix. The API keeps Devices, Agent Connections, and code hashes in its own access database (`ACCESS_DATABASE_URL`, a local `access.db` by default). That database never syncs to Devices.

An Administrator removes a departed User under **Usuarios** and revokes a lost Device under **Teléfonos**; both take effect on each Device at its next sync, and nothing recorded before is deleted. A removal is a Business Event: once a Device syncs it, the User drops off its list and an open session of theirs locks. A revocation lives in the access database: the API refuses the Device new tokens and every other request (`DeviceRevoked`), and codes it issued stop enrolling. Once the API confirms it, the Administrator's Device also records it as a Business Event, so every Device learns of it at its next sync. What a removed User or a revoked Device records from the removal or revocation on, before its Device learns of it, is kept and flagged in the Administrator's Review List (**Revisión**), beside Expenses above her Expense threshold and Expenses a Seller voided. A Device asks for a token on every sync, so its next sync is when it learns; it then pushes what it recorded while its last token lasts and shows **Este teléfono fue desvinculado** for good. The API reuses each Turso token it mints until five minutes before it expires, so asking every sync mints no extra tokens.

With `SYNC_URL` set, Devices sync their Business Events with that Turso database: they push and pull on start, after each record, every 30 seconds, and on reconnecting, using tokens from `POST /sync/token` that last 60 minutes or less. The API mints them through the Turso Platform API with `TURSO_ORGANIZATION`, `TURSO_DATABASE`, and `TURSO_API_TOKEN`. Home shows the Device's prefix, its last sync time, and its count of records not yet sent. A Device's first start downloads the Store's database, so enrollment happens online; later starts work offline.

The API also reads and appends Business Events in that database itself, to run `packages/core` for agents ([ADR 0005](./docs/adr/0005-agents-act-through-a-server-side-write-path.md)): [store-events.ts](./apps/server/src/store/store-events.ts) opens core's EventStore on `SYNC_URL` over the database's HTTP API, one statement per request, with a token from the same issuer ([store.ts](./packages/db/src/store.ts)). An event it appends reaches every Device on its next pull, with its arrival stamped like a push's, and a Device's later push leaves it untouched ([store.test.ts](./packages/db/test/store.test.ts)). The API keeps the event log between calls: an isolate's first call reads it whole, and each later call reads only the events recorded or redacted since, then answers core's queries from the log it kept. It learns of every redaction, a phone's too, from a log of them the Store's database keeps (`bun run db:prepare-store`, below; [redactions.ts](./packages/db/src/redactions.ts)); on a Store without it, every call reads the whole log. `SYNC_AUTH_TOKEN=<token> bun run db:time-store-reads <url>` times a cold call and a warm one.

`turso dev` (`bun run db:local`) does not speak the Turso Sync protocol. To sync phones locally, run `tursodb`'s sync server, the engine Turso Cloud runs:

```sh
bun run db:sync                                # sync server on http://127.0.0.1:8081, data in packages/db/sync.db
SYNC_URL=http://127.0.0.1:8081 bun run dev     # Devices enrolled from now on sync through it
```

[packages/db/scripts/tursodb.ts](./packages/db/scripts/tursodb.ts) downloads `tursodb` on first use, at the version `@tursodatabase/sync-wasm` speaks, and checks its SHA-256. `bun run test:e2e` starts one too, so the two-device proof in [two-device-proof.e2e.ts](./apps/web/e2e/two-device-proof.e2e.ts) runs on every CI build: phone-sized browsers as Devices, offline and back, offline PIN unlock on both, a Device enrolled later, a second tab, and refused persistent storage. Revocation and the backup restore run beside it, and [arrival.test.ts](./packages/db/test/arrival.test.ts) shows the Store can stamp when each Business Event reached it ([research](./docs/research/server-arrival-time.md)). Real Android phones stay with the human proof (#23). The measurable targets run there too: [targets.e2e.ts](./apps/web/e2e/targets.e2e.ts) fills a Store of its own with 5,000 Products through `bun run db:seed-catalog <sync-url> <count>` ([packages/db/scripts/seed-catalog.ts](./packages/db/scripts/seed-catalog.ts)) and, offline with Chrome's CPU slowed to a mid-range phone's, times each search, a common Sale, and an Expense against the spec's 300 ms, 30 s, and 15 s. Its clicks are instant, so it guards the app against slow screens rather than timing a person; a person confirms the targets on the reference phone, against the staging Store (#50).

The local sync server checks no tokens and allows any origin. The Device database opens in one tab at a time (a Web Lock); a second tab waits and says so. Devices apply the schema migrations to their own database and Turso Sync replicates them, so the first Device creates the schema in an empty Store database; do not run `db:migrate` against the synced database.

## Agents

An AI agent such as Claude Code, Codex, or claude.ai works for the Administrator through the Store's remote MCP server at `<API>/mcp` ([ADR 0005](./docs/adr/0005-agents-act-through-a-server-side-write-path.md)), for example `claude mcp add --transport http velkra-staging https://velkra-api-staging.yersonargotev.workers.dev/mcp`. It logs in with OAuth 2.1 through [`@cloudflare/workers-oauth-provider`](https://github.com/cloudflare/workers-oauth-provider), with dynamic client registration (`/oauth/register`) and, on the Worker, Client ID Metadata Documents. Its authorization page shows a single-use code, valid for 5 minutes, and waits. The Administrator types it under **Teléfonos** → **Conectar agente** on her own Device and confirms with her PIN, checked on the phone against the hashes it synced, so her PIN never touches the computer. Her enrolled, unrevoked Device sends the code and her User to `POST /agent-connections`; the API checks in the Store's events that she is an Administrator and creates an **Agent Connection** in its access database, named after the agent's client, that acts as her until 12 hours after she approved it. The page then completes the login ([src/agents](./apps/server/src/agents)). Access tokens last 1 hour and the agent refreshes them on its own; every token exchange checks the Agent Connection, so no token outlives it and refreshing stops 12 hours after approval, when the agent must log in again. **Teléfonos** lists the Agent Connections that may still act, apart from phones (`GET /devices` returns them as `agentConnections`), and **Revocar** revokes one through the same `POST /devices/<id>/revoke` route. Each MCP and REST call checks its token's Agent Connection and answers a revoked or ended one with `401`, `error="invalid_token"`, and a message that starts `connection revoked` or `connection ended`. The token's resource is the API's origin, so one login reaches both.

One command catalog ([src/agents/commands](./apps/server/src/agents/commands)) defines every command agents reach: its domain and name, whether it writes, its zod input schema, and the core command or query it runs as the Administrator, with the Agent Connection as its Device. The MCP server, stateless Streamable HTTP through `@modelcontextprotocol/sdk`, lists each as a tool with that schema, and REST answers each at `POST /api/<name>` with the input as a JSON body, so names, inputs, answers, and refusals match. Names follow the domains, as `reports_period` or `catalog_list_products`. So far the catalog holds every back-office read, each marked read-only: the period and standing Reports; Products (searched as the phone's search box does), Categories, Suppliers, Transfer Accounts, and Expense Categories; Stock, Stock Counts, and counting progress; Purchases, Payables, Supplier Payments, and Supplier Advances; Expenses and Cash Movements; the Review List and Activity History. It also holds the catalog's writes, `catalog_create_product`, `catalog_edit_product` (the fields given replace the Product's own), `catalog_set_reference_price`, `catalog_set_product_serialized`, `catalog_create_category`, `catalog_edit_category`, and `catalog_deactivate_category`, each marked not read-only over MCP and the last destructive, with list forms for bulk work, `catalog_create_products`, `catalog_edit_products`, and `catalog_set_reference_prices`, which take `items`, up to 500 of the single write's inputs, and run each through it in order, each item seeing what the ones before it recorded, all or nothing: a refused item records nothing and its refusal adds `"index"`, from 0, under one dry run and one request id; and Stock's writes, `stock_record_count` (the Administrator's Stock Count, which applies at once as hers does on the phone; each line's `notedAt` defaults to now), `stock_confirm_count` and `stock_discard_count_line` (which settle the Stock Adjustments a Seller's count proposes, the discard destructive and with a reason), and `stock_adjust` (a reasoned Stock Adjustment); and purchasing's writes, `purchasing_record_purchase` (a Purchase with its unit costs, serials, Payable due date, and `payments`, each a Supplier Payment toward its Payable), `purchasing_complete_costs` (the costs of a Purchase a Seller received without them), `purchasing_record_supplier` and `purchasing_edit_supplier` (the fields given replace the Supplier's own), `purchasing_record_supplier_payment` (toward one Payable, or as a Supplier Advance without `payableId`, from the Register or outside it), `purchasing_apply_supplier_advance`, `purchasing_record_supplier_return`, and `purchasing_void_purchase` (with a reason), the last two destructive; and cash's writes, `cash_record_expense` (in an active Expense Category, paid in cash or from a Transfer Account, as `"cash"` or `{"transferAccountId"}`; one above the Expense Threshold is flagged in the Review List, as on the phone), one command per Cash Movement kind, `cash_record_worker_payment`, `cash_record_owner_withdrawal`, `cash_record_owner_contribution`, `cash_record_internal_transfer`, and `cash_record_other_income` (without an evidence photo), `cash_void_expense` and `cash_void_cash_movement` (with a reason, before the record's Daily Close), and `cash_reverse` (an Expense or Cash Movement a confirmed Daily Close covered, with a reason, given back in the next close), the voids and the reversal destructive; and oversight's writes, `oversight_set_expense_threshold` and `oversight_mark_reviewed` (marks a Review List item reviewed, its record unchanged; an item resolved by acting is refused with the command to use instead, as `SetReferencePriceInstead`, and a pending Refund, paid only on the phone, with `PayRefundInstead`). Every write runs its command against an EventStore that keeps its appends apart, numbered as the Store would number them, and stores them only once the whole command succeeds, its events in one request to the Store's database that inserts them all or none, so a Purchase whose payment is refused records nothing. Every write takes `dryRun`, which never stores them and answers the Business Events it would record, or the refusal it would get, and an optional `requestId`, a UUID the client chooses: its events take ids derived from it, the first the request id itself, so the Store's one-event-per-id rule records a retry's events once, and a retry answers the events already recorded with `"repeated": true`. A write answers `{"dryRun", "events": [...]}`; a created Product or Category's id is its first event's. Nothing of Sales, Layaways, Daily Closes, Customers, the Opening State, or access is exposed. Invalid input answers `{"error": "InputInvalid", "issues": [{"field", "message"}]}`, and a core refusal `{"error": <kind>, ...its fields}` (a refused payment of `purchasing_record_purchase` adds `"payment"`, its index from 0): a `4xx` over REST, a tool error with that JSON over MCP. Only an unreachable Store's database answers `503`, `StoreUnavailable`. `GET /api` lists the catalog: each command's name, domain, title, description, whether it writes, and the input schema its MCP tool publishes.

The `velkra` CLI ([apps/cli](./apps/cli), published to npm as [`velkra`](https://www.npmjs.com/package/velkra)) is a thin client of that REST API, for agents with a shell and for scripts. `velkra login --store <profile> --url <API>` registers it as an OAuth client, opens the authorization page, and receives the login on a `127.0.0.1` redirect, so the Administrator approves it on her phone as any agent; its Agent Connection is named `Velkra CLI en <computer>`. Each profile holds a Store's API URL and its tokens, every command names its profile with `--store`, and none is the default. Its subcommands and their `--help` come from `GET /api`: `velkra <domain> <command>` runs `<domain>_<command>` with each input field as a flag (as named or in kebab case; a number or a boolean as one, `null` as null for a field that takes it, and a list, an object, or a union with one, such as a payment's `--source`, as JSON), takes a write's dry run as `--dry-run`, prints `--json` on request, and exits `1` with the API's refusal JSON. `velkra skill` prints the Velkra skill ([apps/cli/skill/SKILL.md](./apps/cli/skill/SKILL.md)), bundled into the CLI, which teaches an agent the Store's vocabulary, its back-office workflows, and the dry run before every write; [skill.test.ts](./apps/cli/test/skill.test.ts) fails when it names a command the catalog does not hold. Its tests run its commands against the in-process API ([cli.test.ts](./apps/cli/test/cli.test.ts)). Releasing it is described in [Releasing the CLI](#releasing-the-cli).

OAuth state (registered clients, grants, and tokens, stored only as hashes) lives in each Store's KV namespace on the Worker. On Bun it lives in memory ([memory-kv.ts](./apps/server/src/agents/memory-kv.ts)), so restarting the API forgets every login. The provider imports `cloudflare:workers`, which Bun lacks: [bun-cloudflare-workers.ts](./apps/server/src/bun-cloudflare-workers.ts), preloaded by the `bunfig.toml` files, stands in for it.

## Activity History

An Administrator's **Actividad** screen lists every Business Event the Device holds, newest first: its kind, the User who recorded it, the Device, the Device time, and when the Store's database acknowledged it; a correction shows its reason (its payload's `reason`) and an Authorization its authorizer and reason. It filters by person, kind, and Bogota date, offline too, and Sellers never see it. Devices are named from the Store's list as last fetched online: a phone by its receipt prefix, an Agent Connection as **Agente** and its client's name.

The acknowledgement is the Store's own clock: a trigger on the Store's database stamps each Business Event as a push delivers it, and every Device receives the stamps on its next pull ([research](./docs/research/server-arrival-time.md), [arrivals.ts](./packages/db/src/arrivals.ts)). It is not a Device migration. Create it once on the Store's database, after the first Device has synced (the trigger needs its table), with the log of redactions the API follows; a restore copies both with the schema:

```sh
bun run db:prepare-store http://127.0.0.1:8081                                   # the local sync server
SYNC_AUTH_TOKEN=$(turso db tokens create <db> -e 1d) bun run db:prepare-store <url>  # Turso Cloud
```

Events that reached the Store before then read **Sincronización sin confirmar**.

## Customers

Any User records a Customer under **Clientes** with a name, a phone number, and Data Consent, which the Customer gives after reading the privacy text the screen shows ([privacy-notice.ts](./apps/web/src/features/customers/record-customer/privacy-notice.ts), to be replaced with the Store adviser's wording). Address and identity document are optional. Edits are change events, so each Customer shows its change history. On a Customer's request, an Administrator anonymizes them: their personal data is erased from every event on each Device as it syncs, while the Customer and their Sales remain ([ADR 0004](./docs/adr/0004-anonymization-redacts-personal-data-in-place.md)).

## Catalog

Any User creates Products under **Productos**: a name, which is all a Product needs, plus brand, reference, color, a Category and the attributes it suggests, and one photo compressed on the Device. **Duplicar** opens the same form filled in for another color or size. Edits and photo changes are change events, so each Product shows its change history. The Administrator alone sets or changes a Reference Price and overrides whether a Product is Serialized; a Product without a price stays in her **Revisión**, where she prices it inline. Under **Productos** → **Categorías** she manages Categories: their suggested attributes and whether their Products are Serialized by default. A new Product is an Uncounted Product: its Stock is unknown, never zero.

## Stock

Any User counts any subset of Products under **Contar** on Home, or **Contar ahora** on a Product. A Seller counts blind and sends the count to **Revisión**, where the Administrator confirms its proposed Stock Adjustments at once or discards a line with a reason; her own counts apply when she records them. Each line keeps the Stock recorded when it was noted, and applying it adds what moved since. An Uncounted Product gets its Stock from its first confirmed count. On a counted Product the Administrator records a reasoned Stock Adjustment (**Ajustar Stock**). Negative Stock shows in red and stays in **Revisión** until a count or an adjustment raises it. Home shows how much of the catalog is counted and suggests counting Uncounted Products that were sold or received.

A Serialized Product's units carry their serials, kept in capitals. A count records the serial of each unit or leaves it pending, and the count that sets the Product's Stock sets its known serials; a Sale takes each unit's serial, required before it confirms, and a phone refuses a serial it knows was sold. Typing part of a sold serial on **Productos** lists its Sale under **Seriales vendidos**, for a warranty claim. Two phones offline can sell one serial: both Sales stay, and **Revisión** lists the later one once as **Serial vendido dos veces**.

## Purchases

The Administrator manages Suppliers (a name, a phone, an optional NIT, and notes, with their change history) under **Compras** → **Proveedores**, and records a Purchase under **Compras** → **Recibir compra** when goods arrive: each Product's quantity and unit cost, shown beside its previous cost and Reference Price, which she may update there, a serial for each serialized unit or pending, and an optional due date for the one Payable the Purchase creates. Stock rises at once. A Product created on the spot in a Purchase starts with the Stock received; one that was never counted stays an Uncounted Product, and Home suggests counting it. A Seller receives goods from Home's **Recibir compra** with products and quantities only: Stock rises the same way, and the Purchase stays pending costs, with no Payable, in the Administrator's **Revisión** until she completes each unit cost and the Payable's due date. Costs, Payables, and the Purchases list are hidden from Sellers.

**Compras** → **Por pagar** lists the open Payables, soonest due first and undated ones last, marked overdue or due within 7 days, with what the Store owes in all and each Supplier. A Supplier Payment settles exactly one Payable, or is a Supplier Advance before the products arrive, and is paid from the Register (cash or a Transfer Account, counted in the Daily Close as **Pagos a proveedores**) or outside it, recording who paid and staying out of the close. No Payable goes below zero: what a payment brings beyond the balance, even from two phones offline, is held as that Supplier's advance, which **Aplicar anticipo** on a later Purchase applies ([payments](./packages/core/src/purchasing/payments.ts)).

A Purchase is never edited; its screen records what happens to it afterwards ([corrections](./packages/core/src/purchasing/corrections.ts)). **Devolver al proveedor** records a Supplier Return linked to it: the units sent back, a serialized one by its serial, leave Stock and lower its Payable by what they cost, never below zero; what they cost beyond the balance is money the Supplier hands back, recorded only when received, as Other Income (**Registrar otro ingreso** opens it prefilled), with no Supplier credit kept. **Anular compra** voids it with a reason: it stays listed as voided, its units not yet returned leave Stock, its Payable closes and what was paid is held as the Supplier's advance (less what returns left the Supplier owing back), no recorded Sale changes, and **Registrar de nuevo** starts a Purchase from its units not returned. A void that would take a Product's known Stock below zero is refused: a Stock Adjustment records that difference instead. Stock folds Purchases, so these commands read Stock through a `readStock` function their callers pass rather than importing the Stock domain.

## Cash Movements

Any User records an Expense under **Gasto**. The Administrator alone records the other Cash Movements under **Movimiento**: Worker Payments, Owner Withdrawals, Owner Contributions, Internal Transfers (from one payment method to another), and Other Income, each with one payment method and an optional evidence photo. Tapping one on Home opens it, and the User who recorded it voids it with a reason; the void is recorded beside it. A photo is compressed on the Device to a JPEG of at most 1280 pixels and kept as its own Business Event, so lists never load photos ([photos](./packages/core/src/photos/index.ts)).

## Sales

Any User records a Sale under **Nueva venta**: Sale Lines at agreed unit prices, paid exactly in cash and any Transfer Accounts. The Administrator sets the Store-wide Discount Limit under **Revisión**, a percentage of the Reference Price that is zero until she sets it. A Seller's line beyond it goes to payment only through the Authorization sheet: an Administrator types a reason and her PIN on the Seller's phone, checked offline against the PIN hashes the Device last synced, and the Sale records her as authorizer with the reason, which **Actividad** shows. Her own Discounts need no Authorization.

Each Sale Line, a converted Layaway's included, fixes its Product Cost when the Sale is recorded ([product-cost.ts](./packages/core/src/sales/product-cost.ts)): a serialized unit's exact Purchase cost, otherwise the weighted average of the units received with a known cost (the Opening State's unit costs give the Stock counted by then one), which Sales and Supplier Returns draw down, voided Purchases never enter, Stock Adjustments leave alone, and the next Purchase restarts once Sales take Stock to zero or below. A unit whose serial no Purchase received takes the average too. Later Purchases never change a recorded cost; the one exception is a Sale of units a Seller received without costs, filled once when the Administrator completes that Purchase. The Administrator sees each line's cost and gross Estimated Margin on the Sale, opened with **Ver costo y margen** right after it; an unknown cost reads **Desconocido**, and Sellers see neither.

## Daily Close

The Administrator designates the Register Device under **Teléfonos** with **Usar como caja**. The designation is a Business Event, so once a Device has it, only the Register Device confirms Daily Closes, offline too, by any User; a revoked Register Device leaves the Store without one until she designates another. **Cierre** on Home opens the close: everything the Register received since the previous close (Sales and their payments, Expenses, Cash Movements, their voids, and Supplier Payments from the Register), broken down by Bogota date, with the Opening Cash (the cash counted at the previous close, or the Opening State's cash before the first close, zero until she confirms it) and what cash and each Transfer Account should hold, by source. The User counts the cash and switches on each Transfer Account that received what was expected, or types what it received; a Cash Discrepancy shows live and needs an explanation only when there is one. Holding the confirm button confirms the close.

A confirmed close names the records it covers and never changes ([daily-close](./packages/core/src/daily-close/index.ts)). A record that reaches the Register Device after a close, such as a Sale a phone made offline, lands in the next close, listed as late with its original date; the close also warns when this phone has records not yet sent and shows the latest record received from each other phone. The counted cash opens the next period, and a close with a Cash Discrepancy enters **Revisión**. Home warns when the last close is a day old or more, which never blocks a Sale, and its list shows only what no close covers yet. Other Devices show what is expected, without the confirm step.

## Opening State

The Store starts using Velkra from the Opening State, which the Administrator records under **Arranque** (a card on her Home) and confirms once ([opening-state](./packages/core/src/opening-state/index.ts)): the cash in the Register, which opens the first Daily Close; the Layaways active then, each with its Customer, held prices, hold date, and what was paid before, which stays out of every close; Opening Payables (a Supplier, a balance, and an optional due date, without Purchase lines), listed under **Por pagar** as **Saldo inicial del arranque** and paid like any other; open Supplier Advances; and an optional unit cost for each Product counted so far. No Stock needs counting first: she counts what she can under **Contar**, her counts apply at once, and every Product not counted by then stays an Uncounted Product, as does each one a Layaway names that the catalog lacks, created on the fly. The screen keeps her draft on the phone until she confirms it after a summary; nothing is recorded before that, and once confirmed it shows what it brought and is corrected only through ordinary corrections.

## Reports

The Administrator's **Reportes** on Home reads every figure from the Business Events her phone holds, offline too ([reports](./packages/core/src/reports/index.ts)). She picks a period of Bogota dates (**Hoy**, **Últimos 7 días**, **Este mes**, **Mes anterior**, or **Otras fechas**), and each report shows a chart and a table, day by day for a period up to a month long and month by month beyond: Sales (total, count, and Discounts below the Reference Price), gross Estimated Margin in pesos and as a percentage of the Sales it covers, what each Product and Category sold with its margin, Expenses by category, and Cash Movements by kind, Expenses and Supplier Payments from the Register included. A Sale counts on its Bogota date, and a Sale Reversal takes the lines it undid out of it there. A Sale with a line whose Product Cost is unknown stays in Sales but out of Estimated Margin, and the report says how many were left out. Voided Expenses and Cash Movements count for nothing.

The other reports under **Reporte** show where the Store stands now, each with a chart and a table: **Por pagar** adds up open Payables per Supplier and by due date (overdue, due within seven days, later, undated); **Separados** lists Active and Expired Layaways with what each still owes, the hold ending soonest first; **Entregas pendientes** groups what waits at the Store by age (up to 7, 30, and 90 days, and older); **Stock** puts negative Stock first, then Uncounted Products, whose Stock is unknown rather than zero, then counted ones; and **Cierres pasados** lists every confirmed Daily Close with the cash expected and counted, any Cash Discrepancy, and each Transfer Account that did not match, each opening read-only. Sellers never see reports.

## Deployment

The Store runs on Cloudflare Workers, deployed with [`cf`](https://developers.cloudflare.com/cf/) (it runs on Node, not Bun; sign in once with `npx cf auth login`):

|                             | Web app          | API                  | Turso Cloud databases                           | KV namespace           |
| --------------------------- | ---------------- | -------------------- | ----------------------------------------------- | ---------------------- |
| Production, the Store's own | `velkra`         | `velkra-api`         | `velkra-store`, `velkra-access`                 | `velkra-oauth`         |
| Staging, a rehearsal Store  | `velkra-staging` | `velkra-api-staging` | `velkra-staging-store`, `velkra-staging-access` | `velkra-staging-oauth` |

Each Worker is served at `https://<name>.yersonargotev.workers.dev`, and each API's MCP server at its `/mcp`, so an agent connected to staging can never reach the Store. Staging holds sample data, such as the 5,000 Products of `bun run db:seed-catalog`, for measuring the targets and trying the printer on real phones; nothing recorded there reaches the Store, and nothing recorded on the Store can be deleted, so rehearse on staging.

```sh
bun run deploy           # the API, then the web app built against it
bun run deploy:staging   # the same, with --mode staging
```

The web app is static assets ([apps/web/cloudflare.config.ts](./apps/web/cloudflare.config.ts)); [apps/web/public/_headers](./apps/web/public/_headers) sends the cross-origin isolation headers. The API is [src/worker.ts](./apps/server/src/worker.ts), which reaches its access database and the Store's database over HTTP; development and the end-to-end tests run the same routes on Bun ([src/index.ts](./apps/server/src/index.ts)). Its settings are Worker secrets, declared in [apps/server/cloudflare.config.ts](./apps/server/cloudflare.config.ts): `CORS_ORIGIN` (the web app's origin), `ACCESS_DATABASE_URL` and `ACCESS_DATABASE_AUTH_TOKEN` (`turso db tokens create <access-db>`), `SYNC_URL` (the Store database's `https://` URL), and `TURSO_ORGANIZATION`, `TURSO_DATABASE`, and `TURSO_API_TOKEN` (`turso auth api-tokens mint velkra-api`). Each API keeps agents' OAuth state in its own KV namespace, bound as `OAUTH_KV` by id in the same file; a new Store's namespace is created once with `npx cf kv namespaces create --title <name>`, and its id goes there. A new Worker takes its secrets from a file on its first deploy, kept outside the repository and deleted afterwards; later, change one at a time:

```sh
cf deploy --secrets-file <secrets.json>   # first deploy, from apps/server (add --mode staging for staging)
cf workers secrets update <NAME> --worker velkra-api --type secret_text --text <value>
```

The bootstrap code for a Store's first Device comes from its access database:

```sh
ACCESS_DATABASE_URL=$(turso db show velkra-access --url) \
ACCESS_DATABASE_AUTH_TOKEN=$(turso db tokens create velkra-access -e 1d) \
bun run --cwd apps/server bootstrap-code A
```

## Backup and restore

The Store's database is the backup of every Device, so the [Backup workflow](./.github/workflows/backup.yml) copies it off Turso every day at 03:00 Bogota time. It downloads the database through Turso Sync with a read-only token, as a Device would, checks it, encrypts it with [age](https://age-encryption.org) for the developer's key, and keeps it as a workflow artifact for 90 days. The repository is public, so the workflow prints nothing about the Store and only the developer's private key opens a backup. `bun run db:backup` ([packages/db/scripts/backup.ts](./packages/db/scripts/backup.ts)) backs up, checks, restores, and compares; `bun run test:e2e` runs the drill's backup, restore, comparison, and replacement enrollment against local sync servers on every CI build ([backup-restore.e2e.ts](./apps/web/e2e/backup-restore.e2e.ts)).

To turn it on, once the Store's Turso database exists:

1. With age 1.4 or later, `age-keygen -o velkra-backup.key`. It prints the public key, a post-quantum `age1pq1…` one. Keep the key file's `AGE-SECRET-KEY-…` line in a password manager, never in the repository; pasting the stored copy into `age-keygen -y` must print the same public key.
2. In the repository's Actions settings, set the variables `SYNC_URL`, `TURSO_ORGANIZATION`, and `TURSO_DATABASE` to the API's values and `BACKUP_AGE_RECIPIENT` to the public key, and the secret `TURSO_API_TOKEN` to a Platform API token (`turso auth api-tokens mint velkra-backup`). Until `SYNC_URL` is set, the workflow skips.
3. Run it once with `gh workflow run backup.yml`, then restore that backup as below.

GitHub emails the developer when a scheduled run fails, and pauses schedules in a public repository after 60 days without commits: re-enable it under Actions if that happens.

To restore, into a separate database, never over the Store's:

1. Create a new, empty database and note its URL:
   ```sh
   turso db create velkra-restored-<date> --wait
   turso db show velkra-restored-<date> --url
   ```
2. Point the API at it (`SYNC_URL` and `TURSO_DATABASE`, also in the Backup workflow's variables) and restart it. A Device asks the API for a token on every sync, and the API now mints them only for the new database, so every Device enrolled before stops syncing at its next sync: its Home shows `La última sincronización falló` and its count of records not yet sent. Nothing more reaches the old database. Enroll no Device until step 5 passes, or it would create an Administrator in the empty Store.
3. Pick the backup. If the old database still answers, back it up now, since the daily backup lacks everything synced after it:
   ```sh
   SYNC_AUTH_TOKEN=$(turso db tokens create <old-db> -r -e 1d) bun run db:backup pull <old-url> store.db
   ```
   Otherwise download the latest daily backup and decrypt it:
   ```sh
   gh run download $(gh run list -w backup.yml -s success -L 1 --json databaseId -q '.[0].databaseId') -D backup
   age -d -i velkra-backup.key -o store.db "$(find backup -name store.db.age)"
   ```
4. `bun run db:backup check store.db` must print `integrity: ok`, its tables, and the Business Events it holds, by type, with the first and last Device times.
5. Write the backup into the new database and compare them:
   ```sh
   export SYNC_AUTH_TOKEN=$(turso db tokens create velkra-restored-<date> -e 1d)
   bun run db:backup restore <new-url> store.db
   bun run db:backup compare <new-url> store.db   # must print "holds exactly the backup's tables and Business Events"
   ```
   `restore` refuses a database that already holds tables.
6. Recover each phone as a replacement Device: note what its Home shows as not yet sent, which the restore does not hold, clear Velkra's site data in the browser, and enroll it with a bootstrap code (`bun run --cwd apps/server bootstrap-code <prefix>`, a prefix no Device has used), then the others with codes from an Administrator. Its first start downloads the restored Store, and Users unlock with their own PINs. Re-enter the records it had not sent, and revoke the replaced Devices under **Teléfonos**.

A backup keeps a Customer's personal data as it was that day: one made before the Customer was anonymized holds it until the backup expires ([ADR 0004](./docs/adr/0004-anonymization-redacts-personal-data-in-place.md)).

The access database (Devices, Agent Connections, and code hashes) is not backed up: it holds no Business Event, and losing it only means enrolling every phone and connecting every agent again.

## Releasing the CLI

[publish-cli.yml](./.github/workflows/publish-cli.yml) publishes `apps/cli` to npm as `velkra` whenever `main` holds a version npm does not have: to release, merge a change that raises `version` in [apps/cli/package.json](./apps/cli/package.json). It type-checks and tests the CLI, packs it with `bun pm pack` (which builds `dist/velkra.js` and rewrites the workspace versions, as `npm publish` alone would not), publishes the tarball, and tags the commit `velkra-v<version>`. A push that leaves the version alone publishes nothing; a failed publish retries on the next push to `main`, or by re-running the workflow.

It publishes through npm trusted publishing: npm trusts the workflow file `publish-cli.yml` in this repository running in the GitHub environment `npm`, so no npm token exists anywhere, and npm attaches provenance to each version. Renaming the file or the environment stops publishing until the trusted publisher on npmjs.com is changed to match. The package was set up once, by hand:

1. `velkra@0.1.0` was published from a maintainer's machine, since npm only configures a trusted publisher for a package that exists.
2. `npm trust github velkra --file publish-cli.yml --repo yersonargotev/velkra --env npm --allow-publish` created the trusted publisher. A new one expires unless it publishes within 2 days.
3. The package's Settings → Publishing access on npmjs.com requires two-factor authentication and disallows tokens.

## Formatting and linting

Bun covers the toolchain: `bun fmt` formats (Prettier style, configured in [bunfig.toml](./bunfig.toml), with sorted imports and Tailwind classes), `bun check` type checks each workspace, and `bun test` runs the tests. Bun 1.4 has no linter yet, so `bun run lint` runs [Oxlint](https://oxc.rs) with the rules in [.oxlintrc.json](./.oxlintrc.json): React, React Compiler, jsx-a11y, TanStack Router and Query, and type-aware TypeScript rules. `bun lint` reads the same file once it ships in a stable Bun.

## Architecture guardrails

`bun run lint:boundaries` runs [dependency-cruiser](./.dependency-cruiser.cjs) and fails CI when a rule from [ADR 0003](./docs/adr/0003-domain-first-hexagonal-architecture.md) is broken. `tests/architecture.test.ts` proves every rule fails on a deliberate violation.

- **Dependencies point inward**: apps → db → core, and apps → ui. `core` never imports React, Drizzle, Turso, `db`, `ui`, or an app. `ui` never imports `core` or `db`.
- **Domains keep their internals private.** A `core` domain lives in `packages/core/src/<domain>/`, named as in GLOSSARY.md, and its `index.ts` is its public interface of commands and queries. Shared modules follow the same shape: `money` holds integer Colombian pesos for every domain, `events` holds the Business Event and the three ports (EventStore, Clock, IdGenerator), `photos` keeps the photos records attach, each its own Business Event, and `receipts` numbers the Sales Receipts and Installment Receipts each Device issues in one sequence. Everything else in the folder is private: other domains, apps, and tests import only the `index.ts` (`@velkra/core/<domain>` from other workspaces).
- **Web slices** live in `apps/web/src/features/<domain>/<use-case>/`; other domains and routes import a slice only through its `index.ts(x)`. Routes compose features; features never import routes. Device-side adapters live in `apps/web/src/adapters` and never import features or routes.
- **Workspaces meet through package names**, never relative paths, and there are no dependency cycles.
