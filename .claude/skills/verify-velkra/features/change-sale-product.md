# Change a Sale's product

The Administrator replaces one Sale Line with another product, or a serialized unit with another unit of the same Product, with a reason. The replaced line is undone beside its Sale, never deleting it, and comes back to Stock only if she says it came back sellable. The new product is a Sale of its own, with its own Sales Receipt, paid first with what the replaced line was paid: the Customer pays any difference now, in cash or one active Transfer Account, and what the line was paid beyond the new Sale is a pending Refund, paid as in [Reverse Sales and pay Refunds](./reverse-sale.md). A serial sold twice is settled by changing the later Sale's unit for another. A Sale converted from a Layaway is not changed: its Layaway's lines change instead, as in [Layaways](./layaways.md). Everything works offline.

## Sub-features

- `change-open` on a [Sale](./sale-detail.md), each line not yet undone has the Administrator's button `Cambiar <name>` (`Cambiar producto`), which opens the heading `Cambiar producto` with `Recibo <number>`. A Seller sees no button, and `/ventas/<id>/cambiar/<line>` sends her back to the Sale. A Layaway's Sale has no button.
- `change-form` `Producto que sale` (`Sale de la venta`) shows the line with the switch `<name> vuelve al Stock` (off to start); `Buscar producto` finds Products and `Elegir` picks one; `Producto que entra` (`Entra a la venta`) shows it with a quantity stepper, `Precio acordado de <name>` (its Reference Price to start), and `Serial <n> de <name>` fields for a Serialized Product. `Después del cambio` reads `Pagado por lo que sale`, `Vale lo que entra`, and `El cliente paga $ <n>` with `Paga con`, `Reembolso pendiente: $ <n>. Regístralo cuando entregues el dinero.`, or `Sin diferencia que pagar.`
- `change-refuse` without a reason the alert reads `Falta el motivo.`; a serial another Sale holds reads `El serial <serial> ya se vendió.`; the same product that is not Serialized is refused.
- `change-confirm` `Motivo del cambio` and `Cambiar producto` record it: the new Sale opens with the status `Producto cambiado · el cliente pagó $ <n>`, `Producto cambiado · reembolso pendiente $ <n>`, or `Producto cambiado`, the button `Cambio de producto · Recibo <original>` with `Lo pagó primero el producto que salió: $ <credit>` and `Ver venta original`, and `Pago` and its Sales Receipt with `Del producto cambiado` (`Producto cambiado` on the receipt).
- `change-shown` the original Sale reads `Producto cambiado` (or `Venta reversada en parte` beside other lines), the line `Cambiada · Volvió al Stock` or `Cambiada · No volvió al Stock`, and `Reversiones` lists `Cambio de producto · <name> → Recibo <new>` with `Motivo: <reason>`, who and when, `Ver venta nueva`, and its Refund or `Sin reembolso: lo pagado quedó en el producto nuevo.` `Ventas` badges it `Producto cambiado`.
- `change-refund` a pending Refund is listed in `Revisión` as `Reembolso pendiente` with `Cambio de producto` and `Ver venta`, which opens the original Sale to pay it; the Daily Close counts it once paid.
- `change-stock` the line back in Stock raises its Product's Stock; the new product's Stock goes down, below zero too.
- `change-serial-twice` on a `Serial vendido dos veces` item, `Ver esta venta` and a change of the unit to a serial still in Stock settle it: the item leaves `Revisión`.
- `change-close` the Daily Close counts the difference paid under `Ventas` of its method; a change adds no Sale to the count.
- `change-activity` the Administrator's `Actividad` lists the new Sale's `Venta registrada` with `Motivo: <reason>`.

## How to get to it (user POV)

- As the Administrator, tap `Ventas` on Home, then a Sale, then `Cambiar <name>` on a line.
- From `Revisión`, `Ver esta venta` on a `Serial vendido dos veces` item, then `Cambiar <name>`.

## Driving it with playwright-cli

Preconditions: the baseline from [README.md](./README.md), unlocked as `Marta`; `Nevera Haceb` at `1500000` and `Licuadora Oster` at `200000` counted in Stock, as in [Create and duplicate a Product](./record-product.md) and [Count Stock](./stock-count.md); the Transfer Account `Nequi`; the Seller `Beto` (PIN `2580`). Go offline as in [Offline app](./offline-app.md).

- **Dearer.** Sell the Licuadora in cash. On its Sale, click `Cambiar Licuadora Oster`, turn on `Licuadora Oster vuelve al Stock`, search `nevera`, and click its result: `El cliente paga $ 1.300.000`. Click `Cambiar producto`: `Falta el motivo.` Pick `Nequi` under `Paga con`, fill `Motivo del cambio`, and click it again: the new Sale with `Producto cambiado · el cliente pagó $ 1.300.000`, `Nequi $ 1.300.000`, and `Del producto cambiado $ 200.000`. `Ver venta original`: `Cambiada · Volvió al Stock` and `Cambio de producto · Licuadora Oster → Recibo <new>`.
- **Cheaper.** Sell the Nevera in cash and change it to the Licuadora with the switch off: `Reembolso pendiente: $ 1.300.000.`; recorded, the status reads `Producto cambiado · reembolso pendiente $ 1.300.000`.
- **Refund.** `Revisión` lists `Reembolso pendiente` with `Cambio de producto`; `Cierre` reads `Reembolsos pendientes 1 · $ 1.300.000` and `Ventas 2`. From `Ver venta`, pay it from `Nequi`: `Reembolso pagado · $ 1.300.000 · Nequi · <time>`, and `Cierre` shows `Reembolsos − $ 1.300.000` under Nequi.
- **Stock.** `Productos`: the Licuadora back up by one, the Nevera unchanged by the cheaper change.
- **Seller.** As Beto, the Sale shows no `Cambiar` button, and `/ventas/<id>/cambiar/0` lands on the Sale.
- **Serial sold twice.** With sync, as in [Review List](./review-list.md), sell `Televisor LG 50` with the serial `TV-1` on A and on B offline, both counted with `TV-1` and `TV-2`. On A, `Revisión` lists `Serial vendido dos veces`; `Ver esta venta`, `Cambiar Televisor LG 50`, pick the Televisor, fill `Serial 1 de Televisor LG 50` with `TV-1`: `El serial TV-1 ya se vendió.` Fill `TV-2` and record it: `Producto cambiado`, and `Revisión` no longer lists the serial.
- **Persist.** `reload` offline and unlock: the change, the new Sale, and the paid Refund are unchanged.
- **Proof.** Snapshot and screenshot the form before and after each refusal, each new Sale, the original Sale, the Review List item, the Daily Close before and after paying, and the offline reload.

## Gotchas

- Only one line changes at a time; change the others one by one.
- The new Sale's `Pago` shows only the money it received; what the replaced line paid shows as `Del producto cambiado`.
- For a unit sold twice that never left, its serial comes back among the serials in Stock only if `vuelve al Stock` is on; with it off, Stock ends one lower and a Stock Adjustment settles it.
- Two phones offline may change the same line: the first counts, and the second change's Sale keeps the credit it was given.
- `packages/db/test/corrections.test.ts` proves the difference paid or owed, every refusal, Stock, the Review List and Daily Close lines, and a serial sold twice settled; `packages/db/test/reports.test.ts` proves the change counted in `Reportes`.
