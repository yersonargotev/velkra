# Reverse Sales and pay Refunds

The Administrator reverses a whole Sale or some of its Sale Lines with a reason, recorded beside the Sale, never deleting it. For each line she chooses whether its units came back sellable to Stock; otherwise Stock does not move, and a separate Stock Adjustment on [Product](./product-detail.md) settles it if needed. What the reversed lines were paid shows as a pending Refund until she records it paid, all of it, from cash or one active Transfer Account; only then does the money leave the Register and enter the [Daily Close](./daily-close.md) as `Reembolsos`. A pending Refund is listed in the [Review List](./review-list.md) and counted in the Daily Close's `Para tener en cuenta`. Reversing a Sale converted from a Layaway takes the whole Sale and owes nothing: the [Layaway](./layaways.md) is Paid in full again with its Installments. A Layaway paid beyond its total, as a Product Change to a cheaper product leaves it, pays its pending Refund from its own screen the same way. Only the Administrator reverses and refunds. Everything works offline.

## Sub-features

- `sale-list` the Administrator's Home tile `Ventas` opens the heading `Ventas` with `<n> ventas` and the list `Ventas`, newest first: each Sale is a button `Venta <receipt number>` with `Recibo <number>`, its products, its Bogota time, its total, and the badges `Reversada` or `Reversada en parte` and `Reembolso pendiente`. Sellers see no tile; `/ventas` sends them Home.
- `reverse-open` on a [Sale](./sale-detail.md), the Administrator's footer button `Reversar venta` opens the heading `Reversar venta` with `Recibo <number> · <Bogota time>`. A Seller sees no button, and `/ventas/<id>/reversar` sends her back to the Sale. A Sale reversed whole has no button.
- `reverse-lines` `Elige qué se reversa` lists each line not yet reversed with its quantity, price, and serials, the switch `Reversar <name>` (on to start), and, while on, the switch `<name> vuelve al Stock` (off to start) with `Solo si volvió en buen estado para venderse. Si no, el Stock no cambia.` `Reembolso pendiente $ <n>` adds up the lines chosen. A Sale from a Layaway reads `Una venta de un separado se reversa completa`, its `Reversar` switches fixed on, and `Sin reembolso: el dinero queda en el separado, …`.
- `reverse-confirm` `Motivo de la reversión` takes the reason; `Reversar toda la venta`, `Reversar 1 producto`, or `Reversar <n> productos` records it. Without a reason the alert reads `Falta el motivo.`; with no line chosen, `Elige qué productos reversas.` Recorded, the Sale opens with the status `Venta reversada · reembolso pendiente $ <n>` (or `Venta reversada` for a Layaway's Sale).
- `reverse-shown` the Sale reads `Venta reversada` or `Venta reversada en parte`; each reversed line reads `Reversada · Volvió al Stock` or `Reversada · No volvió al Stock`; `Reversiones` lists each Sale Reversal as `Reversión · <products>`, `Motivo: <reason>`, who and when, and its Refund.
- `reverse-stock` a line returned to Stock raises its Product's Stock by its quantity, and a serialized unit's serial is back among its serials in Stock and sells again; a line not returned leaves Stock unchanged. A reversed Pending Delivery not yet handed over leaves `Entregas`.
- `refund-pay` a pending Refund reads `Reembolso pendiente: $ <n>.` with `Sale de` (`Efectivo` and each active Transfer Account) and `Registrar reembolso · $ <n>`; recorded, it reads `Reembolso pagado · $ <n> · <method> · <Bogota time>`. A Seller reads `El Administrador lo registra cuando entregue el dinero.`
- `refund-layaway` a Layaway with `Reembolso pendiente: $ <n>.` shows the region `Reembolso pendiente · $ <n>` with the same `Sale de` and `Registrar reembolso · $ <n>` for the Administrator; recorded, `Reembolsos` lists `Reembolso $ <n> · <method>`, `Abonado` drops by it, and the pending Refund is gone.
- `refund-review` each pending Refund is listed in `Revisión` as `Reembolso pendiente` with `$ <n> · regístralo cuando entregues el dinero` and `Ver venta` (`Venta reversada`) or `Ver separado` (`Separado · abonado más que su total`); it has no `Marcar revisado` and leaves the list once paid.
- `refund-close` `Cierre`'s `Para tener en cuenta` reads `Reembolsos pendientes <n> · $ <total>` with `Aún no salen de la caja: entran al cierre cuando se pagan.`; a paid Refund is listed as `Reembolsos − $ <n>` under its payment method and lowers its `Esperado`.
- `reverse-layaway-sale` reversing a Sale converted from a Layaway returns the Layaway to `Pagado` with its Installments, `Convertir en venta` again, and `Historial` reading `Venta reversada · vuelve a estar pagado` with `Motivo: <reason>`.
- `reverse-activity` the Administrator's `Actividad` lists `Venta reversada`, with the Sale it corrects and its reason, and `Reembolso pagado`.

## How to get to it (user POV)

- As the Administrator, tap `Ventas` on Home, then a Sale, then `Reversar venta`.
- Open a Sale from `Revisión`, a sold serial's search on `Productos`, or a Layaway's `Ver venta`, then `Reversar venta`.
- Tap `Ver venta` or `Ver separado` on a `Reembolso pendiente` item in `Revisión` to pay it.
- Open `$VELKRA_APP_URL/ventas` or `$VELKRA_APP_URL/ventas/<sale id>/reversar` directly.

## Driving it with playwright-cli

Preconditions: the baseline from [README.md](./README.md), unlocked as `Marta`; `Nevera Haceb` at `1500000` counted `1` in Stock and `Licuadora Oster` at `200000`, as in [Create and duplicate a Product](./record-product.md) and [Count Stock](./stock-count.md); the Transfer Account `Nequi`; the Seller `Beto` (PIN `2580`). Go offline as in [Offline app](./offline-app.md).

- **Sell.** Sell the Nevera and the Licuadora for `$ 1.700.000` in cash as in [Record a Sale](./record-sale.md). `Productos` shows the Nevera `0 en Stock`.
- **Seller.** As Beto, open the Sale's URL: no `Reversar venta`, no `Ventas` tile; `/ventas/<id>/reversar` lands on the Sale.
- **List.** As Marta, tap `Ventas`: the Sale with both products and `$ 1.700.000`. Click it.
- **Reverse.** Click `Reversar venta`. Turn off `Reversar Licuadora Oster`, turn on `Nevera Haceb vuelve al Stock`: `Reembolso pendiente $ 1.500.000`. Click `Reversar 1 producto`: `Falta el motivo.` Fill `Motivo de la reversión` with `El cliente la devolvió` and click it again: `Venta reversada · reembolso pendiente $ 1.500.000`, `Venta reversada en parte`, `Reversada · Volvió al Stock`, and `Reversiones` with the reason.
- **Stock.** `Productos` shows the Nevera `1 en Stock` again.
- **Review and close.** `Revisión` lists `Reembolso pendiente` with `$ 1.500.000 · …` and `Ver venta`, no `Marcar revisado`. `Cierre` reads `Reembolsos pendientes 1 · $ 1.500.000` and `Efectivo` has no `Reembolsos` line.
- **Pay.** From `Ver venta`, pick `Nequi` under `Sale de` and click `Registrar reembolso · $ 1.500.000`: `Reembolso pagado · $ 1.500.000 · Nequi · <time>`. `Revisión` no longer lists it; `Cierre` shows `Nequi` with `Reembolsos − $ 1.500.000` and `Reembolsos pendientes 0`.
- **Whole Sale.** Reverse the rest with `Licuadora Oster vuelve al Stock` off: `Reversar 1 producto` again; the Sale reads `Venta reversada`, `Reversada · No volvió al Stock`, and no `Reversar venta` button; `Ventas` shows `Reversada` and `Reembolso pendiente`.
- **Layaway's Sale.** Convert a Layaway paid in full as in [Layaways](./layaways.md) and reverse its Sale: the lines are fixed on, `Sin reembolso: …`, `Reversar toda la venta` reads `Venta reversada`; the Layaway reads `Pagado` with its Installments, `Convertir en venta`, and `Historial` with `Venta reversada · vuelve a estar pagado`.
- **Layaway Refund.** On a Layaway with `Reembolso pendiente: $ <n>.` after a Product Change, click `Registrar reembolso · $ <n>`: `Reembolsos` lists it and the pending note is gone.
- **Persist.** `reload` offline, unlock as Marta: the reversals, the paid Refund, and the Stock are unchanged.
- **Proof.** Snapshot and screenshot the Seller's Sale, the list, the reversal form before and after, the Sale after, Stock, the Review List item, the Daily Close before and after paying, the Layaway's reversed Sale, and the offline reload.

## Gotchas

- The Sale's `Pago` and its Sales Receipt stay as recorded: a reversal is listed beside the Sale, never changing it.
- A Refund is paid whole, from one payment method; the Daily Close counts it when it is paid, not when the Sale is reversed.
- A unit that came back damaged is not returned to Stock; Stock then stays as it is, and a Stock Adjustment on the Product corrects it if needed.
- Two phones offline may reverse the same line: the first reversal counts, Stock moves once, and one Refund is owed. Two phones offline may each pay the same Refund: both leave the Register, the Daily Close counts both, and `Revisión` lists the second as `Reembolso pagado dos veces`.
- `apps/web/e2e/reversal.e2e.ts` drives `sale-list`, `reverse-lines`, `reverse-confirm`, `reverse-shown`, `refund-review`, `refund-pay`, and `refund-close` offline on every CI build. `packages/db/test/reversals.test.ts` proves linked reversals, explicit restocking, serials sold again and serials sold twice settled, a Layaway's Sale returning it to Paid in full, Refunds pending until paid from any method, the Review List and Daily Close lines, Administrator-only commands, and offline double reversals.
