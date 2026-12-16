# Layaways

A Layaway (a "separado") holds agreed prices for one or more products for five months for a Customer with an identity document, without reserving Stock, while the Customer pays Installments of any amount. `Separados` on Home lists every Layaway with its Customer, products, state, balance, and hold date. `Nuevo separado` opens one: the Customer, picked from those with an identity document or recorded on the spot, and Layaway Lines found by search, each at a held price beside its Reference Price; a Seller's Discount beyond the Discount Limit is authorized in person by an Administrator, as in a Sale. A Layaway's screen shows its summary, held prices, and Installments; `Registrar abono` takes an Installment split across cash and any Transfer Accounts, with transfer evidence, and issues a numbered, non-fiscal Installment Receipt that prints at 58 mm or shares as a PDF. States Active, Expired, and Paid in full are derived; an Expired Layaway still takes Installments without restarting its hold. The Daily Close shows Installment money per payment method as `Abonos`. Everything works offline.

## Sub-features

- `layaway-list` the Home tile `Separados` opens the heading `Separados` with `Nuevo separado` and the region `Separados de la tienda`: each Layaway is a button `Separado de <customer>` with its products, `Saldo $ <balance> · hasta <dd/mm/yyyy>` (or `Pagado $ <total>`), and a badge `Activo`, `Vencido`, or `Pagado`. With none it reads `Aún no hay separados.`
- `layaway-customer` `Nuevo separado` shows `Cliente del separado` with the select `Cliente` (`Elige el cliente`, then each Customer with an identity document as `<name> · Doc. <document>`), `Solo clientes con documento de identidad.`, and `Nuevo cliente`. A Customer recorded there with a document is chosen; without one the alert reads `El separado necesita el documento de identidad del cliente: agrégalo en su ficha.` Opening with no Customer reads `Elige el cliente del separado.`
- `layaway-lines` `Buscar producto` finds Products; `Agregar` adds a line with `Precio guardado de <name>` starting at its Reference Price, a quantity stepper, `Referencia $ <price>`, and the Discount as `Descuento <n> %`. A Product without a Reference Price reads `Sin precio de referencia: no se puede separar hasta que el Administrador lo fije.` The note `El separado guarda el precio; no aparta mercancía del Stock.` shows, and Stock does not move.
- `layaway-authorization` as a Seller, a held price beyond the Discount Limit shows `Descuento <n> % · pide Autorización`; `Abrir separado` opens the Authorization sheet (`Este descuento supera el tope del <n> %`) and, once an Administrator types a reason and her PIN, opens the Layaway, whose screen reads `Descuento autorizado por <name> · <reason>`.
- `layaway-open` `Abrir separado · $ <total>` opens it: the Layaway's screen shows the status `Separado abierto · precio guardado hasta <dd/mm/yyyy>` (five months on, in Bogota) and the region `Resumen del separado` with `Activo`, `Precio guardado hasta <date>`, `Abonado $ 0 de $ <total>`, and `Saldo`; `Precios guardados` lists each line, and `Abonos` reads `Aún no hay abonos.`
- `installment-record` `Registrar abono` opens `Abono a separado` with `Valor del abono`, quick amounts (`$ 50.000`, `$ 100.000`, `$ 200.000`, `Todo el saldo`), `Forma de pago` with cash and each active Transfer Account, `Dividir el pago` (amounts auto-balance; `Monto en <method>`), and a transfer evidence photo. Typing more than the balance shows `El abono supera el saldo.`; the whole balance shows `Con este abono queda pagado por completo.`
- `installment-receipt` `Registrar abono · $ <amount>` records it: the status reads `Abono registrado · $ <amount>`, `Recibo <prefix>-<six digits> · <methods>`, and `Saldo $ <balance>` (or `Separado pagado por completo`). The region `Recibo de abono <number>` reads `VELKRA`, `Comprobante interno`, `No es factura de venta ni documento equivalente DIAN`, `Recibo de abono <number>`, the Bogota date and time, `Separado de <customer>`, each line, `Total del separado`, `ABONO`, each payment method, `Total abonado`, `Saldo`, `Precio guardado hasta <date>`, and `El separado no aparta mercancía.`. `Imprimir` prints it 58 mm wide; `PDF` shares or downloads `Recibo <number>.pdf`. The number continues the Device's Sales Receipt sequence.
- `installment-history` the Layaway's `Abonos` lists each Installment, newest first, as `Abono $ <amount>` with `Recibo <number> · <methods>`, its Bogota date and time, who took it, and the balance after it; `Recibo <number>` shows its receipt again to print or share.
- `layaway-states` `Activo` within the hold; `Vencido` after the hold date, with `Venció el <date>. Sigue recibiendo abonos; la fecha no se reinicia.` and `Registrar abono` still there; `Pagado` once the balance is zero, with `Separado pagado por completo.` and no `Registrar abono`.
- `layaway-close` the Daily Close's `Período` row reads `· Abonos $ <installments>`, and `Efectivo en caja` and each Transfer Account list `Abonos` apart from `Ventas`.
- `layaway-activity` the Administrator's `Actividad` lists `Separado abierto` and `Abono registrado`.

## How to get to it (user POV)

- Tap the `Separados` tile on Home, then `Nuevo separado` or a Layaway.
- Open `$VELKRA_APP_URL/separados` directly.

## Driving it with playwright-cli

Preconditions: the baseline from [README.md](./README.md), enrolled with prefix `A`; `Nevera Haceb` with Reference Price `1500000` as in [Create and duplicate a Product](./record-product.md); the Transfer Account `Nequi` as in [Manage Transfer Accounts and Expense Categories](./manage-accounts-and-categories.md); the Discount Limit at `5` as in [Review List](./review-list.md); the Seller `Beto` (PIN `2580`) as in [Manage Users](./manage-users.md). Go offline as in [Offline app](./offline-app.md) before switching to Beto.

- **Open the list.** As Beto, tap `Separados`: `Aún no hay separados.`
- **Lines.** Click `Nuevo separado`, search `Nevera`, click `Agregar`, and fill `getByLabel('Precio guardado de Nevera Haceb')` with `1350000`: `Descuento 10 % · pide Autorización`.
- **Customer refused.** Click `Abrir separado · $ 1.350.000`: the alert `Elige el cliente del separado.` Click `Nuevo cliente`, record `Pedro Ruiz` with no identity document: back on `Nuevo separado` with the alert about the identity document.
- **Customer.** Click `Nuevo cliente`, record `Laura Gómez`, `300 123 4567`, `Documento de identidad (opcional)` `1020304050`, consent: `Cliente` reads `Laura Gómez · Doc. 1020304050`.
- **Authorize.** Click `Abrir separado · $ 1.350.000`: the sheet `Este descuento supera el tope del 5 %`. Pick `Cliente frecuente`, type Marta's PIN: the Layaway's screen with `Separado abierto · precio guardado hasta <today + 5 months>`, `Activo`, and `Descuento autorizado por Marta · Cliente frecuente`.
- **Stock.** `Productos` shows the Nevera's Stock unchanged.
- **Installment.** Click `Registrar abono`, fill `Valor del abono` with `400000`, click `Dividir el pago`, fill `Monto en Nequi` with `150000`, attach a photo, and click `Registrar abono · $ 400.000`: `Abono registrado · $ 400.000`, `Recibo A-000001 · Efectivo + Nequi`, `Saldo $ 950.000`. Snapshot the region `Recibo de abono A-000001`.
- **Print and PDF.** As in [Sales Receipt](./sales-receipt.md): `Imprimir` lays out one page 58 mm wide; `PDF` downloads `Recibo A-000001.pdf`.
- **Sequence.** Record a Sale as in [Record a Sale](./record-sale.md): its receipt is `A-000002`.
- **Too much.** Reopen the Layaway, `Registrar abono`, fill `960000`: `El abono supera el saldo.`; clicking the button reads `El abono supera el saldo ($ 950.000).` and records nothing.
- **Paid in full.** Click `Todo el saldo` and `Registrar abono · $ 950.000`: `Separado pagado por completo`; `Ver separado` shows `Pagado` and no `Registrar abono`.
- **Daily Close.** Tap `Cierre`: `Período` reads `· Abonos $ 1.350.000`; `Efectivo en caja` lists `Abonos`, and `Nequi` lists `Abonos $ 150.000`.
- **Persist.** `reload` offline, unlock as Beto: `Separados` lists `Separado de Laura Gómez` as `Pagado`; its `Abonos` lists both Installments, and `Recibo A-000001` shows the first receipt again. Marta's `Actividad` lists `Separado abierto` and two `Abono registrado`.
- **Proof.** Snapshot and screenshot each step before and after: the lines with the Discount, the refusals, the Authorization sheet, the opened Layaway, the Installment form split, the receipt, the paid-in-full Layaway, the Daily Close, and the offline reload.

## Gotchas

- Expiry needs five months to pass: the browser clock can be set with `run-code "async page => { await page.clock.setFixedTime(new Date('2027-06-01T15:00:00Z')) }"` before opening a Layaway's screen to see `Vencido`, or read `packages/db/test/layaways.test.ts`, which proves Expired, its hold date kept, and Installments still taken.
- The hold date is the same Bogota date five months later, or that month's last day when it is shorter (31 December holds until 31 May).
- A Layaway reserves no Stock; converting it into a Sale, Renewals, Product Changes, and cancellation are later tickets.
- `apps/web/e2e/layaway.e2e.ts` drives `layaway-customer`, `layaway-lines`, `layaway-open`, `installment-record`, `installment-receipt`, and `layaway-close` offline on every CI build. `packages/db/test/layaways.test.ts` proves the Customer rule, the hold date, no Stock reserved, the Discount Limit, split Installments, the shared receipt sequence, the derived states, and the Daily Close lines.
