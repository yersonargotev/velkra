# Daily Close

`Cierre` on Home opens the Daily Close: everything the Register received since the previous close (Sales by payment, Installments on Layaways, Refunds paid, Expenses, Cash Movements, their voids and reversals, and Supplier Payments from the Register), broken down by Bogota date, with the Opening Cash (the [Opening State](./opening-state.md)'s cash before the first close) and what cash and each Transfer Account should hold. On the Register Device, which the Administrator designates under [Manage Devices](./manage-devices.md), any User counts the cash, confirms each Transfer Account with a switch or types what it received, explains a Cash Discrepancy only when there is one, and holds the button to confirm. A confirmed close never changes; the counted cash opens the next period, and a close with a Cash Discrepancy enters the [Review List](./review-list.md). Everything works offline.

## Sub-features

- `close-open` the `Cierre` tile opens the heading `Cierre del día` with `Primer cierre` (or `Desde el cierre del <Bogota time>`), the region `Período` with one row per Bogota date (`<n> ventas $ <sales>`, `· Abonos $ <installments>` and `· Movimientos ± $ <net>` when any), `Efectivo en caja` with `Esperado`, `Apertura`, and one line per source (`Ventas`, `Abonos`, `Reembolsos`, `Gastos`, `Pagos a proveedores`, `Retiro de la dueña`, `Reversiones`, …), `Transferencias` with each active Transfer Account's sources and `Esperado`, and `Para tener en cuenta` with the number of Sales, `Descuentos dados`, and `Separados convertidos en venta` (`<n> · $ <total>` once any, with `Los pagaron sus abonos: no suman dinero a este cierre.`): a Layaway converted into a Sale adds no money and is not counted among the Sales, nor is a Product Change's Sale, whose difference paid counts under `Ventas`; and `Reembolsos pendientes <n>` (`· $ <total>` with `Aún no salen de la caja: entran al cierre cuando se pagan.` once any): a Refund leaves the Register, as `Reembolsos`, only when it is paid (see [Reverse Sales and pay Refunds](./reverse-sale.md)).
- `close-not-register` on a Device that is not the Register Device, the note reads `Solo el teléfono de caja (Teléfono <prefix>) confirma el cierre. Aquí solo ves lo esperado.`, or, before any designation, `Aún no hay teléfono de caja. …`; there is no count and no confirm button.
- `close-count` typing `Efectivo contado` shows `Cuadra exacto`, `Faltan $ <n>`, or `Sobran $ <n>` live.
- `close-accounts` the switch `Llegó lo esperado a <account>` confirms an account; with it off, `Llegó a <account>` takes what arrived and shows its difference.
- `close-explain` any difference shows `Explica la diferencia` with `Explicación de la diferencia`; with none it is absent.
- `close-hold` pressing `Mantén presionado para cerrar` while something is missing says what (`Primero cuenta el efectivo.`, `Confirma <account>.`, `Explica la diferencia.`); held for about a second it confirms, and released early nothing happens.
- `close-confirmed` the status reads `Cierre confirmado a las <Bogota time>. Ya no cambia.`, with `La diferencia quedó explicada y marcada para la Revisión del Administrador.` when there was one, and `Apertura del próximo periodo: $ <counted>`. The next open close starts from that Opening Cash, and Home's `Desde el último cierre` empties.
- `close-reminder` Home and the close show `Último cierre hace <n> días` (`Sin cierre: hay registros de hace <n> días` before the first) once a day has passed; `Nueva venta` still works.
- `close-late` a record another phone made before the last close but synced after it is listed under `<n> registro(s) llegaron después del cierre anterior` with its original Bogota date and time, and counted in this close. `Último registro recibido` names each other phone with its latest record: the Register Device always, others once this phone has listed the Store's Devices (`Otro teléfono` until then).
- `close-unsynced` with records not yet sent, or offline after a failed sync, the note reads `Este teléfono no está sincronizado. …`.
- `close-persist` the confirmed close and the new period survive a reload, offline included.

## How to get to it (user POV)

- Tap the `Cierre` tile on Home, in any User's session.
- Tap `Cerrar` on Home's `Último cierre hace <n> días` warning.
- Open `$VELKRA_APP_URL/cierre` directly.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md), unlocked as `Marta`, with the Transfer Account `Nequi` created as in [Manage Transfer Accounts and Expense Categories](./manage-accounts-and-categories.md) and a priced Product as in [Create and duplicate a Product](./record-product.md).
- `close-late` needs a second Device that syncs: a sync server and an API that points at it, as in [Device status](./device-status.md), and a second session (`-s=$VELKRA_SESSION-b`) enrolled for prefix `B`.

- **Not designated.** Click `getByRole('link', { name: 'Cierre' })`: the note reads `Aún no hay teléfono de caja. …` and there is no `Efectivo contado`.
- **Designate.** Open `Teléfonos` online and click `getByRole('button', { name: 'Usar teléfono A como caja' })`: the status reads `Teléfono A es ahora el teléfono de caja: solo él confirma el cierre.` and the row shows `Teléfono de caja`.
- **Record.** Go offline as in [Offline app](./offline-app.md). Sell the Product for its price split between `Efectivo` and `Nequi` as in [Record a Sale](./record-sale.md), and record a cash Expense as in [Record an Expense](./record-expense.md).
- **Open.** Tap `Cierre`. `Efectivo en caja` reads `Esperado` as the cash sale minus the Expense, with `Apertura $ 0` (the Opening State's cash once it is confirmed); `Transferencias` shows `Nequi` with `Ventas + $ …`.
- **Missing.** Press `Mantén presionado para cerrar` (`mousedown` then `mouseup` over it): the alert reads `Primero cuenta el efectivo.`
- **Count short.** Fill `getByLabel('Efectivo contado')` with `50000` less than expected: `Faltan $ 50.000` appears, and `Explica la diferencia` too. Click `getByRole('switch', { name: 'Llegó lo esperado a Nequi' })`: `Cuadra exacto` for Nequi. Fill `getByLabel('Explicación de la diferencia')` with `Un billete mal contado`.
- **Hold.** Hover the button, `mousedown`, wait 1.5 seconds, `mouseup`. The status reads `Cierre confirmado a las <time>. Ya no cambia. La diferencia quedó …` and `Apertura del próximo periodo: $ <counted>`.
- **Next period.** Tap `Volver al inicio`: `Desde el último cierre` reads `Aún no hay movimientos.` Reopen `Cierre`: `Desde el cierre del <time>`, `Apertura` equals the counted cash, `Nada registrado desde el último cierre.`
- **Review.** `Revisión` lists `Cierre con diferencia` with `Efectivo: faltan $ 50.000 · Un billete mal contado`; `Marcar revisado` moves it to `Revisados`.
- **Persist.** Still offline, `reload`, unlock as Marta, and reopen `Cierre`: the period still starts at the confirmed close.
- **Not the Register.** On B, open `Cierre`: the note reads `Solo el teléfono de caja (Teléfono A) confirma el cierre. …`, and no confirm button shows.
- **Late.** Put B offline and record an Expense on it. On A, confirm a close. Put B online: within 30 seconds A's `Cierre` lists `1 registro llegó después del cierre anterior` with that Expense's Bogota date and time, and `Gastos` counts it.
- **Proof.** Snapshot and screenshot the close before counting, with the live difference, the refusal, the confirmed status, the next period after the offline reload, the Review List item, B's note, and the late record.

## Gotchas

- `Último cierre hace <n> días` counts Bogota dates; to see it without waiting a day, read [the core tests](../../../../packages/db/test/daily-close.test.ts), which prove it with a fixed clock.
- A confirmed close covers exactly the records the screen showed: one that arrives while counting waits for the next close.
- Only the Register Device confirms; a revoked Register Device leaves the Store without one until the Administrator designates another.
- An Expense or Cash Movement a confirmed close covers leaves Home's list, so it can no longer be voided there; the Administrator reverses it from `Movimientos cerrados`, as in [Reverse a closed Cash Movement](./reverse-cash-movement.md), and the next close lists it as `Reversiones`.
- `bun run test:e2e` drives `close-open`, `close-count`, `close-explain`, `close-hold`, `close-confirmed`, and `close-persist` offline on every CI build (`apps/web/e2e/daily-close.e2e.ts`), on a Store of its own: a close covers every record in its Store.
- `packages/db/test/daily-close.test.ts` proves expected totals, the Register Device rule, Opening Cash, Cash Discrepancy, and, with two instances, a late record landing in the next close with its original date.
