# Manage Users

The Administrator's `Usuarios` screen lists every User the Device knows, with their role, creates Users as Administrator or Seller with a personal 4-digit PIN, changes any User's PIN, and removes a departed User. A new User, a changed PIN, or a removal takes effect on another Device once that Device syncs; what a removed User recorded is kept.

## Sub-features

- `users-open` opens `Usuarios` from the Home tile, for Administrators only.
- `users-create` creates a Seller or an Administrator and lists them.
- `users-refuse` refuses a missing name or a PIN that is not 4 digits, creating nothing.
- `users-change-pin` sets a new PIN; the old one stops unlocking.
- `users-remove` asks before removing another User, then drops them from the list and from `¿Quién usa el teléfono?`; their records stay. The Administrator's own row has no `Quitar` button. What they record after the removal, on a Device that has not synced it, is flagged in the [Review List](./review-list.md).

## How to get to it (user POV)

- Tap the `Usuarios` tile on Home in an Administrator's session.
- Open `$VELKRA_APP_URL/usuarios` directly (Sellers land on Home).

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md): unlocked as the Administrator `Marta`. Creating and changing work offline too; go offline as in [Offline app](./offline-app.md) for that proof.

- **Open.** Click `getByRole('link', { name: 'Usuarios' })`. The heading `Usuarios` and the region `Usuarios de la tienda` with `Marta` appear.
- **Refuse.** Click `Crear usuario` with nothing filled. An alert reads `Falta el nombre.` Fill `getByLabel('Nombre')` with `Beto` and `getByLabel('PIN de 4 dígitos')` with `25`, click again: the alert reads `El PIN es de 4 dígitos.`
- **Create.** Click `getByRole('button', { name: 'Vendedor' })`, fill the PIN `2580`, and click `Crear usuario`. The status reads `Usuario creado · Beto` and the list shows `Beto` with `Vendedor`; the form empties.
- **Change PIN.** Click `getByRole('button', { name: 'Cambiar PIN de Beto' })`, fill `getByLabel('PIN nuevo')` with `1470`, and click `Guardar PIN`. The status reads `PIN cambiado · Beto`.
- **Prove the PIN.** Back on Home, switch to Beto as in [Unlock a session](./unlock-session.md): `2580` is refused and `1470` unlocks.
- **Persist.** `reload` and reopen `Usuarios`: Beto is still listed.
- **Remove.** Switch to Beto, record an Expense, and switch back to Marta. On `Usuarios`, click `getByRole('button', { name: 'Quitar a Beto' })`, read the warning, and click `Sí, quitar`. The status reads `Usuario quitado · Beto` and Beto leaves the list. `Cambiar usuario` no longer lists Beto, and Home still shows Beto's Expense. Do this offline too, then `reload`: Beto stays removed.
- **Proof.** Snapshot and screenshot the refusal, the list after creating, the PIN-change confirmation, and the list and Home after removing.

## Gotchas

- Users are never renamed yet. A removed User is not restored; create them again with a new PIN.
- A removed User's open session on another Device locks when that Device syncs the removal (`apps/web/e2e/revocation.e2e.ts`); its two-Device proof needs a sync server, as in [Device status](./device-status.md).
- Only Administrators change PINs, their own included. A Seller who forgets his PIN asks the Administrator.
