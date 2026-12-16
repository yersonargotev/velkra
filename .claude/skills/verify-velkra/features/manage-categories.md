# Manage Categories

The Administrator manages the Categories of Products under `Productos` → `Categorías`: each has a name, the attributes it suggests to its Products beyond brand, reference, and color, and whether its Products are Serialized by default. She creates, edits, and deactivates them; each change is a Business Event, so every Category keeps its change history. A deactivated Category stays listed as `Inactiva` and is no longer offered for Products; Products already in it keep it. Sellers never see the screen.

## Sub-features

- `categories-open` opens `Categorías` from the `Categorías` button on `Productos`, for Administrators only; Sellers see no button, and `/categorias` sends them Home.
- `categories-create` creates a Category with its suggested attributes and its Serialized default.
- `categories-refuse` refuses a blank name (`Falta el nombre.`) and the name of another active Category, ignoring case and accents (`Ya hay una categoría activa con ese nombre.`).
- `categories-edit` edits a Category's name, attributes, or Serialized default; an edit that changes nothing reads `No cambiaste ningún dato.`
- `categories-deactivate` deactivates a Category after `Sí, desactivar`.
- `categories-history` each Category's `Historial` lists every change with who made it and when, in Bogota time.

## How to get to it (user POV)

- Tap the `Productos` tile on Home, then `Categorías`.
- Open `$VELKRA_APP_URL/categorias` directly.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md): unlocked as `Marta`. For the offline proof, first go offline as in [Offline app](./offline-app.md).

- **Open.** Click `getByRole('link', { name: 'Productos' })`, then `getByRole('button', { name: 'Categorías' })`. The heading `Categorías`, the region `Categorías de productos` reading `Aún no hay categorías.`, and the form `Nueva categoría` appear.
- **Refuse.** Click `Crear categoría` with nothing filled: the alert reads `Falta el nombre.`
- **Create.** Fill `getByLabel('Nombre')` with `Neveras`, `getByLabel(/Atributos sugeridos/)` with `Capacidad, Tipo`, check `Serializados por defecto`, and click `Crear categoría`. The status reads `Categoría creada · Neveras`; its list item reads `Activa · Serializados por defecto` and `Atributos: Capacidad, Tipo`. Creating `NEVERAS` again reads `Ya hay una categoría activa con ese nombre.`
- **Edit.** Click `getByRole('button', { name: 'Editar Neveras' })`, change the attributes to `Capacidad, Puertas`, uncheck `Serializados por defecto`, and click `Guardar categoría`: the status reads `Categoría guardada · Neveras` and the item reads `Por cantidad por defecto` and `Atributos: Capacidad, Puertas`.
- **History.** Expand its `Historial`: the list `Historial de Neveras` reads `Creada como «Neveras» · Capacidad, Tipo · serializados por defecto · Marta · <Bogota time>`, then the edit.
- **Deactivate.** Create `Colchones`, click `Desactivar Colchones`, then `Sí, desactivar`: the status reads `Categoría desactivada · Colchones` and the item reads `Inactiva` without `Editar`. `Nuevo producto` no longer offers `Colchones`.
- **Persist.** `reload` (offline when proving offline) and reopen `Categorías`: both Categories and their histories are unchanged.
- **Seller.** As a Seller, `Productos` shows no `Categorías` button, and `goto $VELKRA_APP_URL/categorias` lands on Home.
- **Proof.** Snapshot and screenshot the refusal, the list after creating, after editing with its history expanded, after deactivating, and after the reload.

## Gotchas

- Categories of Products are not Expense Categories: those live under `Cuentas`.
- Attributes are typed separated by commas; blanks and repeats are dropped.
- Editing a Category's Serialized default changes every Product in it that the Administrator did not override.
- `apps/web/e2e/catalog.e2e.ts` drives `categories-create` on every CI build.
