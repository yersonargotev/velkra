# Count Stock

Any User counts any subset of Products from the `Contar` tile on Home or `Contar ahora` on a Product. A Seller counts blind: the screen never shows recorded Stock, and `Enviar a revisión` sends the count to the Administrator's `Revisión`, where each difference is a proposed Stock Adjustment (see [Review List](./review-list.md)). The Administrator sees `Registrado: <n>` or `Sin contar` and the difference per line, and `Registrar conteo` applies it at once. A Serialized Product's line takes the serial of each unit counted, or leaves it pending. An Uncounted Product gets its Stock from its first confirmed count. Home's `Conteo de Stock` card shows how much of the catalog is counted. Everything works offline.

## Sub-features

- `count-admin` the Administrator adds Products by `Buscar producto`, fills `Contado de <name>`, sees `Sin contar` + `Fija el Stock` or `Registrado: <n>` + `Diferencia ±<d>` or `Coincide`, and `Registrar conteo`: the status on Home reads `Conteo registrado · <n> ajuste(s) aplicado(s)` (or `· todo coincide`), and the Product reads `<n> en Stock`.
- `count-seller-blind` a Seller's count reads `A ciegas: no ves el Stock registrado` and shows only `Sin anotar` or `Anotado` per line; `Enviar a revisión` reads `Conteo enviado a revisión` and Stock does not change until the Administrator confirms.
- `count-from-product` `Contar ahora` on a Product opens the count with that Product already listed.
- `count-unnoted` lines left blank are not recorded (`Solo se registra lo anotado; lo que no anotes no se toca.`); `Quitar <name>` removes a line; submitting with nothing noted reads `Anota cuántos hay de al menos un producto.`
- `count-serials` a Serialized Product's line, once `Contado de <name>` holds a number, shows one field per unit, `Serial <k> de <name>` (placeholder `Serial pendiente`, at most 50), with `<n> serial(es) pendiente(s)` or `Seriales completos` and the note `El serial que no anotes queda pendiente; se exige antes de vender esa unidad.` Serials are kept in capitals; a serial typed twice reads `El serial <serial> está dos veces en el conteo.` Once applied, the Product's `Seriales en Stock` lists them (see [Product](./product-detail.md)); a Seller's count shows them in `Revisión` as `Seriales: <serials> · <n> pendiente(s)`.
- `count-progress` Home's region `Conteo de Stock` reads `<n> de <total> productos contados` and `<k> sin contar`, with the note `Sin contar no es cero`. Under `Conviene contar` it lists Uncounted Products that were sold or received, each with `Contar <name>`.

## How to get to it (user POV)

- Tap the `Contar` tile on Home.
- On a Product, tap `Contar ahora`.
- Open `$VELKRA_APP_URL/conteo` (or `/conteo?producto=<id>`) directly.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md): unlocked as `Marta`, with `Nevera Haceb 260 L` and `Licuadora Oster` created as in [Create and duplicate a Product](./record-product.md), and the Seller `Beto` (PIN `2580`) as in [Manage Users](./manage-users.md). For the offline proof, first go offline as in [Offline app](./offline-app.md).

- **Progress.** Home's `Conteo de Stock` reads `0 de 2 productos contados` and `2 sin contar`.
- **Admin count.** Click `getByRole('link', { name: 'Contar', exact: true })`. Fill `Buscar producto` with `nevera`, click the `Resultados` button for `Nevera Haceb 260 L`, fill `Contado de Nevera Haceb 260 L` with `3`: the line shows `Sin contar` and `Fija el Stock`. Click `Registrar conteo`: Home's status reads `Conteo registrado · 1 ajuste aplicado` and `1 de 2 productos contados`. `Productos` shows the Nevera with `3 en Stock`.
- **Seller count.** Switch to Beto. On the Nevera, click `Contar ahora`: the count lists it, reads `A ciegas: no ves el Stock registrado`, and shows no `Registrado`. Fill `2`, add `Licuadora Oster` with `5`, and click `Enviar a revisión`: `Conteo enviado a revisión`. The Nevera still reads `3 en Stock` and the Licuadora `Sin contar`.
- **Serials.** As Marta, with `Televisor LG 50` created `Serializado` as in [Create and duplicate a Product](./record-product.md), add it to a count, fill `Contado de Televisor LG 50` with `3`, `Serial 1 de Televisor LG 50` with `tv50-0091` and `Serial 2 de Televisor LG 50` with `TV50-0093`: the line reads `1 serial pendiente`. `Registrar conteo`: the Product's `Seriales en Stock` lists `TV50-0091` and `TV50-0093`, with `1 unidad con serial pendiente: se exige al venderla.`
- **Persist.** `reload` (offline when proving offline), unlock: the Nevera reads `3 en Stock`; as Marta, `Revisión` lists `Conteo por confirmar`.
- **Proof.** Snapshot and screenshot the progress card before and after, each count screen before submitting, the Seller's blind view, and the Product after the reload.

## Gotchas

- Each line is noted when its number is typed; the Stock recorded then is kept with it, and Sales or Purchases recorded after that are added on top when it is applied. A Stock Adjustment recorded in between gives way to the count, and a line noted before another count already set the Product's Stock changes nothing (`Sin cambio: un conteo posterior ya fijó el Stock`).
- Sales and Purchases move an Uncounted Product: `Conviene contar` stays hidden until one is sold, as in [Record a Sale](./record-sale.md), or received, as in [Receive a Purchase](./receive-purchase.md). A Product created in a Purchase starts counted.
- Serials replace what the Product had: the count that sets its Stock sets its known serials, less those sold after the line was noted. A recount that matches Stock but names a serial Stock did not know still proposes an adjustment, so pending serials fill in; a Seller's reads `Registra seriales` in `Revisión`.
- `apps/web/e2e/serials.e2e.ts` drives `count-serials` offline on every CI build.
- `apps/web/e2e/stock.e2e.ts` drives `count-admin`, `count-seller-blind`, the confirmation, an adjustment, and negative Stock on every CI build.
