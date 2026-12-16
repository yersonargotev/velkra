# Review List

The Administrator's `Revisión` screen holds her Expense threshold and the Store's Discount Limit, and lists records flagged for her attention: Expenses above her Expense threshold, Expenses a Seller voided, Products without a Reference Price, Sellers' Stock Counts with proposed adjustments, Products with negative Stock, a serial sold in two Sales, and anything a removed User or a revoked Device recorded after the removal or revocation, before that Device synced it. She marks each item reviewed; the record never changes. Sellers never see the screen. The list is derived from the Device's Business Events, so it works offline and fills in as Devices sync.

## Sub-features

- `review-open` opens `Revisión` from the Home tile, for Administrators only; the tile shows the count awaiting review. Sellers see no tile, and `/revision` sends them Home.
- `review-threshold` sets the Expense threshold under `Tope de gastos`: the status reads `Tope guardado · $ <amount>`, and the text reads `Los gastos de más de $ <amount> se registran y entran a revisión.` A blank amount is refused with `Falta el monto.`
- `review-discount-limit` sets the Discount Limit under `Tope de descuento` with `Porcentaje del tope de descuento` and `Fijar tope de descuento`: the status reads `Tope de descuento guardado · <n> %`, and the text reads `Un vendedor da hasta <n> % de descuento sobre la referencia; más pide tu Autorización.`, or `Sin tope: todo descuento de un vendedor pide tu Autorización.` while it is zero, as it is until set. A blank percentage reads `Falta el porcentaje.`; one above 100, `Escribe un porcentaje de 0 a 100.` A Seller's Sale Line beyond it needs an Authorization (see [Record a Sale](./record-sale.md)).
- `review-above-threshold` an Expense recorded above the threshold is recorded as usual and listed under `Por revisar` as `Gasto sobre el tope` with `Tope: $ <amount>`. Expenses recorded before the threshold was set, or at or below it, are not listed.
- `review-seller-void` a Seller's void of her Expense is listed as `Gasto anulado por un vendedor` with `Motivo: <reason>`. An Administrator's own void is not listed.
- `review-removed-user` an Expense a removed User recorded after the removal, on a Device that had not synced it, is listed as `Registrado después de quitar al usuario` with the User's name.
- `review-revoked-device` an Expense a revoked Device recorded after its revocation, sent at its last sync, is listed as `Registrado en un teléfono desvinculado` with `Teléfono <prefix> · desvinculado el <Bogota time>`.
- `review-unpriced-product` a Product without a Reference Price is listed as `Producto sin precio de referencia` with `Producto · <name> · <brand> · <reference> · <color>` and an inline `Precio de referencia de <name>` with `Fijar precio`. Setting the price reads `Precio fijado · <name> · $ <amount>` and removes the item; it never goes to `Revisados`.
- `review-stock-count` a Seller's count with differences is listed as `Conteo por confirmar` with `Conteo de Stock · <n> productos` and `<n> ajustes propuestos`. Each line reads `Registrado <n | sin contar> · contado <n>` with `Ajuste ±<d>`, `Fija el Stock en <n>`, `Coincide`, and `±<m> por movimientos desde que se anotó` when Stock moved after it was noted. `Descartar <name>` asks for `Motivo para descartar`; `Descartar ajuste` reads `Ajuste descartado · <name>` and the line reads `Descartado: <reason>`. `Confirmar <n> ajustes` reads `Conteo confirmado · <n> ajustes aplicados` and removes the item. It has no `Marcar revisado`.
- `review-negative-stock` a Product whose Stock fell below zero, by a Stock Adjustment or a Sale (see [Record a Sale](./record-sale.md)), is listed as `Stock negativo` with `Producto · <name>` and `Stock <n> · cuéntalo o ajústalo`, and `Ver producto` opens it. A count or an adjustment that raises its Stock removes the item. It has no `Marcar revisado`.
- `review-serial-sold-twice` a Sale of a serial an earlier Sale sold, as two phones offline can, is listed once as `Serial vendido dos veces` with `Producto · <name>` and `Serial <serial> · también en otra venta`, by the later Sale's User. `Ver esta venta` and `Ver la venta anterior` open each [Sale](./sale-detail.md); both Sales stay recorded. `Marcar revisado` moves it to `Revisados`.
- `review-mark` `Marcar revisado` moves an item to `Revisados` with `Revisado por <name> · <Bogota time>`; the Expense on Home is unchanged.
- `review-persist` the list, the threshold, the Discount Limit, and reviewed marks survive a reload, offline included.

## How to get to it (user POV)

- Tap the `Revisión` tile on Home in an Administrator's session.
- Open `$VELKRA_APP_URL/revision` directly (Sellers land on Home).

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md): unlocked as `Marta`. Create the Seller `Beto` (PIN `2580`) as in [Manage Users](./manage-users.md).
- `review-removed-user` and `review-revoked-device` need a second Device that syncs: a sync server and an API that points at it, as in [Device status](./device-status.md), and a second session (`-s=$VELKRA_SESSION-b`) enrolled with an enrollment code for prefix `B`.

- **Open.** Click `getByRole('link', { name: 'Revisión' })`. The heading `Revisión`, `0 por revisar`, the form `Tope de gastos` with `Sin tope: ningún gasto entra a revisión por su monto.`, and the region `Por revisar` with `Nada por revisar.` appear.
- **Threshold.** Click `Guardar tope` with nothing typed: the alert reads `Falta el monto.` Fill `getByLabel('Monto del tope')` with `300000` and click `Guardar tope`: the status reads `Tope guardado · $ 300.000`.
- **Discount Limit.** The form `Tope de descuento` reads `Sin tope: todo descuento de un vendedor pide tu Autorización.` Click `Fijar tope de descuento` with nothing typed: `Falta el porcentaje.` Fill `getByLabel('Porcentaje del tope de descuento')` with `150`: `Escribe un porcentaje de 0 a 100.` Fill `5` and click it: the status reads `Tope de descuento guardado · 5 %` and the text `Un vendedor da hasta 5 % de descuento sobre la referencia; más pide tu Autorización.`
- **Seller.** Switch to Beto as in [Unlock a session](./unlock-session.md). Home shows no `Revisión` tile; `goto $VELKRA_APP_URL/revision` lands on Home.
- **Above.** As Beto, go offline as in [Offline app](./offline-app.md) and record `450000` `Nevera` and `5000` `Agua` as in [Record an Expense](./record-expense.md). Both are recorded; nothing refuses `Nevera`.
- **Void.** As Beto, void `Agua` with the reason `Repetido` as in [Void an Expense](./void-expense.md).
- **List.** Switch to Marta. The tile reads `Revisión 2 por revisar`. Open it: `Por revisar` lists `Gasto sobre el tope` with `Nevera` and `Tope: $ 300.000`, and `Gasto anulado por un vendedor` with `Agua` and `Motivo: Repetido`, each with `Beto · <Bogota time>`.
- **Mark.** On the `Nevera` item, click `Marcar revisado`. It moves to the region `Revisados` with `Revisado por Marta · <Bogota time>`; the header reads `1 por revisar`. Back on Home, `Nevera` still shows `− $ 450.000` and no `Anulado`.
- **Unpriced Product.** Create a Product without a price as in [Create and duplicate a Product](./record-product.md). `Revisión` lists it under `Por revisar` as `Producto sin precio de referencia`, with no `Marcar revisado`. Fill `getByLabel('Precio de referencia de <name>')` with `1450000` and click `Fijar precio`: the status reads `Precio fijado · <name> · $ 1.450.000` and the item leaves the list; the Product on `Productos` shows `$ 1.450.000`.
- **Stock Count.** As Beto, count `Nevera Haceb 260 L` (`3 en Stock`) as `2` and `Licuadora Oster` (`Sin contar`) as `5` as in [Count Stock](./stock-count.md). As Marta, `Revisión` lists `Conteo por confirmar` with `2 ajustes propuestos`: the Nevera reads `Registrado 3 · contado 2` and `Ajuste -1`, the Licuadora `Registrado sin contar · contado 5` and `Fija el Stock en 5`. Click `Descartar Nevera Haceb 260 L`, fill `Motivo para descartar` with `Estaba en bodega`, and click `Descartar ajuste`: `Ajuste descartado · Nevera Haceb 260 L` and `Descartado: Estaba en bodega`. Click `Confirmar 1 ajuste`: `Conteo confirmado · 1 ajuste aplicado`, the item leaves the list, the Nevera still reads `3 en Stock` and the Licuadora `5 en Stock`.
- **Negative Stock.** On the Nevera, adjust `Restar` `4` with a reason as in [Product](./product-detail.md): it reads `-1 en Stock` in red. `Revisión` lists `Stock negativo` with `Stock -1 · cuéntalo o ajústalo`; `Ver producto` opens the Nevera. Count it as `0` as Marta: the item leaves the list.
- **Persist.** Still offline, `reload`, unlock as Marta, and reopen `Revisión`: the threshold and Discount Limit texts, both items, and the reviewed mark are unchanged.
- **Removed User.** With sync: unlock Beto on B, put B offline, remove Beto on A as in [Manage Users](./manage-users.md), then record an Expense on B (its session is still open). Put B online. Within 30 seconds A's `Revisión` lists that Expense as `Registrado después de quitar al usuario` with `Beto`; an Expense B recorded before the removal is not listed.
- **Revoked Device.** With sync: put B offline, revoke B on A as in [Manage Devices](./manage-devices.md), then record an Expense on B. Put B online: B shows `Este teléfono fue desvinculado`, and within 30 seconds A's `Revisión` lists that Expense as `Registrado en un teléfono desvinculado` with `Teléfono B`.
- **Serial sold twice.** With sync: on A, create `Televisor LG 50` `Serializado` at `2000000` and let B sync it. Put both offline; sell it on A with the serial `TV50-0091`, then on B with the same serial (neither refuses). Put both online. Within 30 seconds A's `Revisión` lists one `Serial vendido dos veces` with `Serial TV50-0091 · también en otra venta`; `Ver esta venta` and `Ver la venta anterior` each open a `Venta` with `Serial TV50-0091`, and `Productos` → `TV50-0091` lists both under `Seriales vendidos`.
- **Proof.** Snapshot and screenshot the threshold and Discount Limit confirmations, the Seller's Home without the tile, the list before and after marking, Home after marking, the list after the offline reload, and each two-Device item.

## Gotchas

- The Discount Limit applies to Sales confirmed after the Device has it; a Sale already recorded keeps whatever was authorized then.
- The threshold applies to Expenses recorded after it is set; raising or lowering it never re-flags older Expenses.
- Flags compare Device times: what a removed User or revoked Device recorded at or after the removal or revocation is flagged. A record made before it is kept and not flagged, even when it arrives later.
- A revocation reaches other Devices as a Business Event the Administrator's Device records once the API confirms it, so other Devices learn of it at their next sync.
- Marking reviewed records a new Business Event; the flagged record is never changed.
- A serial sold twice is not resolved by marking it reviewed: a Sale Reversal or Product Change (#40, #41) will settle the Sales; until then she marks it reviewed.
- A Product without a price is resolved only by setting its price; a Stock Count only by confirming or discarding each proposed line; negative Stock only by a count or an adjustment. The tile count includes them until then.
- `apps/web/e2e/review-list.e2e.ts` drives `review-threshold`, `review-above-threshold`, `review-seller-void`, and `review-mark`; `apps/web/e2e/revocation.e2e.ts` drives `review-removed-user` and `review-revoked-device`; `apps/web/e2e/stock.e2e.ts` drives `review-stock-count` (confirming) and `review-negative-stock` on every CI build. `packages/db/test/sync.test.ts` proves a serial sold on two Devices offline yields two Sales and one `review-serial-sold-twice` item.
