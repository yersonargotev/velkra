# Manage Transfer Accounts and Expense Categories

The Administrator's `Cuentas y categorías` screen lists the Store's Transfer Accounts and Expense Categories, active and inactive, and creates, renames, and deactivates them. Each keeps its change history: who created, renamed, or deactivated it, and when, in Bogota time. A change reaches another Device once it syncs. Sellers never see the screen.

## Sub-features

- `lists-open` opens `Cuentas y categorías` from the Home tile `Cuentas`, for Administrators only.
- `lists-create` creates a Transfer Account or an Expense Category, active.
- `lists-refuse` refuses a blank name or the name of another active item in the same list, ignoring case and accents, creating nothing.
- `lists-rename` renames an active item; Expenses already recorded show the new name.
- `lists-deactivate` asks, then deactivates an item for good: it stays listed as `Inactiva`, leaves the Expense screen, and Expenses already recorded keep it.
- `lists-history` shows each item's changes under `Historial`, oldest first.
- `lists-seller` a Seller sees no `Cuentas` tile, and `/cuentas` lands on Home.

## How to get to it (user POV)

- Tap the `Cuentas` tile on Home in an Administrator's session.
- Open `$VELKRA_APP_URL/cuentas` directly (Sellers land on Home).

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md): unlocked as the Administrator `Marta`. Every change works offline; go offline as in [Offline app](./offline-app.md) for that proof.

- **Open.** Click `getByRole('link', { name: 'Cuentas' })`. The heading `Cuentas y categorías` appears, with the region `Cuentas de transferencia` reading `Aún no hay cuentas. Los gastos se pagan en efectivo.` and the region `Categorías de gasto` listing `Servicios`, `Transporte`, `Aseo`, `Arriendo`, and `Otro`, each `Activa`.
- **Create.** In `Cuentas de transferencia`, fill `getByLabel('Nueva cuenta')` with `Nequi` and click `getByRole('button', { name: 'Agregar cuenta' })`. The status reads `Cuenta creada · Nequi` and `Nequi` is listed, `Activa`. Create `Bancolombia` the same way, and the category `Papelería` with `Nueva categoría` and `Agregar categoría`.
- **Refuse.** Click `Agregar cuenta` with the name empty: an alert reads `Falta el nombre.` Fill `nequi` and click again: the alert reads `Ya hay una cuenta activa con ese nombre.` Nothing new is listed.
- **Rename.** Click `getByRole('button', { name: 'Renombrar Nequi' })`, fill `getByLabel('Nombre nuevo')` with `Nequi tienda`, and click `Guardar nombre`. The status reads `Cuenta renombrada · Nequi tienda`.
- **History.** In the `Nequi tienda` row, click `Historial`. The list `Historial de Nequi tienda` reads `Creada como «Nequi» · Marta · <day and Bogota time>`, then `Renombrada de «Nequi» a «Nequi tienda» · Marta · …`. A starting category's `Historial` reads `Sin cambios desde que la tienda empezó.`
- **Use them.** Record an Expense in `Papelería` paid with `Nequi tienda`, as in [Record an Expense](./record-expense.md). Home lists it as `Gasto · Papelería` with `Nequi tienda` before its description.
- **Deactivate.** Back on `Cuentas`, click `getByRole('button', { name: 'Desactivar Papelería' })`, read the warning, and click `Sí, desactivar`. The status reads `Categoría desactivada · Papelería`, its row reads `Inactiva` with no buttons, and its `Historial` ends with `Desactivada · Marta · …`. The Expense screen no longer offers `Papelería`; Home still lists `Gasto · Papelería`.
- **Persist.** `reload` (offline too) and reopen `Cuentas`: every item, its state, and its history are still there.
- **Seller.** Create a Seller as in [Manage Users](./manage-users.md) and switch to him: Home has no `Cuentas` tile, and opening `/cuentas` lands on Home.
- **Proof.** Snapshot and screenshot the lists after creating, the refusal, the history after renaming, the deactivation, the Expense screen without the inactive category, and the Seller's Home.

## Gotchas

- Nothing is ever deleted and a deactivated item is not reactivated; create a new one, which may reuse an inactive item's name.
- Renaming an item to its own name records nothing and shows no history entry.
- The history names a removed User as `Usuario quitado`.
- Two offline Devices can both create the same name; both are listed once they sync. The name check covers only what the Device knows.
