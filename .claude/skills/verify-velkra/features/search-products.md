# Search Products

`Productos` has one search box, `Buscar productos`, that finds Products on the Device, offline included, by name, brand, reference, color, Category, or the serial of one of their units. Every word typed must appear, whole or in part, in any of those fields; case and accents do not matter. `Catálogo` shows the first 50 Products found, by name, with how many were found; with nothing typed it shows the first 50 of the catalog. A serial sold in a Sale also lists that Sale under `Seriales vendidos`, which opens it for a warranty claim. With 5,000 Products, results appear within 300 ms of typing on a mid-range phone.

## Sub-features

- `search-fields` finds a Product by its name, brand, reference, color, or Category, ignoring case and accents (`sofa` finds `Sofá`), and by several words at once in any order.
- `search-serial` finds a Serialized Product by any part of a serial in Stock (counted, see [Count Stock](./stock-count.md)) or sold.
- `search-sold-serial` three or more characters of a sold serial list the region `Seriales vendidos` above `Catálogo`: one button per sold unit, newest first, reading `Serial <serial>`, `<product> · vendido por <name> · <Bogota time>`, and `Ver venta`, which opens [Sale](./sale-detail.md). A serial sold twice lists both Sales.
- `search-summary` reads `1 producto encontrado` or `<n> productos encontrados`, or `Nada coincide con «<query>».` when nothing matches; clearing the box lists the catalog again.
- `search-cap` past 50 Products, `Catálogo` reads `Se muestran 50 de <n>. Escribe para encontrar el resto.`
- `search-offline` searches with no network after a reload.
- `search-scale` with 5,000 Products, each search shows its results within 300 ms of typing.

## How to get to it (user POV)

- Tap the `Productos` tile on Home; the search box is above `Catálogo`.
- Open `$VELKRA_APP_URL/productos` directly.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md): unlocked as `Marta`, with the Category `Neveras` and the Products `Nevera Haceb 260 L` (brand `Haceb`, reference `N260`, color `Blanca`, in `Neveras`) and `Sofá cama` (color `Café`, no Category) created as in [Create and duplicate a Product](./record-product.md). For the offline proof, first go offline as in [Offline app](./offline-app.md).

- **Fields.** On `Productos`, fill `getByRole('searchbox', { name: 'Buscar productos' })` in turn with `haceb`, `N260`, `blanca`, `neveras`, and `blanca nev`: each time `Catálogo` reads `1 producto encontrado` and lists only `Nevera Haceb 260 L`. Fill `sofa`: it lists only `Sofá cama`.
- **Nothing.** Fill `zzz`: `Catálogo` reads `Nada coincide con «zzz».` and lists nothing. Clear the box: both Products are listed and no count of found Products shows.
- **Serial.** With `Televisor LG 50` sold with the serial `TV50-0777` as in [Record a Sale](./record-sale.md), fill `0777`: `Catálogo` lists `Televisor LG 50`, and `Seriales vendidos` lists `Serial TV50-0777` with `vendido por Marta`. Click it: `Venta` opens with `Serial TV50-0777`.
- **Offline.** `network-state-set offline`, `reload`, reopen `Productos`, and repeat one search: the same result.
- **Scale.** Needs a Store of the run's own with 5,000 Products, so start over with a fresh session. Start a sync server as a background task, `bun packages/db/scripts/tursodb.ts .verify-artifacts/<run-id>/store.db --sync-server 127.0.0.1:$VELKRA_SYNC_PORT`, fill it with `bun run db:seed-catalog http://127.0.0.1:$VELKRA_SYNC_PORT 5000`, and start the API with `SYNC_URL=http://127.0.0.1:$VELKRA_SYNC_PORT` added to Launch step 3. Enroll, create `Marta`, go offline, and open `Productos`: it reads `5.000 productos` and `Se muestran 50 de 5.000.` Fill `VK-4321`: only `Nevera Haceb M4321` (`Neveras · Haceb · VK-4321 · Blanco`). Fill `colchones`: `500 productos encontrados`, 50 listed.
- **Proof.** Snapshot and screenshot each search's result, the empty result, and the offline search.

## Gotchas

- Serials come from Stock Counts and Sales; Purchases (#42) will add those received. `Seriales vendidos` needs three characters, so a short query lists only Products.
- `db:seed-catalog` names its Products `<kind> <brand> M<n>` with the reference `VK-<n>`; its header documents the pattern. Use it only on a Store of the run's own.
- `apps/web/e2e/search.e2e.ts` proves `search-scale` on every CI build: 5,000 Products, offline, with Chrome's CPU slowed 4×, timed on the phone's clock from the input to the frame that shows the results.
