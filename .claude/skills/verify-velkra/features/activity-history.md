# Activity History

The Administrator's `Actividad` screen lists every Business Event the Device holds, newest first: its kind, who recorded it, on which Device, its Device time, and when the Store's database acknowledged it. A correction shows its reason, and an Authorization its authorizer and reason. Filters by person, kind, and Bogota date work offline. Sellers never see it.

## Sub-features

- `activity-open` opens `Actividad` from the Home tile, for Administrators only.
- `activity-row` shows, for each record, its kind (`Gasto registrado`, `Usuario creado`, `Cliente registrado`…), `<User> · Teléfono <prefix>` (`<User> · Agente <client>` for a record an Agent Connection made), `Registrado: <Bogota day and time>`, and `Sincronizado: <Bogota day and time>` or `Sincronización sin confirmar`.
- `activity-arrival` turns `Sincronización sin confirmar` into `Sincronizado: <time>` once the Device syncs with a Store that stamps arrivals.
- `activity-filter` narrows the list by `Persona`, `Tipo`, and `Fecha`, together, offline too; `Quitar filtros` shows everything again.
- `activity-corrections` shows `Corrige: <corrected record's kind>, <its time> · Motivo: <reason>` and `Autorizó: <Administrator> · Motivo: <reason>`. A Seller's Sale beyond the Discount Limit ([Record a Sale](./record-sale.md)) shows as `Venta registrada` by the Seller with `Autorizó: <Administrator> · Motivo: <reason>`, and filtering by that Administrator under `Persona` keeps it. Setting the Discount Limit reads `Tope de descuento fijado`. A voided Cash Movement ([Void a Cash Movement](./void-cash-movement.md)) shows as `Movimiento de caja anulado` correcting `Movimiento de caja registrado`. A discarded count line ([Review List](./review-list.md)) shows as `Ajuste de conteo descartado` correcting `Conteo de Stock registrado`, with its reason; counts and adjustments read `Conteo de Stock registrado`, `Conteo de Stock confirmado`, and `Stock ajustado`. A voided Purchase ([Return products to a Supplier and void a Purchase](./purchase-corrections.md)) shows as `Compra anulada` correcting `Compra recibida`, with its reason; a Supplier Return reads `Devolución a proveedor`.
- `activity-seller` hides the tile from Sellers and sends `/actividad` to Home.

## How to get to it (user POV)

- Tap the `Actividad` tile on Home in an Administrator's session.
- Open `$VELKRA_APP_URL/actividad` directly (Sellers land on Home).

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md), unlocked as `Marta`, with a Seller `Beto` (PIN `2580`) created as in [Manage Users](./manage-users.md).
- For `activity-arrival`, a sync server and an API that points at it, as in [Device status](./device-status.md), and the Store stamping arrivals: once the first Device has enrolled and synced, run `bun run db:stamp-arrivals http://127.0.0.1:$VELKRA_SYNC_PORT` (it prints `The Store now stamps when each Business Event reaches it.`). Without a sync server every row reads `Sincronización sin confirmar`.

- **Open.** Click `getByRole('link', { name: 'Actividad' })`. The heading `Actividad` and the region `Registros (<n>)` appear, with Marta's `Usuario creado` rows.
- **Rows.** Switch to Beto as in [Unlock a session](./unlock-session.md), record an Expense as in [Record an Expense](./record-expense.md), switch back to Marta, and reopen `Actividad`. The first row reads `Gasto registrado`, `Beto · Teléfono A`, and `Registrado:` with the current Bogota time (`TZ=America/Bogota date`), even though the browser runs in `Asia/Tokyo`.
- **Arrival.** With the stamping Store, record an Expense offline: its row reads `Sincronización sin confirmar`. Go online; within 30 seconds it reads `Sincronizado:` with the current Bogota time.
- **Filter.** Go offline as in [Offline app](./offline-app.md) and `reload`. Select `Beto` in `getByLabel('Persona')`: only Beto's rows remain. Select `Gasto registrado` in `getByLabel('Tipo')`, then fill `getByLabel('Fecha')` with tomorrow's Bogota date (`TZ=America/Bogota date -v+1d +%F`): `Ningún registro coincide con los filtros.` Fill today's date: the rows return. Click `Quitar filtros`: every row is back.
- **Agent.** With a sync server, connect an agent as in [Connect an agent](./connect-agent.md), read its id from `GET $VELKRA_API_URL/devices` (`agentConnections[0].agentConnectionId`, with the phone's `deviceSecret` from `localStorage['velkra.enrollment']` as the bearer), and record a Product in the Store as it, the way `recordAsAgent` in `apps/web/e2e/agent-connection.e2e.ts` does (agents have no write tool yet). Reopen `Actividad`: within 30 seconds a `Producto creado` row reads `Marta · Agente Claude Code`. Offline after a `reload`, it still does.
- **Seller.** Switch to Beto: Home has no `Actividad` tile, and `goto $VELKRA_APP_URL/actividad` lands on Home.
- **Proof.** Snapshot and screenshot the list, each filter's result, the arrival before and after syncing, and the Seller's Home.

## Gotchas

- A Seller's Sale beyond the Discount Limit is the screen that records an Authorization: drive it as in [Record a Sale](./record-sale.md), then check its row here. `packages/db/test/oversight.test.ts` and `packages/db/test/sales.test.ts` prove the rule.
- A Device names another Device by its receipt prefix, and an Agent Connection by its client's name, from the Store's list, fetched online on this screen or on `Teléfonos`; offline, a Device never listed reads `Teléfono sin identificar`.
- Events that reached the Store before it stamped arrivals, or on a Store without the stamp, keep `Sincronización sin confirmar` for good.
- The arrival rule (the Store's clock at the push, not the Device's) is proven by `packages/db/test/arrival.test.ts`.
