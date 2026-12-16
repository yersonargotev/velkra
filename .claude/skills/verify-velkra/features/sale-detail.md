# Sale

A recorded Sale, as a warranty claim needs it: `Venta` with its Bogota time, `Productos vendidos` with each line's quantity, agreed and Reference Price, line total, and the serial of each serialized unit (`Serial <serial>`), `Pago` with each payment method and the `Total`, `Vendida por <name> · <Bogota time>`, and its [Sales Receipt](./sales-receipt.md), the region `Recibo de venta <number>`, with each unit's `Serial <serial>`, to print or share again. The header reads `Recibo <number> · <Bogota time>`. The Administrator also sees each line's Product Cost and Estimated Margin, fixed when the Sale was made; a Seller never does. It opens from the Administrator's `Ventas`, a sold serial in the search on `Productos`, a `Serial vendido dos veces` or `Reembolso pendiente` item in `Revisión`, and the Administrator's `Ver costo y margen` right after a Sale. Its Sale Reversals, Product Changes, and their Refunds show beside it, and the Administrator reverses it from here, as in [Reverse Sales and pay Refunds](./reverse-sale.md), or changes a line's product, as in [Change a Sale's product](./change-sale-product.md). Everything works offline.

## Sub-features

- `sale-detail-open` `Ver venta` under `Seriales vendidos` on `Productos`, or `Ver esta venta` and `Ver la venta anterior` in `Revisión`, opens the heading `Venta`; `Volver` returns where it came from.
- `sale-detail-lines` each line reads its Product's name (a button that opens [Product](./product-detail.md)), its total, `<qty> × $ <price> · Referencia $ <price>`, and the list `Seriales de <name>` with `Serial <serial>` per unit.
- `sale-detail-margin` for the Administrator only, each line has the list `Margen de <name>` with `Costo $ <cost>` (all its units together) and `Margen estimado $ <amount> · <p> %` (the agreed line total less the cost, as a share of the line total; negative in red), or `Costo Desconocido` and `Margen estimado Desconocido` while any unit's cost is unknown. A serialized unit costs its Purchase's exact unit cost; other units the weighted average of the units received with a known cost, which Sales and Supplier Returns draw down and voided Purchases never enter, restarting from the next Purchase once those units reach zero or below. Units a Seller received without costs read `Desconocido` until the Administrator completes that Purchase, which fills it once. Later Purchases never change it. A Seller sees no `Margen de <name>`.
- `sale-detail-receipt` `Recibo de venta` shows the region `Recibo de venta <number>` with `Imprimir` and `PDF`, as in [Sales Receipt](./sales-receipt.md), each serialized unit's `Serial <serial>` under its line.
- `sale-detail-payment` `Pago` lists `Efectivo` and each Transfer Account with its amount, then `Total`. A Sale converted from a Layaway lists `Abonos del separado` with its total instead, as its Sales Receipt does; it opens from the Layaway's `Ver venta`, as in [Layaways](./layaways.md).
- `sale-detail-change` a Product Change's Sale shows `Cambio de producto · Recibo <original>` with `Ver venta original`, and `Pago` lists `Del producto cambiado $ <credit>`; the original lists the change under `Reversiones` with `Ver venta nueva`.
- `sale-detail-missing` an unknown id reads `Esa venta no existe en este teléfono.`
- `sale-detail-reversals` a reversed Sale reads `Venta reversada` or `Venta reversada en parte`, each reversed line `Reversada · Volvió al Stock` or `Reversada · No volvió al Stock`, and `Reversiones` lists each with its reason and Refund; the Administrator's footer shows `Reversar venta` until every line is reversed. Driven in [Reverse Sales and pay Refunds](./reverse-sale.md).

## How to get to it (user POV)

- On `Productos`, type three or more characters of a sold serial and tap its `Seriales vendidos` item.
- As the Administrator, tap `Ventas` on Home and a Sale.
- As the Administrator, tap `Ver esta venta` on a `Serial vendido dos veces` item in `Revisión`.
- As the Administrator, tap `Ver costo y margen` on `Venta confirmada` right after a Sale (see [Record a Sale](./record-sale.md)): it replaces the finished Sale, so `Volver` returns Home.
- Open `$VELKRA_APP_URL/ventas/<sale id>` directly.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md): unlocked as `Marta`, with `Televisor LG 50` sold with the serials `TV50-0091` and `TV50-0777` at `$ 2.000.000` each, in cash, as in [Record a Sale](./record-sale.md). For the offline proof, first go offline as in [Offline app](./offline-app.md).

- **Open.** On `Productos`, fill `getByRole('searchbox', { name: 'Buscar productos' })` with `0777` and click `Serial TV50-0777` under `Seriales vendidos`: `Venta` opens.
- **Lines.** `Productos vendidos` lists `Televisor LG 50` with `$ 4.000.000`, `2 × $ 2.000.000 · Referencia $ 2.000.000`, and `Seriales de Televisor LG 50` with `Serial TV50-0091` and `Serial TV50-0777`.
- **Receipt.** The header reads `Recibo A-<number>`; `Recibo de venta` shows the receipt with `Serial TV50-0091` and `Serial TV50-0777` under the Televisor, `Imprimir`, and `PDF`.
- **Payment.** `Pago` reads `Efectivo $ 4.000.000` and `Total $ 4.000.000`; the footer `Vendida por Marta · <Bogota time>`.
- **Margin.** With `Licuadora Oster` (price `200000`) received as in [Receive a Purchase](./receive-purchase.md) twice, `2` at `100000` and `2` at `130000`, sell `2` at `180000` as Marta and tap `Ver costo y margen`: `Margen de Licuadora Oster` reads `Costo $ 230.000` and `Margen estimado $ 130.000 · 36,1 %`. Sell the `2` left (Stock `0`), have the Seller `Beto` receive `2` without costs, and sell `1` as Marta: `Costo Desconocido`, `Margen estimado Desconocido`. Complete that Purchase at `150000` from `Revisión`: the same Sale now reads `Costo $ 150.000` and `Margen estimado $ 30.000 · 16,7 %`. The first Sale still reads `Costo $ 230.000`. As Beto, open the same Sale by URL: no `Margen de Licuadora Oster`.
- **Persist.** `reload` (offline when proving offline): the same Sale.
- **Proof.** Snapshot and screenshot the search with `Seriales vendidos` and the Sale, before and after the reload.

## Gotchas

- `apps/web/e2e/serials.e2e.ts` drives `sale-detail-open` and `sale-detail-lines` offline on every CI build.
