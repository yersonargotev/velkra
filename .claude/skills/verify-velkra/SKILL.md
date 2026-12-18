---
name: verify-velkra
description: Drive the Velkra phone PWA (apps/web) in a real browser with playwright-cli to prove a change works the way a User sees it, offline included. Use after every /implement or any change to apps/web, packages/core, packages/db, or packages/ui, and whenever asked to verify, demo, or screenshot Velkra.
---

# Verify Velkra

Velkra is an offline-first phone PWA. Its data lives in Turso's local database in the browser (OPFS), so only a real browser on the production build proves a feature: the service worker, the WebAssembly database, and reloads offline. Unit and e2e tests are not a substitute for this run.

The harness is `playwright-cli` (the `playwright-cli` skill documents every command). It was chosen over agent-browser because the repo already runs Playwright for its e2e tests, so the same engine, device profiles, and locators serve both, and it covers what this app needs: offline switching, service-worker console, time-zone emulation, ARIA snapshots, and screenshots. Scripted regressions stay in `apps/web/e2e/*.e2e.ts` (`bun run test:e2e`); this skill is for proving the change in hand, step by step, with evidence.

All commands run from the repository root. Several worktrees may verify at once, so a run never owns fixed ports: it leases a slot, and the slot's ports and browser session name are the run's. `bun run dev` uses 3001 and 3000 and CI's `test:e2e` uses 4173, 3173, and 8173, so no slot collides with them.

## Slot

Before Launch, lease a slot:

```sh
.claude/skills/verify-velkra/scripts/verify-slot acquire "#<ticket> <what you verify>"
```

It prints `export` lines: `VELKRA_SESSION`, `VELKRA_APP_PORT` and `VELKRA_APP_URL` for the app, `VELKRA_API_PORT` and `VELKRA_API_URL` for its API, `VELKRA_SYNC_PORT` for a sync server, and `VELKRA_E2E_*` for an e2e run in the same worktree. Every command in this skill and its feature map uses these names: `eval` the lines in each shell that runs one, or write the printed values in their place.

- At most `VELKRA_VERIFY_SLOTS` runs (default 3) hold a slot, about 2 to 3 GB each. While all are held, or while another is held and free memory is under `VELKRA_VERIFY_MIN_FREE` percent (default 25), `acquire` waits and shows who holds what. Exit 75 means it gave up after `VELKRA_VERIFY_WAIT` seconds (default 300): run it again.
- `verify-slot status` lists the verifications in flight. A slot whose worktree is gone, or that is older than 10 minutes with none of its ports listening, is stale and the next `acquire` reclaims it.
- Run e2e tests under a slot of their own: `verify-slot run "#<ticket> e2e" -- bun run test:e2e` leases, runs, and releases.

## Launch

1. Build against the slot's API: `VITE_SERVER_URL=$VELKRA_API_URL bun run --cwd apps/web build`. Rebuild after every source change; the preview serves `apps/web/dist` as built, and a build without the variable calls port 3000 instead.
2. Start the preview as a background task of your harness (never `nohup` or `&`), and keep its task id for cleanup:
   `bun run --cwd apps/web serve --port $VELKRA_APP_PORT --strictPort`
   It is ready when `curl -fsS -o /dev/null $VELKRA_APP_URL/` succeeds. If the port is taken, run the doctor: never drive or stop a preview this run did not start.
3. Start the API the same way, on its own access database under the run's evidence folder, and keep its task id:
   `PORT=$VELKRA_API_PORT CORS_ORIGIN=$VELKRA_APP_URL ACCESS_DATABASE_URL=file:$PWD/.verify-artifacts/<run-id>/access.db bun run --cwd apps/server src/index.ts`
   It is ready when `curl -fsS $VELKRA_API_URL/` prints `OK`. Without `SYNC_URL` it serves no sync server: Devices keep their records local.
4. Open a fresh browser session, phone-sized, with the clock in a time zone other than Bogota so Bogota times are proven, not coincidental:
   `playwright-cli -s=$VELKRA_SESSION open --device "Pixel 7" --config .claude/skills/verify-velkra/playwright-cli.json $VELKRA_APP_URL/`
   The session has an empty, in-memory profile: not enrolled, no Expenses, no service worker yet.
5. Enroll it as in [Enroll a Device](features/enroll-device.md): issue a bootstrap code with
   `ACCESS_DATABASE_URL=file:$PWD/.verify-artifacts/<run-id>/access.db bun run --silent --cwd apps/server bootstrap-code A`
   (`--silent` drops bun's `$ bun run …` echo, so the first line is the code, `XXXX-XXXX`; the line after it, on stderr, says when it expires) and redeem it on `Vincular este teléfono`. Then create the first Administrator, `Marta` with PIN `4821`, as in [Unlock a session](features/unlock-session.md).
6. Usable means the database started. Run
   `playwright-cli -s=$VELKRA_SESSION eval "() => [crossOriginIsolated, Intl.DateTimeFormat().resolvedOptions().timeZone]"`
   and require `[true, "Asia/Tokyo"]`. Then the Home snapshot shows the heading `Inicio` and the region `Desde el último cierre`.

## Doctor

`.claude/skills/verify-velkra/scripts/doctor.sh $VELKRA_APP_PORT` is read-only. It checks that a `vite preview` from this checkout owns the port, that the page is served with the COOP and COEP headers Turso needs, and that `apps/web/dist` is newer than every source file. Run it first whenever anything looks off: a blank screen, an action that never completes, or old UI after a rebuild.

## Drive

Use accessible roles and names, never refs from an old snapshot or CSS classes. A locator string works as a target:

```sh
playwright-cli -s=$VELKRA_SESSION click "getByRole('link', { name: 'Gasto' })"
playwright-cli -s=$VELKRA_SESSION fill "getByLabel('Monto del gasto')" 12000
playwright-cli -s=$VELKRA_SESSION snapshot
```

- **Offline:** load a page online first so the service worker installs, then confirm it controls the page with `eval "() => navigator.serviceWorker.controller !== null"` (must be `true`), then `network-state-set offline` and `reload`. Every recording flow must also be proven offline.
- **Persistence:** `reload` re-reads Turso's OPFS database. A record that survives a reload is stored, not just rendered.
- **Errors:** `playwright-cli -s=$VELKRA_SESSION console` lists page and service-worker messages. A Turso start-up failure shows there.

The feature map in [features/README.md](features/README.md) is the recipe for each user-facing feature. Drive every feature the change touches, through every entry point its file lists.

## Evidence

Write proof to `.verify-artifacts/<run-id>/<feature>/` (git-ignored), with `<run-id>` as `date +%Y%m%d-%H%M%S`:

- `snapshot --filename=.verify-artifacts/<run-id>/<feature>/<step>.aria.yml` for the accessible state.
- `screenshot --filename=.verify-artifacts/<run-id>/<feature>/<step>.png` for what the User sees.

Proof standards:

- Drive the real user path: taps, typing, navigation. No internal setters, no direct database writes.
- Capture the action and its result: the screen before submitting and the screen after.
- Prove the side effect with a second view: reload (offline when the feature is offline) and show the record is still there.
- Compare new or changed screens with their prototype (`docs/prototypes/`, Variant A in `venta-cierre-ui.html`). To open a prototype, serve the folder in a background task (`python3 -m http.server 4190 --bind 127.0.0.1 --directory docs/prototypes`), set the network `online`, and open `http://127.0.0.1:4190/venta-cierre-ui.html` in a `tab-new`; the browser blocks `file:` URLs.
- Report each feature as verified, failed (with the step, the expected and the observed result), or not reachable (with the unmet precondition). Never weaken a journey to make it pass.

## Cleanup

1. `playwright-cli -s=$VELKRA_SESSION close`, and the same for any extra session such as `$VELKRA_SESSION-b`. This also discards the session's OPFS data and service worker.
2. Stop the preview, the API, the sync server, and any prototype server by the task ids this run started. Never kill by process name or port.
3. `verify-slot release $VELKRA_SLOT`, also when the run failed or stopped early.
4. Keep `.verify-artifacts/`. Cleanup never deletes evidence.
