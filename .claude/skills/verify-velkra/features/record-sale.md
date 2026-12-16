# Record a Sale

Any User records a Sale with the Variant A assistant from `Nueva venta` on Home. Step 1 (`Paso 1 de 3 · Productos`) adds Sale Lines by `Buscar producto`, each with its quantity and the unit price agreed with the Customer; the Discount shows as a percentage of the Reference Price, and a price above it is allowed. Step 2 (`Paso 2 de 3 · Forma de pago`) pays the total in cash or any active Transfer Account, or splits it with the amounts auto-balanced; `Confirmar venta` records the Sale only when the payments exactly equal the total. Cash received shows the change, which is not recorded; a transfer may carry a photo of its evidence. Step 3 (`Venta confirmada`, `Paso 3 de 3 · Recibo`) shows its [Sales Receipt](./sales-receipt.md) and offers `Nueva venta`. Each unit of a Serialized Product is sold with its serial: `Cobrar` refuses the Sale while one is missing. Selling takes known Stock down, below zero too, and never blocks; an Uncounted Product stays `Sin contar`. A draft records nothing until it is confirmed. Everything works offline.

## Sub-features

- `sale-open` the `Nueva venta` link on Home opens the heading `Nueva venta` with `Paso 1 de 3 · Productos` and `Busca los productos que se llevan.`
- `sale-lines` `Buscar producto` lists matches in the region `Resultados`, each with its Stock and price badges; tapping one adds it under `Productos de la venta` at its Reference Price, and tapping it again adds a unit. Each line has `Menos <name>`, `Cantidad de <name>`, `Más <name>`, `Precio acordado de <name>`, `Referencia $ <price>`, its Stock badge, and `Quitar <name>`. The footer reads `<n> productos` (`· desc. $ <amount>` when discounted) and the total.
- `sale-discount` an agreed price below the Reference Price shows `Descuento <p> %`; above it, `<p> % sobre la referencia`. Both are allowed.
- `sale-unpriced` a Product without a Reference Price is listed with `Sin precio` but cannot be added: a Seller reads `Sin precio de referencia: no se puede vender hasta que el Administrador lo fije.`; the Administrator gets `Precio de referencia de <name>` with `Fijar precio`, which sets the price and adds the line.
- `sale-charge` `Cobrar` with no lines reads `Añade al menos un producto.`; with a price of zero, `Hay un precio en cero.` Otherwise it opens `Cobro` with `Total a cobrar` and the whole total in `Efectivo`.
- `sale-split` `Dividir el pago` adds another method with `Monto en <method>` fields; typing one amount rebalances another, and the status reads `Asignado $ <sum>` with `Completo`, `Faltan $ <n>`, or `Sobran $ <n>`. `Quitar <method>` removes one; a method already used is disabled in the other rows.
- `sale-cash-change` with an amount in cash, `¿Con cuánto paga en efectivo?` (`Efectivo recibido`) offers quick amounts (`Exacto` and rounded amounts) and shows `Vuelto $ <n>`, or `Faltan $ <n> en efectivo.` when it falls short. The note reads `El vuelto se muestra para entregarlo; no queda registrado.`
- `sale-evidence` each transfer row offers `Adjuntar foto del comprobante de <account> (opcional)`; once attached it reads `Foto del comprobante de <account> adjunta · tocar para quitar`.
- `sale-confirm` `Confirmar venta · $ <total>` refuses unbalanced payments with `Faltan $ <n> por asignar.`, `Sobran $ <n>.`, `Cada forma de pago necesita un monto.`, or `El efectivo recibido no alcanza.`, recording nothing. Balanced, it shows `Venta confirmada` with the status `Venta registrada · $ <total>`, the methods as `Efectivo + <account>`, and `Entregar vuelto $ <n>` when cash was received above its amount.
- `sale-next` after confirming, `Nueva venta` starts an empty Sale and `Ir al inicio` returns Home.
- `sale-discard` `Descartar venta` on an empty Sale returns Home; with lines it asks `¿Descartar la venta?`, and `Descartar` returns Home with the status `Venta descartada. No se registró nada.` (`Seguir vendiendo` keeps the draft). `Volver a productos` on `Cobro` keeps the lines.
- `sale-serials` a Serialized Product's line shows one field per unit, `Serial <k> de <name>` (placeholder `Serial de la unidad`), with `Serializado: cada unidad se vende con su serial.`; `Más <name>` adds a field. While one is blank, the group `Seriales en Stock de <name>` offers the Product's serials in Stock as `Usar serial <serial>`, filling the first blank field. A serial in Stock typed in `Buscar producto` finds its Product with `Serial <serial> en Stock`, and adding it fills that serial. `Cobrar` with a blank serial reads `Falta el serial de <name>.`; a serial typed twice reads `El serial <serial> está dos veces en la venta.`, and one this phone already sold `El serial <serial> ya se vendió en otra venta.` The sold serials leave the Product's `Seriales en Stock`, and the Sale opens from its serial (see [Sale](./sale-detail.md)).
- `sale-stock` a confirmed Sale takes the Product's known Stock down on `Productos` (`<n> en Stock`), below zero too, never refusing it; an Uncounted Product stays `Sin contar` and appears under `Conviene contar` on Home. Negative Stock enters the Administrator's `Revisión` as `Stock negativo`.
- `sale-history` the Administrator's `Actividad` lists the Sale as `Venta registrada`.

## How to get to it (user POV)

- Tap `Nueva venta` on Home.
- Open `$VELKRA_APP_URL/venta` directly.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md): unlocked as `Marta`. Create `Nevera Haceb 260 L` with Reference Price `1500000`, `Licuadora Oster` with `200000`, and `Sofá Roma` without a price as in [Create and duplicate a Product](./record-product.md); count the Nevera at `1` as in [Count Stock](./stock-count.md); create the Transfer Account `Nequi` as in [Manage Transfer Accounts and Expense Categories](./manage-accounts-and-categories.md); create the Seller `Beto` (PIN `2580`) as in [Manage Users](./manage-users.md). For the offline proof, go offline as in [Offline app](./offline-app.md) before switching to Beto.

- **Open.** As Beto, click `getByRole('link', { name: 'Nueva venta' })`: `Paso 1 de 3 · Productos`.
- **Unpriced.** Fill `getByLabel('Buscar producto')` with `sofa`: `Resultados` shows `Sofá Roma` with `Sin precio` and the Seller's note, and no `Agregar`.
- **Lines.** Search `nevera` and click its `Resultados` button; then `licuadora`. Click `Más Licuadora Oster`: `Cantidad de Licuadora Oster` reads `2`. Click `Quitar Licuadora Oster`. Fill `Precio acordado de Nevera Haceb 260 L` with `1350000`: `Descuento 10 %` and the footer `1 producto · desc. $ 150.000` / `$ 1.350.000`. Typing `1600000` instead shows `6,7 % sobre la referencia`; set it back to `1350000`.
- **Pay.** Click `Cobrar`: `Total a cobrar $ 1.350.000`. Click `Dividir el pago`, fill `Monto en Nequi` with `1000000`: `Monto en Efectivo` reads `350.000` and `Completo`. Attach a photo with `setInputFiles` on the file input labelled `Adjuntar foto del comprobante de Nequi (opcional)`. Click the quick amount `$ 400.000`: `Vuelto $ 50.000`.
- **Refuse.** Fill `Monto en Nequi` with `1400000`: `Sobran $ 50.000`; click `Confirmar venta`: the alert reads `Cada forma de pago necesita un monto.` Fill `1000000` again.
- **Confirm.** Click `Confirmar venta · $ 1.350.000`: `Venta confirmada`, `Venta registrada · $ 1.350.000`, `Efectivo + Nequi`, `Entregar vuelto $ 50.000`, and `Nueva venta`.
- **Discard.** Click `Nueva venta`, add the Licuadora, click `Descartar venta` and `Descartar`: Home reads `Venta descartada. No se registró nada.`
- **Stock.** `Productos` shows the Nevera `0 en Stock` and the Licuadora `Sin contar`. Sell the Nevera again at its price in cash: it reads `-1 en Stock`, and Marta's `Revisión` lists `Stock negativo` for it. Sell the Licuadora: it stays `Sin contar` and Home's `Conviene contar` lists it.
- **Serials.** With `Televisor LG 50` created `Serializado` at `2000000` and counted at `2` with the serial `TV50-0091` as in [Count Stock](./stock-count.md), start a Sale, add it, click `Más Televisor LG 50`: two serial fields. Click `Cobrar`: `Falta el serial de Televisor LG 50.` Click `Usar serial TV50-0091`, fill `Serial 2 de Televisor LG 50` with `TV50-0777`, click `Cobrar` and `Confirmar venta`: `Venta registrada · $ 4.000.000`. Start another Sale with the Televisor and `TV50-0091`: `Confirmar venta` reads `El serial TV50-0091 ya se vendió en otra venta.`
- **Persist.** `reload` (offline when proving offline): the Stock and `Revisión` items stay; Marta's `Actividad` lists `Venta registrada`.
- **Proof.** Snapshot and screenshot the lines with the Discount, the balanced split with the change, the refusal, the confirmation, the discard notice, and the Stock and `Revisión` after the reload.

## Gotchas

- The draft lives only on the screen: leaving it, discarding it, or reloading records nothing. There is no list of Sales yet; prove a Sale through Stock, `Revisión`, and `Actividad`, and a Sale with serials through [Sale](./sale-detail.md).
- A serial sold on another phone that has not synced yet is not refused: once both sync, `Revisión` lists `Serial vendido dos veces` (see [Review List](./review-list.md)).
- `Cobrar` and `Confirmar venta` stay tappable while incomplete, on purpose: the tap explains what is missing.
- The Discount Limit and Authorization are not built yet; do not report their absence (the Authorization sheet) as a failure of this feature. Its receipt is [Sales Receipt](./sales-receipt.md). `Se entrega después` and the Customer it requires belong to [Pending Deliveries](./pending-deliveries.md).
- `apps/web/e2e/serials.e2e.ts` drives `sale-serials` offline on every CI build.
- `apps/web/e2e/sale.e2e.ts` drives `sale-lines`, `sale-discount`, `sale-unpriced`, `sale-split`, `sale-cash-change`, `sale-confirm`, `sale-next`, `sale-discard`, and `sale-stock` offline on every CI build. `packages/db/test/sync.test.ts` proves two Devices' concurrent Sales drive Stock negative into the Review List.
