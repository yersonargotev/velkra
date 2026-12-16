# Reverse a closed Cash Movement

An Expense or Cash Movement a confirmed [Daily Close](./daily-close.md) covered can no longer be voided. The Administrator reverses it with a reason from `Movimientos cerrados`: the confirmed close never changes, and the money comes back in the next Daily Close as `Reversiones`. A reversed record stays listed, marked `Reversado`, and [Reportes](./reports.md) leaves it out. Sellers cannot. Everything works offline.

## Sub-features

- `closed-list` the Administrator's Home link `Ver movimientos de cierres anteriores` opens the heading `Movimientos cerrados` (`Se reversan en el próximo cierre`) with the region `Cubiertos por cierres`: every Expense and Cash Movement a confirmed close covered, newest first, with its Bogota date and time, or `Ningún cierre cubre movimientos todavía.` A Seller sees no link, and `/movimientos` sends her Home.
- `reverse-expense` an Expense row's `Reversar` (`Reversar gasto <description>`) opens the form `Reversar gasto <description>` with `Su cierre no cambia: …`, `Motivo de la reversión`, `Cancelar`, and `Sí, reversar`; without a reason the alert reads `Falta el motivo.` Reversed, the row reads `Reversado · <reason>` and its amount is struck through.
- `reverse-movement` a closed Cash Movement's detail has `Reversar movimiento`, with the same form; reversed, the status reads `Movimiento reversado` and the note `Reversado · <reason>` with `Por <name> · <Bogota time> · devuelto en el cierre siguiente`. Before its close the detail offers only `Anular movimiento`.
- `reverse-close` the next Daily Close lists `Reversiones` under each payment method: an Expense's amount back in, a Cash Movement's undone; the period row reads `· Movimientos ± $ <net>`. The confirmed close is unchanged.
- `reverse-activity` the Administrator's `Actividad` lists `Movimiento de caja reversado` with the record it corrects and its reason.

## How to get to it (user POV)

- As the Administrator, tap `Ver movimientos de cierres anteriores` on Home, under `Desde el último cierre`.
- Open `$VELKRA_APP_URL/movimientos` directly.

## Driving it with playwright-cli

Preconditions: the baseline from [README.md](./README.md), unlocked as `Marta`, this Device the Register Device as in [Daily Close](./daily-close.md), a priced Product, and the Seller `Beto` (PIN `2580`). Go offline as in [Offline app](./offline-app.md).

- **Empty.** Click `Ver movimientos de cierres anteriores`: `Ningún cierre cubre movimientos todavía.`
- **Record and close.** Sell the Product in cash, record a `Transporte` Expense `Taxi` of `20000` in cash and a `Retiro de la dueña` of `50000` in cash. The Retiro's detail shows `Anular movimiento` and no `Reversar movimiento`. Confirm a Daily Close with the expected cash counted.
- **Expense.** Open `Movimientos cerrados`: both listed. Click `Reversar gasto Taxi`, then `Sí, reversar`: `Falta el motivo.` Fill `Motivo de la reversión` and click it again: `Reversado · <reason>`.
- **Movement.** Open the Retiro, click `Reversar movimiento`, fill the reason, and click `Sí, reversar`: `Movimiento reversado` and the note. `Volver` returns to `Movimientos cerrados`.
- **Close.** `Cierre` reads `Apertura` as the counted cash, `Reversiones + $ 70.000` under `Efectivo en caja`, and the period row `· Movimientos + $ 70.000`.
- **Reports.** `Reportes` reads `No hay gastos en este periodo.` and `No hay movimientos de caja en este periodo.`
- **Seller.** As Beto, Home has no `Ver movimientos de cierres anteriores`, `/movimientos` lands on Home, and the Retiro's detail has no `Reversar movimiento`.
- **Persist.** `reload` offline and unlock as Marta: `Movimientos cerrados` lists both as `Reversado` and `Cierre` still shows `Reversiones`.
- **Proof.** Snapshot and screenshot the empty list, the movement before its close, the confirmed close, the refusal, each reversal, the next close, and the offline reload.

## Gotchas

- A reversal is recorded once; a voided record is not reversed. Supplier Payments have neither.
- A reversal recorded on a phone other than the Register lands in the close that first sees it.
- `packages/db/test/corrections.test.ts` proves the Administrator-only rule, `NotClosedYet`, `AlreadyReversed`, the `Reversiones` lines per method, and the confirmed close unchanged; `packages/db/test/reports.test.ts` proves reversed records left out of `Reportes`.
