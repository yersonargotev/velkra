# Connect an agent

An AI agent such as Claude Code connects to the Store's MCP server (`$VELKRA_API_URL/mcp`) by logging in with OAuth 2.1. Its authorization page shows a single-use code, valid for 5 minutes. The Administrator types it under `Teléfonos` → `Conectar agente` on her own phone, which names the agent and the host it returns to, and confirms with her PIN, checked on the phone. The API checks she is an Administrator in the Store's events and creates an Agent Connection that acts as her for 12 hours; the page then completes the login, and the agent reads the Review List.

## Sub-features

- `agent-open` `Teléfonos` shows the section `Agentes` with the button `Conectar agente`, which opens the screen `Conectar agente`. Sellers never see `Teléfonos`, and `$VELKRA_APP_URL/conectar-agente` sends them Home.
- `agent-confirm` a valid code shows the region `Agente por conectar` with the agent's name and `Vuelve a <host of its callback>` before asking for `Tu PIN`.
- `agent-approve` the agent's code (typed as shown, or in lower case without the dash) and her PIN show the status `<client> quedó conectado. Actúa como tú hasta el <Bogota date and time>` (its `a. m.` or `p. m.` ends the sentence), 12 hours on; the authorization page then sends the agent to its callback with an authorization code.
- `agent-wrong-code` a code no page shows, or one already used or expired, stays on the code, before any PIN, with the alert `Ese código no existe, ya se usó o venció. Inicia sesión de nuevo en el agente para obtener otro.`
- `agent-wrong-pin` a wrong PIN shows `PIN incorrecto. Intenta de nuevo.` and connects nothing.
- `agent-offline` offline, `Continuar`, or her PIN once the agent is named, leaves her on the code with the alert `Sin conexión. Conectar un agente necesita internet.`
- `agent-page-ended` the authorization page, 5 minutes after it opened or once its login completed, reads `Este código ya no sirve` and `Vuelve a iniciar sesión desde el agente para obtener un código nuevo.`
- `agent-read` with the token its login exchanged, the agent calls the MCP tool `oversight_review_list` and receives the Review List's items.
- `agent-write` the agent creates and edits Products, sets Reference Prices, marks Products Serialized, and creates, edits, and deactivates Categories (`catalog_create_product`, …), each answering `{ "dryRun": false, "events": [...] }` with the events it recorded as `Marta` on the Agent Connection. With `"dryRun": true` it records nothing and answers the same events; repeating a `requestId` records nothing again and answers `"repeated": true`; a duplicate Category answers `NameTaken`. The Product it created shows on the phone's `Productos` after it syncs, with its price. It also records Stock as Marta: `stock_record_count` applies her count at once, `stock_confirm_count` and `stock_discard_count_line` settle a Seller's proposed Stock Adjustments, and `stock_adjust` records a reasoned one; the phone's Stock and its Stock Counts show each after it syncs.
- `cli-login` `velkra login --store <profile> --url $VELKRA_API_URL` opens the same authorization page; once she approves its code, the page sends the browser to `http://127.0.0.1:<port>/callback`, which reads `Listo: vuelve a la terminal.`, and the CLI prints `Logged in to <profile> (<API origin>).` Its Agent Connection is named `Velkra CLI en <computer>`.
- `cli-read` the logged-in CLI runs each back-office read as `velkra <domain> <command> --store <profile>`, answering what the same MCP tool answers; `--help` describes a command's input from its schema, a command without `--store` names the profiles, and a revoked connection says `Log in again: velkra login --store <profile>`. A write takes `--dry-run`: `velkra catalog create_category --store <profile> --name <name> --dry-run --json` prints `"dryRun": true` and its `CategoryCreated` event and records nothing.
- `agent-catalog` the same token lists every back-office read as a read-only MCP tool and each catalog and Stock write as not read-only, and `POST $VELKRA_API_URL/api/<name>` answers each with the same JSON; an invalid input answers `InputInvalid` naming the field, and no Sales, Layaways, Daily Close, Customers, Opening State, or access command exists.

## How to get to it (user POV)

- On the computer, add the MCP server to the agent and log in (`claude mcp add --transport http velkra-staging <API>/mcp`, then `/mcp`): the agent opens the authorization page in the browser.
- Or install the CLI (`npm install -g velkra`) and run `velkra login --store <profile> --url <API>`: it opens the authorization page in the browser.
- On the phone, in an Administrator's session, tap `Teléfonos` on Home, then `Conectar agente`.

## Driving it with playwright-cli

Preconditions:

- A sync server and an API that points at it, as in [Device status](./device-status.md): the API reads the Users from the Store's events, so without `SYNC_URL` it cannot approve, and the phone says `Sin conexión. Conectar un agente necesita internet.`
- Baseline from [README.md](./README.md) on that API, unlocked as `Marta`, and Home reading `Sincronizado`, so the Store holds her.
- The agent's side runs in the shell through scripts in `.claude/skills/verify-velkra/scripts/`: `agent-login` logs in as an MCP client does, `agent-call` calls as it, and `cli` runs the velkra CLI. Its authorization page opens in a second session, `-s=$VELKRA_SESSION-agent`, without a device so it is a desktop browser.

- **Agent logs in.** Start `.claude/skills/verify-velkra/scripts/agent-login` as a background task of your harness, since it waits for the callback, and keep its output file. Its first line is `authorize <URL>`: `playwright-cli -s=$VELKRA_SESSION-agent open <that URL>`. The page shows the heading `Conectar Claude Code a Velkra`, the code in `Código del agente`, and `Vence a las <Bogota time>`. Its address is now `$VELKRA_API_URL/authorize/<secret>`.
- **Open.** On the phone, click `getByRole('link', { name: 'Teléfonos' })`, then `getByRole('button', { name: 'Conectar agente' })`: the heading `Conectar agente` and the subtitle `Actúa como tú por 12 horas`.
- **Wrong code.** Fill `getByLabel('Código del agente')` with `ABCD-EFGH` and click `Continuar`: the alert above reads the wrong-code message, and no PIN is asked.
- **Confirm.** Fill the page's code and click `Continuar`: the region `Agente por conectar` reads `Claude Code` and `Vuelve a localhost`, above `Tu PIN`.
- **Wrong PIN.** Tap `1111`: `PIN incorrecto. Intenta de nuevo.` Then tap `4821`: the status reads `Claude Code quedó conectado. Actúa como tú hasta el <Bogota date and time>`, 12 hours from now. Click `Listo`: back on `Teléfonos`.
- **Page completes.** Within 3 seconds the agent session leaves for `http://localhost:<port>/callback?code=…&state=…&iss=…` and reads `Login complete: return to the terminal.` `agent-login` prints that address as `callback <URL>`, then `export VELKRA_AGENT_TOKEN=<token>`: eval that last line in each shell that calls as the agent.
- **Agent reads.** `.claude/skills/verify-velkra/scripts/agent-call oversight_review_list` prints `HTTP 200` and `{ "items": [...] }`, the same records as the phone's `Revisión`.
- **Catalog.** `agent-call --list` names every read (`reports_period`, `catalog_list_products`, …), each `(read-only)`. Over REST:
  ```sh
  .claude/skills/verify-velkra/scripts/agent-call --rest catalog_list_products '{"query":"<a word of a Product on the phone>"}'
  .claude/skills/verify-velkra/scripts/agent-call --rest reports_period '{"from":"15/12/2026","to":"2026-12-15"}'
  ```
  The first lists that Product as the phone's search finds it, by a serial of a unit in Stock or sold too; the second answers `HTTP 400` with `InputInvalid` and the field `from`. `agent-call <name> '<json>'` over MCP answers the same JSON, the refusal after `tool error`.
- **Writes.** With a fresh UUID as `<id>`:
  ```sh
  .claude/skills/verify-velkra/scripts/agent-call catalog_create_product '{"name":"Mesa del agente","referencePrice":100000,"requestId":"<id>","dryRun":true}'
  .claude/skills/verify-velkra/scripts/agent-call catalog_create_product '{"name":"Mesa del agente","referencePrice":100000,"requestId":"<id>"}'
  .claude/skills/verify-velkra/scripts/agent-call catalog_create_product '{"name":"Mesa del agente","referencePrice":100000,"requestId":"<id>"}'
  ```
  The dry run answers `"dryRun": true` and two events, `ProductCreated` (id `<id>`) and `ReferencePriceSet`, and the phone's `Productos` still lacks the Product after a sync; the second call answers the same events with `"dryRun": false`; the third adds `"repeated": true`. Within 30 seconds `Productos` lists `Mesa del agente` once, at `$ 100.000`. `agent-call catalog_create_category '{"name":"<an existing Category>"}'` answers `tool error` and `{ "error": "NameTaken" }`.
- **Stock writes.** With `<id>` the id of `Mesa del agente`: `agent-call stock_adjust '{"productId":"<id>","units":1,"reason":"Prueba"}'` answers `tool error` and `{ "error": "ProductUncounted" }`. `agent-call stock_record_count '{"lines":[{"productId":"<id>","counted":3}]}'` answers `StockCountRecorded` and `StockCountConfirmed`, and within 30 seconds the Product on the phone reads `3 en Stock`. `agent-call stock_adjust '{"productId":"<id>","units":-1,"reason":"Prueba"}'` answers `StockAdjusted`, and the Product reads `2 en Stock`. As a Seller, count it at `5` (see [Stock count](./stock-count.md)); `agent-call stock_list_counts` shows that line `proposed`, and `agent-call stock_confirm_count '{"countId":"<its id>"}'` makes the Product read `5 en Stock`. A second Seller's count discarded with `stock_discard_count_line` and a reason leaves Stock alone and shows the line `discarded`.
- **CLI.** Build it with `bun run --cwd apps/cli build`, and run it through `.claude/skills/verify-velkra/scripts/cli` (below, `cli`): it keeps the profiles under `.verify-artifacts/cli/$VELKRA_SESSION` (or `$VELKRA_CONFIG_DIR`) and puts no-op `open` and `xdg-open` first on `PATH`, so the login opens no browser of the computer's. Start `cli login --store verify --url $VELKRA_API_URL` as a background task and keep its output file: it prints the authorization page's address. `playwright-cli -s=$VELKRA_SESSION-agent goto <that address>`, approve its code on the phone as above, and the agent session reads `Listo: vuelve a la terminal.` while the output ends `Logged in to verify (…)`. Then `cli oversight review_list --store verify --json` prints the same items as `agent-call oversight_review_list`; `cli reports period --store verify --from 15/12/2026 --to 2026-12-15` exits 1 with `InputInvalid` naming `from`; `cli stock list` exits 2 naming `verify`. Revoke `Velkra CLI en …` under `Teléfonos` as in [Manage Devices](./manage-devices.md): the next command exits 1 with `connection revoked` and `Log in again: velkra login --store verify`.
- **Page ended.** `playwright-cli -s=$VELKRA_SESSION-agent goto $VELKRA_API_URL/authorize/<secret>` again: `Este código ya no sirve`. Typing that code on the phone again shows the wrong-code alert.
- **Offline.** Start another `agent-login`, go offline on the phone as in [Offline app](./offline-app.md), type its code and click `Continuar`: the offline alert. Back online, `Continuar` names the agent; offline again, tap `4821`: the offline alert, on the code step.
- **Seller.** Create a Seller under `Usuarios`, `Cambiar usuario` to them: Home has no `Teléfonos` tile, and `goto $VELKRA_APP_URL/conectar-agente` lands on Home.
- **Proof.** Snapshot and screenshot the authorization page, the phone before and after confirming, each alert, the callback address, the ended page, and save the tool's output under the run's evidence folder.

Listing and revoking Agent Connections are in [Manage Devices](./manage-devices.md) (`agents-list`, `agents-revoke`), and their records in [Activity History](./activity-history.md).

## Gotchas

- `velkra login` runs `open` (macOS) or `xdg-open` (Linux) on the authorization page, which would open the person's own browser: always run it through `scripts/cli`, never `node apps/cli/dist/velkra.js` directly, and open the printed address in the agent session.
- The page refreshes itself every 3 seconds while it waits, so a snapshot may catch it mid-load: snapshot again.
- Restarting the API on Bun forgets every login (see README's Agents section): register and log in again.
- `apps/web/e2e/agent-connection.e2e.ts` drives `agent-open` for Sellers, `agent-wrong-code`, `agent-confirm`, `agent-approve`, `agent-page-ended`, and `agent-read` on every CI build; `apps/server/test/agent-connection.test.ts` covers the API's refusals, `apps/server/test/agent-commands.test.ts` every read over MCP and REST, `apps/server/test/agent-catalog-writes.test.ts` the catalog's writes, dry runs, and request ids, and `apps/server/test/agent-stock-writes.test.ts` Stock's writes, each read back through the Stock read. The e2e's agent creates a Product with `catalog_create_product` and finds it in `Productos`.
