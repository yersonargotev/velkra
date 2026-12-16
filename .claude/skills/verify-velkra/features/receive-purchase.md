# Receive a Purchase

The Administrator records a Purchase under `Compras` → `Recibir compra` when goods arrive: its Supplier, each Product received (an existing one by search, or a new one with `Crear «<name>»`), its quantity and unit cost beside `Costo anterior` and the `Precio de referencia`, which she may update, each serialized unit's serial or pending, and the Payable's optional `Fecha límite de pago`. `Confirmar recepción` raises Stock at once and opens the Purchase, with its Payable (`Por pagar`). A Product first created in the Purchase starts with known Stock; one already Uncounted stays Uncounted and is suggested for counting. `Compras` lists every Purchase, newest first. Sellers never see costs: no `Compras` tile, and its screens land on Home. Everything works offline.

## Sub-features

- `purchase-open` the Home tile `Compras` (Administrators only) opens `Compras`: `Recibir compra`, `Proveedores`, and the region `Compras recibidas` (`Aún no hay compras.` when empty).
- `purchase-supplier` `Proveedor` is a select of the Store's Suppliers; without one, `Aún no hay proveedores.` offers `Crear proveedor` (see [Manage Suppliers](./manage-suppliers.md)). Confirming without one reads `Elige el proveedor.`
- `purchase-lines` `Buscar producto recibido` lists matches in `Resultados` (`Agregar`) and always `Crear «<typed>»` (`Producto nuevo que llega en esta compra`). Each line in `Productos recibidos` has `Cantidad de <name>` (starts at 1), `Costo unitario de <name>`, `Nuevo precio de referencia de <name>` (optional), `Quitar <name>`, and the text `Costo anterior $ <n>` or `Sin costo anterior` · `Precio de referencia $ <n>` or `Sin precio de referencia`. Its badge reads `Stock: <n>`, `Sigue sin contar` (with `No sabemos cuántas había antes: conviene contarlo al terminar.`), or `Nuevo: empieza con Stock conocido` (with a `Serializado` checkbox). The footer reads `<n> unidades · Por pagar $ <total>`.
- `purchase-serials` a Serialized Product's line shows `Serial <k> de <name>` per unit (placeholder `Serial pendiente`, at most 50) and `El serial que no anotes queda pendiente; se exige antes de vender esa unidad.` Serials are kept in capitals; one typed twice reads `El serial <serial> está dos veces en la compra.`
- `purchase-refuse` nothing added reads `Agrega al menos un producto recibido.`, a blank unit cost `Escribe el costo unitario de cada producto.`, a quantity of 0 `Cada cantidad es un número entero mayor que cero.`; nothing is recorded.
- `purchase-confirm` `Confirmar recepción` opens `Compra` with the status `Compra recibida · Stock actualizado`, `Recibida por <User> · <day and Bogota time>`, the region `Por pagar` with the total and `Vence <dd/mm/yyyy>` or `Sin fecha de pago`, and each line as `<name> × <qty>`, `Costo unitario $ <c> · Subtotal $ <s>`, `Seriales: …`, `<n> serial(es) pendiente(s)`, and `Nuevo, empieza con Stock conocido`, `Stock: <n>`, or `Sigue sin contar` with `Contar <name>`, which opens the count with that Product (see [Count Stock](./stock-count.md)).
- `purchase-stock` on `Productos`, a counted Product reads its Stock plus the quantity received, a new Product the quantity received, and an Uncounted one still `Sin contar`; Home's `Conviene contar` lists it. A Serialized Product's `Seriales en Stock` adds the serials received.
- `purchase-price` a `Nuevo precio de referencia` sets the Product's Reference Price, listed in its change history; the next Purchase of it shows `Costo anterior $ <this cost>`.
- `purchase-list` `Compras recibidas` lists each Purchase as the Supplier, `<day and Bogota time> · <n> unidades`, `Vence <date>` or `Sin fecha de pago`, and its total; tapping one opens it.
- `purchase-seller` a Seller sees no `Compras` tile, and `/compras`, `/compras/nueva`, and `/compras/<id>` land on Home.

## How to get to it (user POV)

- Tap the `Compras` tile on Home in an Administrator's session, then `Recibir compra`.
- Open `$VELKRA_APP_URL/compras` or `$VELKRA_APP_URL/compras/nueva` directly (Sellers land on Home).

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md): unlocked as `Marta`, with `Nevera Haceb 260 L` (price `1500000`) counted at `3` as in [Count Stock](./stock-count.md), `Licuadora Oster` left Uncounted, `Televisor LG 50` created `Serializado` as in [Create and duplicate a Product](./record-product.md), and the Supplier `Distribuidora Andina` as in [Manage Suppliers](./manage-suppliers.md). For the offline proof, first go offline as in [Offline app](./offline-app.md).

- **Open.** Click `getByRole('link', { name: 'Compras' })`, then `getByRole('button', { name: 'Recibir compra' })`: the heading `Recibir compra`, `Busca los productos que llegaron.`
- **Refuse.** Click `Confirmar recepción`: `Elige el proveedor.` Select `Distribuidora Andina` in `Proveedor` and click again: `Agrega al menos un producto recibido.`
- **Lines.** Fill `Buscar producto recibido` with `nevera` and click the `Resultados` button `Nevera Haceb 260 L`: `Stock: 3`, `Sin costo anterior · Precio de referencia $ 1.500.000`. Fill `Cantidad de Nevera Haceb 260 L` with `2` and `Costo unitario de Nevera Haceb 260 L` with `1100000` (shows `1.100.000`). Add `Licuadora Oster` with cost `90000`: `Sigue sin contar`. Add `Televisor LG 50` with quantity `2`, cost `1000000`, and `Serial 1 de Televisor LG 50` `tv50-0200`. Fill `Buscar producto recibido` with `Microondas Samsung` and click `Crear «Microondas Samsung»`: `Nuevo: empieza con Stock conocido`; fill its quantity `4`, cost `250000`, and `Nuevo precio de referencia de Microondas Samsung` `390000`. Fill `Fecha límite de pago` with `2027-01-15`. The footer reads `9 unidades · Por pagar $ 5.290.000`.
- **Confirm.** Click `Confirmar recepción`: `Compra recibida · Stock actualizado`, `Por pagar` `$ 5.290.000` and `Vence 15/01/2027`, the Televisor with `Seriales: TV50-0200` and `1 serial pendiente`, the Microondas `Nuevo, empieza con Stock conocido`, and the Licuadora `Sigue sin contar` with `Contar Licuadora Oster`.
- **Stock.** `Productos`: Nevera `5 en Stock`, Microondas `4 en Stock`, Licuadora `Sin contar`. The Microondas reads `$ 390.000`. Home's `Conteo de Stock` lists `Contar Licuadora Oster` under `Conviene contar`.
- **Previous cost.** `Compras` → `Recibir compra`, add the Nevera again: `Costo anterior $ 1.100.000`. Go back without confirming.
- **Persist.** `reload` (offline when proving offline), unlock, open `Compras`: `Compras recibidas` lists `Distribuidora Andina`, `9 unidades`, `Vence 15/01/2027`, `$ 5.290.000`; open it and it shows the same. `Proveedores` reads `Por pagar $ 5.290.000`.
- **Seller.** Switch to a Seller: no `Compras` tile; `goto $VELKRA_APP_URL/compras/nueva` lands on Home.
- **Proof.** Snapshot and screenshot the empty screen, each refusal, the filled form before confirming, the Purchase after, `Productos` after, the list after the reload, and the Seller's Home.

## Gotchas

- Only the Administrator records Purchases so far; a Seller's receipt without costs, pending costs, is #43. Supplier Payments, Advances, and the Payables view are in [Pay Suppliers and view Payables](./pay-suppliers.md); returns and voids are #46.
- A Product appears once per Purchase: a search hides those already added.
- A new Product is created only when the Purchase is confirmed, with just its name (and `Serializado` when checked); edit it afterwards under `Productos`.
- "Known Stock from a Purchase" holds only for a Product created in it: an existing Product that was never counted stays `Sin contar` however many arrive.
- `apps/web/e2e/purchases.e2e.ts` drives `purchase-lines`, `purchase-confirm`, `purchase-stock`, and `purchase-seller` on every CI build.
