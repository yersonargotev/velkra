# Manage Devices

The Administrator's `Teléfonos` screen lists every Device enrolled in the Store, from the API, with its receipt prefix and when it was enrolled or revoked, designates the Register Device that confirms Daily Closes, and revokes a lost Device. A revoked Device loses access at its next sync: it pushes what it recorded while its last token lasts, then shows `Este teléfono fue desvinculado` for good. Records it sent before are kept. Its `Agentes` section lists the Agent Connections that may still act as her, revokes them, and opens [Connect an agent](./connect-agent.md).

## Sub-features

- `devices-open` opens `Teléfonos` from the Home tile, for Administrators only, and lists `Teléfono <prefix>`, marking `Este teléfono`.
- `devices-offline` offline, shows the alert `Sin conexión. Ver y desvincular teléfonos necesita internet.` and a `Reintentar` button.
- `devices-register` `Usar como caja` (`Usar teléfono <prefix> como caja`) on any Device not revoked designates it the Register Device: the status reads `Teléfono <prefix> es ahora el teléfono de caja: solo él confirma el cierre.` and its row shows `Teléfono de caja`, with no `Usar como caja`. See [Daily Close](./daily-close.md).
- `devices-revoke` asks before revoking another Device, then lists it as `Desvinculado · <Bogota time>`. This Device has no `Desvincular` button. Listing records each revocation the Store does not know yet as a Business Event, so every Device can flag what a revoked Device recorded afterwards.
- `devices-agents` the section `Agentes` explains that an agent works as her for 12 hours once she approves its code, and its `Conectar agente` button opens [Connect an agent](./connect-agent.md).
- `agents-list` the list `Agentes conectados` shows each Agent Connection not revoked or ended, apart from the phones: its client's name, `Aprobado · <Bogota time>`, `Termina · <Bogota time>` 12 hours later, and `Revocar` (`Revocar <client>`). With none it reads `Ningún agente conectado.` Offline, the list's alert covers it.
- `agents-revoke` `Revocar <client>` asks first (`<client> deja de actuar como tú en su próxima llamada…`), then `Sí, revocar` shows the status `<client> revocado: ya no actúa como tú.` and the row leaves the list. The agent's next MCP call answers `401` with `"error": "AgentConnectionRevoked"` and a message starting `connection revoked`; its refresh answers `invalid_grant`.
- `device-revoked` the revoked Device, at its next sync, sends its pending records and shows `Este teléfono fue desvinculado`, also after a reload. What it recorded after the revocation is flagged in the [Review List](./review-list.md).

## How to get to it (user POV)

- Tap the `Teléfonos` tile on Home in an Administrator's session.
- Open `$VELKRA_APP_URL/telefonos` directly (Sellers land on Home).

## Driving it with playwright-cli

Preconditions:

- A sync server and an API that points at it, as in [Device status](./device-status.md); `device-revoked` needs a Device that syncs. Without `SYNC_URL`, `devices-open`, `devices-offline`, and `devices-revoke` are still reachable, but a revoked Device never syncs, so it only sees `Este teléfono fue desvinculado.` as an alert when it asks for an enrollment code.
- Baseline from [README.md](./README.md), unlocked as `Marta`, plus a second session (`-s=$VELKRA_SESSION-b`) enrolled with an enrollment code for prefix `B` and unlocked as `Marta`.

- **Open.** On A, click `getByRole('link', { name: 'Teléfonos' })`. The region `Teléfonos de la tienda` lists `Teléfono A` with `Este teléfono · Vinculado · <time>` and `Teléfono B`.
- **Register.** On A, click `getByRole('button', { name: 'Usar teléfono B como caja' })`: B's row shows `Teléfono de caja`. Click `Usar teléfono A como caja`: A's row shows it and B's has `Usar como caja` again.
- **Offline.** On A, `network-state-set offline`, go back Home and reopen `Teléfonos`: the alert reads `Sin conexión. Ver y desvincular teléfonos necesita internet.` Go online and click `Reintentar`: the list returns.
- **Pending on B.** On B, go offline as in [Offline app](./offline-app.md) and record an Expense as in [Record an Expense](./record-expense.md).
- **Revoke.** On A, click `getByRole('button', { name: 'Desvincular teléfono B' })`, read the warning, and click `Sí, desvincular`. The status reads `Teléfono B desvinculado`, and B's row reads `Desvinculado · <Bogota time>`.
- **Revoked.** On B, `network-state-set online`. Within seconds the heading `Este teléfono fue desvinculado` replaces the app. `reload`: it stays.
- **Kept.** On A, return Home: within 30 seconds the Expense B recorded offline appears in `Desde el último cierre`.
- **Agents.** Connect an agent as in [Connect an agent](./connect-agent.md) and eval its `VELKRA_AGENT_TOKEN`. Back on `Teléfonos`, `Agentes conectados` lists `Claude Code` with `Aprobado ·` and `Termina ·` 12 hours apart. Click `getByRole('button', { name: 'Revocar Claude Code' })`, read the warning, and click `Sí, revocar`: the status reads `Claude Code revocado: ya no actúa como tú.` and the list reads `Ningún agente conectado.` `.claude/skills/verify-velkra/scripts/agent-call oversight_review_list` again: `HTTP 401`, `AgentConnectionRevoked`, `connection revoked: …`.
- **Proof.** Snapshot and screenshot the list before and after revoking, the confirmation, B's revoked screen after reload, A's list with B's Expense, the agent's row before and after revoking, and the refused call.

## Gotchas

- Listing and revoking need the API; offline they fail at once rather than wait.
- Revocation cannot be undone, and the revoked phone cannot be enrolled again in the same browser storage.
- The local sync server checks no tokens, so the final push always succeeds locally; with Turso Cloud it succeeds only while the Device's last token lasts (60 minutes at most).
- `apps/web/e2e/revocation.e2e.ts` drives `devices-revoke` and `device-revoked` on every CI build; `apps/web/e2e/agent-connection.e2e.ts` drives `agents-list` and `agents-revoke`, and `apps/server/test/agent-connection.test.ts` covers token lifetimes, the 12-hour end, and refusals after revocation with a fixed clock.
- The list shows the Agent Connections active when it was fetched: one that ends while the screen is open stays until the list is fetched again, though the API already refuses it.
