# Create and duplicate a Product

Any User creates a Product under `Productos` → `Nuevo producto`: a name (the only required field), brand, reference, color, a Category with the attributes it suggests, and one photo, compressed on the Device. The Administrator also sets its Reference Price and whether it is Serialized (it follows its Category until she changes it); a Seller's Product waits for its price in the Administrator's Review List. A new Product starts as an Uncounted Product: `Sin contar`, never zero. `Duplicar` on a Product opens the same form filled with its description, so another color or size takes a few taps. Everything works offline.

## Sub-features

- `products-open` opens `Productos` from the Home tile, for Sellers and Administrators: the heading `Productos`, the count of Products, `Nuevo producto`, and the region `Catálogo` (`Aún no hay productos.` when empty).
- `product-create` creates a Product in a Category with its attributes; the list shows it with `Sin contar` and `Sin precio` or its price.
- `product-refuse` refuses a Product without a name with `Falta el nombre.`
- `product-photo` attaches one photo before saving (`Foto del producto adjunta · tocar para quitar`).
- `product-admin-fields` shows the Administrator the `Serializado` switch, on as her chosen Category says, and `Precio de referencia`; a Seller sees neither, only the note that an Administrator sets the price.
- `product-duplicate` `Duplicar` on a Product opens `Duplicar producto` filled with its description (no photo), and saving creates another Product.

## How to get to it (user POV)

- Tap the `Productos` tile on Home, then `Nuevo producto`.
- On a Product, tap `Duplicar`.
- Open `$VELKRA_APP_URL/productos/nuevo` or `$VELKRA_APP_URL/productos/<id>/duplicar` directly.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md): unlocked as `Marta`, with the Category `Neveras` (attribute `Capacidad`, Serialized by default) as in [Manage Categories](./manage-categories.md). For the offline proof, first go offline as in [Offline app](./offline-app.md). For a photo, a JPEG file on disk.

- **Open.** Click `getByRole('link', { name: 'Productos' })`, then `getByRole('button', { name: 'Nuevo producto' })`. The heading `Nuevo producto`, the Category buttons, the fields `Nombre`, `Marca`, `Referencia`, `Color`, `Agregar foto (opcional)`, and the note `Se crea sin contar` appear.
- **Refuse.** Click `Guardar producto`: the alert reads `Falta el nombre.`
- **Create.** Click `getByRole('button', { name: 'Neveras' })`: the field `Capacidad` appears and `getByRole('switch', { name: 'Serializado' })` is checked. Fill `Nombre` with `Nevera Haceb 260 L`, `getByLabel(/Marca/)` with `Haceb`, `getByLabel(/Color/)` with `Blanca`, and `getByLabel(/Capacidad/)` with `260 L`. Attach a photo with `upload` on the `Agregar foto` file input: the button reads `Foto del producto adjunta · tocar para quitar`. Click `Guardar producto`: `Productos` shows the status `Producto creado · Nevera Haceb 260 L` and the item `Neveras · Haceb · Blanca` with `Sin contar` and `Sin precio`.
- **Duplicate.** Open the Product and click `Duplicar`. The heading `Duplicar producto` shows `Copia de Nevera Haceb 260 L` with every field filled, `Capacidad` included, and no photo. Change `Color` to `Gris` and click `Guardar producto`: `Catálogo` lists both.
- **Administrator fields.** On `Nuevo producto`, fill `getByLabel('Precio de referencia')` with `1450000` before saving: the list shows `$ 1.450.000` instead of `Sin precio`.
- **Seller.** As a Seller, `Nuevo producto` shows no `Serializado` switch and no `Precio de referencia`, and notes `Un Administrador fija el precio de referencia`; her Product lists as `Sin precio` and appears in the Administrator's `Revisión`.
- **Persist.** `reload` (offline when proving offline) and reopen `Productos`: every Product is still listed.
- **Proof.** Snapshot and screenshot the refusal, the filled form with its photo, the list after creating, the Duplicate form, the Seller's form, and the list after the reload.

## Gotchas

- Only the name is required; Category, brand, reference, color, and attributes are optional. Tapping the chosen Category again leaves the Product without one.
- The submit button stays tappable while the name is blank, on purpose: the tap explains what is missing.
- There is no search yet (#28) and no Stock Count yet (#29): every Product reads `Sin contar`.
- `apps/web/e2e/catalog.e2e.ts` drives `product-create`, `product-duplicate`, and `product-admin-fields` on every CI build.
