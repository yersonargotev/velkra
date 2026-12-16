# Manage Users

The Administrator's `Usuarios` screen lists every User the Device knows, with their role, creates Users as Administrator or Seller with a personal 4-digit PIN, and changes any User's PIN. A new User or changed PIN works on another Device once that Device syncs.

## Sub-features

- `users-open` opens `Usuarios` from the Home tile, for Administrators only.
- `users-create` creates a Seller or an Administrator and lists them.
- `users-refuse` refuses a missing name or a PIN that is not 4 digits, creating nothing.
- `users-change-pin` sets a new PIN; the old one stops unlocking.

## How to get to it (user POV)

- Tap the `Usuarios` tile on Home in an Administrator's session.
- Open `http://localhost:4174/usuarios` directly (Sellers land on Home).

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md): unlocked as the Administrator `Marta`. Creating and changing work offline too; go offline as in [Offline app](./offline-app.md) for that proof.

- **Open.** Click `getByRole('link', { name: 'Usuarios' })`. The heading `Usuarios` and the region `Usuarios de la tienda` with `Marta` appear.
- **Refuse.** Click `Crear usuario` with nothing filled. An alert reads `Falta el nombre.` Fill `getByLabel('Nombre')` with `Beto` and `getByLabel('PIN de 4 dígitos')` with `25`, click again: the alert reads `El PIN es de 4 dígitos.`
- **Create.** Click `getByRole('button', { name: 'Vendedor' })`, fill the PIN `2580`, and click `Crear usuario`. The status reads `Usuario creado · Beto` and the list shows `Beto` with `Vendedor`; the form empties.
- **Change PIN.** Click `getByRole('button', { name: 'Cambiar PIN de Beto' })`, fill `getByLabel('PIN nuevo')` with `1470`, and click `Guardar PIN`. The status reads `PIN cambiado · Beto`.
- **Prove the PIN.** Back on Home, switch to Beto as in [Unlock a session](./unlock-session.md): `2580` is refused and `1470` unlocks.
- **Persist.** `reload` and reopen `Usuarios`: Beto is still listed.
- **Proof.** Snapshot and screenshot the refusal, the list after creating, and the PIN-change confirmation.

## Gotchas

- Users are never removed or renamed yet; that is a later ticket.
- Only Administrators change PINs, their own included. A Seller who forgets his PIN asks the Administrator.
