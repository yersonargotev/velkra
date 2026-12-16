# Product

Tapping a Product on `Productos` opens it: its details and Category attributes, whether it is Serialized, its photo, its Stock (`Sin contar` with the note that unknown is not zero) and, when Serialized, the serials of its units in Stock, its Reference Price, and its change history. Any User edits its details and replaces or removes its photo; the Administrator alone sets or changes its Reference Price and decides whether it is Serialized (`Según la categoría`, `Sí`, or `No`). Every change is a Business Event, listed newest first in `Historial de cambios`. Everything works offline.

## Sub-features

- `product-detail-open` opens a Product from `Catálogo`: its name as the heading, its Category below, and the regions `Datos del producto`, `Foto del producto`, `Stock y precio`, and `Historial de cambios`.
- `product-edit` `Editar datos` edits the details; the status reads `Cambios guardados` and the history gains an `Editado por <name>` entry. An edit that changes nothing reads `No cambiaste ningún dato.`
- `product-photo-change` `Agregar foto` or `Cambiar foto` stores a new compressed photo (`Foto cambiada`), and `Quitar foto` removes it (`Foto quitada`).
- `product-price` the Administrator fills `Precio de referencia de <name>` and clicks `Fijar precio`: the status reads `Precio fijado · $ <amount>`. A Seller sees the price or `Sin precio` with `Un Administrador fija el precio de referencia; ya está en su lista de revisión.`, and no form.
- `product-serialized` the Administrator's `Serializado` group sets `Sí` or `No`, or back to `Según la categoría`; the status reads `Serializado guardado`. Sellers see no group.
- `product-serials` a Serialized Product's `Stock y precio` reads `Seriales en Stock`, the list `Seriales en Stock` of its known serials, and `<n> unidad(es) con serial pendiente: se exige al venderla.`, `Ningún serial pendiente.`, or `Ningún serial registrado.` A count sets them and a Sale takes its serials out (see [Count Stock](./stock-count.md) and [Record a Sale](./record-sale.md)).
- `product-uncounted` the Stock reads `Sin contar` with `Stock desconocido, no cero`, and the Administrator sees no `Ajustar Stock`.
- `product-count` `Contar ahora` opens [Count Stock](./stock-count.md) with this Product listed.
- `product-adjust` on a counted Product the Administrator's form `Ajustar Stock` takes `Restar` or `Sumar`, `Unidades`, and `Motivo del ajuste`; `Guardar ajuste` reads `Ajuste guardado · Stock <n>`. A blank `Unidades` reads `Faltan las unidades.`, a blank reason `Falta el motivo.` Sellers see no form.
- `product-negative` negative Stock reads `<n> en Stock` in red here and on `Productos`, with `Stock negativo: salió más de lo registrado.`

## How to get to it (user POV)

- Tap the `Productos` tile on Home, then a Product in `Catálogo`.
- Open `$VELKRA_APP_URL/productos/<id>` directly.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md): unlocked as `Marta`, with `Nevera Haceb 260 L` in `Neveras` created as in [Create and duplicate a Product](./record-product.md). For the offline proof, first go offline as in [Offline app](./offline-app.md).

- **Open.** Click the `Catálogo` item `Nevera Haceb 260 L`. The heading `Nevera Haceb 260 L`, `Neveras`, the details `Marca Haceb`, `Color Blanca`, `Capacidad 260 L`, `Serializado Sí`, and the Stock `Sin contar` appear.
- **Edit.** Click `Editar datos`, change `getByLabel(/Color/)` to `Gris`, and click `Guardar cambios`: the status reads `Cambios guardados`, `Color` reads `Gris`, and `Historial de cambios` lists `Editado por Marta` above `Creado por Marta`, each with a Bogota time.
- **Photo.** Upload a JPEG on `Agregar foto` (or `Cambiar foto`): the status reads `Foto cambiada` and the image `Foto de Nevera Haceb 260 L` shows. Click `Quitar foto`: `Foto quitada` and `Sin foto.`
- **Price.** Fill `getByLabel('Precio de referencia de Nevera Haceb 260 L')` with `1450000` and click `Fijar precio`: the status reads `Precio fijado · $ 1.450.000`, the price reads `$ 1.450.000`, and the history lists `Precio fijado por Marta`. With the field empty, `Fijar precio` reads `Falta el precio.`
- **Serialized.** Click `getByRole('button', { name: 'No' })` in the `Serializado` group: `Serializado guardado`, the details read `Serializado No`, and the history lists `Serializado cambiado`.
- **Adjust.** With the Nevera counted at `3` as in [Count Stock](./stock-count.md), fill `Unidades` with `1`, `Motivo del ajuste` with `Llegó rota`, and click `Guardar ajuste` (`Restar` is preselected): `Ajuste guardado · Stock 2` and `2 en Stock`. Restar `3` more: `-1 en Stock` in red and the `Stock negativo` note.
- **Seller.** As a Seller, the Product shows no `Fijar precio`, no `Serializado` group, and no `Ajustar Stock`; `Editar datos`, the photo, and `Duplicar` work.
- **Persist.** `reload` (offline when proving offline): the details, photo, price, and history are unchanged.
- **Proof.** Snapshot and screenshot the Product before and after each change, the Seller's view, and the Product after the reload.

## Gotchas

- Lists never load photos; the Product reads its one photo when shown. A photo another Device took arrives with its next sync.
- `apps/web/e2e/catalog.e2e.ts` drives `product-edit` and `product-price` on every CI build.
