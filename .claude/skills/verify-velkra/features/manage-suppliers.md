# Manage Suppliers

The Administrator's `Proveedores` screen, reached from `Compras`, lists the Store's Suppliers by name and records and edits them: a name and a phone (required), an optional NIT, and notes. Each Supplier shows what the Store owes it (`Por pagar $ <n>`, the sum of its open Payables' balances after [Supplier Payments](./pay-suppliers.md), or `Sin saldo por pagar`) and keeps its change history. Sellers never see the screen. Everything works offline.

## Sub-features

- `suppliers-open` opens `Proveedores` from the `Proveedores` button on `Compras` (Home tile `Compras`), for Administrators only.
- `suppliers-create` `Nuevo proveedor` with `Nombre`, `Teléfono`, `NIT (opcional)`, and `Notas (opcional)`; `Crear proveedor` reads `Proveedor creado · <name>` and lists it with its phone and `NIT <nit>`.
- `suppliers-refuse` a blank name reads `Falta el nombre.`, a blank phone `Falta el teléfono.`, and a phone without 7 to 15 digits `El teléfono debe tener entre 7 y 15 dígitos.`; nothing is recorded.
- `suppliers-edit` `Editar <name>` opens the same fields in the form `Editar <name>`; `Guardar proveedor` reads `Proveedor guardado · <name>`, and saving with nothing changed reads `No cambiaste ningún dato.`
- `suppliers-history` `Historial` lists `Creado como «<name>» · <phone> · NIT … · <notes> · <User> · <day and Bogota time>`, then each `Editado como …`.
- `suppliers-debt` after a Purchase (see [Receive a Purchase](./receive-purchase.md)) its Supplier reads `Por pagar $ <total>`.
- `suppliers-seller` a Seller sees no `Compras` tile, and `/proveedores` lands on Home.

## How to get to it (user POV)

- Tap the `Compras` tile on Home in an Administrator's session, then `Proveedores`.
- `Crear proveedor` on `Recibir compra` while the Store has no Supplier.
- Open `$VELKRA_APP_URL/proveedores` directly (Sellers land on Home).

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md): unlocked as `Marta`. For the offline proof, first go offline as in [Offline app](./offline-app.md).

- **Open.** Click `getByRole('link', { name: 'Compras' })`, then `getByRole('button', { name: 'Proveedores' })`: the heading `Proveedores` and `Aún no hay proveedores.`
- **Refuse.** Click `Crear proveedor` with the fields empty: the alert reads `Falta el nombre.` Fill `Nombre` with `Distribuidora Andina` and `Teléfono` with `12`: `El teléfono debe tener entre 7 y 15 dígitos.`
- **Create.** Fill `Teléfono` with `310 555 1234` and `NIT` with `900123456-7`, click `Crear proveedor`: `Proveedor creado · Distribuidora Andina`, listed with `3105551234 · NIT 900123456-7` and `Sin saldo por pagar`.
- **Edit.** Click `Editar Distribuidora Andina`, fill `Notas` in the form `Editar Distribuidora Andina` with `Entrega los martes`, click `Guardar proveedor`: `Proveedor guardado · Distribuidora Andina`, and the row shows the notes. `Historial` lists the creation, then `Editado como «Distribuidora Andina» · … · Entrega los martes · Marta · …`.
- **Persist.** `reload` (offline when proving offline), unlock, reopen `Proveedores`: the Supplier, its notes, and its history are still there.
- **Seller.** Switch to a Seller (see [Manage Users](./manage-users.md)): Home has no `Compras` tile, and `goto $VELKRA_APP_URL/proveedores` lands on Home.
- **Proof.** Snapshot and screenshot the empty list, the refusal, the list after creating, the edit with its history, the list after the reload, and the Seller's Home.

## Gotchas

- Suppliers are change events: nothing is deleted, and two offline edits both stay in the history; the later Device time wins.
- The `Editar` form reuses the labels `Nombre`, `Teléfono`, `NIT`, and `Notas`; scope to the form `Editar <name>` while it is open.
