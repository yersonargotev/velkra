# Unlock a session

Every screen but `Vincular este teléfono` needs an unlocked session: a User picks their name and types their personal 4-digit PIN, verified offline against the PIN hashes the Device last synced. A Device that knows no Users, which happens only in an empty Store, first asks for the Store's Administrator. Users switch on a shared Device with `Cambiar usuario`, and a session locks after 10 idle minutes. Sellers never see Administrator-only screens.

## Sub-features

- `first-administrator` creates the Store's first Administrator on a Device with no Users and unlocks her session.
- `unlock` unlocks a User's session with their PIN, offline included, and refuses a wrong PIN.
- `switch` locks the session from Home with `Cambiar usuario` and unlocks another User, without re-enrolling.
- `idle-lock` locks the session after 10 minutes without a tap or key.
- `seller-hidden` hides `Vincular teléfono`, `Usuarios`, `Teléfonos`, `Actividad`, `Revisión`, and the `Categorías` button on `Productos` from Sellers and sends `/usuarios`, `/nuevo-telefono`, `/telefonos`, `/actividad`, `/revision`, and `/categorias` to Home.
- `reload` keeps the session across a reload of the same tab.

## How to get to it (user POV)

- Enroll a Device in an empty Store: the screen `Crea el Administrador` appears.
- Open the app on an enrolled Device in a new tab, or after it locked: the screen `¿Quién usa el teléfono?` appears.
- Tap `Cambiar usuario` on Home.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md) up to enrolling; the API runs without `SYNC_URL`, so the Device knows no Users.

- **First Administrator.** After `Vincular`, the heading `Crea el Administrador` appears. Fill `getByLabel('Nombre')` with `Marta`, `getByLabel('PIN de 4 dígitos')` with `4821`, and `getByLabel('Repite el PIN')` with `4820`; click `Crear y entrar`. An alert reads `Los PIN no coinciden.` Fix it to `4821` and click again: Home shows `Marta · Administrador`, the tiles `Vincular teléfono`, `Usuarios`, `Teléfonos`, `Actividad`, and `Revisión`.
- **Seller.** Create the Seller `Beto` with PIN `2580` as in [Manage Users](./manage-users.md), and return Home.
- **Offline.** Go offline as in [Offline app](./offline-app.md) and `reload`. Home stays unlocked as Marta.
- **Switch.** Click `getByRole('button', { name: 'Cambiar usuario' })`. The heading `¿Quién usa el teléfono?` lists `Beto` and `Marta` with their roles. Click `getByRole('button', { name: 'Beto', exact: true })`: `Hola, Beto` and a keypad appear.
- **Wrong PIN.** Click the keypad buttons `1`, `1`, `1`, `1`. An alert reads `PIN incorrecto. Intenta de nuevo.` and the dots empty.
- **Unlock.** Click `2`, `5`, `8`, `0`. Home shows `Beto · Vendedor`, with only the `Gasto`, `Clientes`, `Productos`, and `Contar` tiles.
- **Seller hidden.** `goto $VELKRA_APP_URL/usuarios` lands on Home; so do `/nuevo-telefono`, `/telefonos`, `/actividad`, `/revision`, and `/categorias`.
- **Record.** Record an Expense as in [Record an Expense](./record-expense.md); it is Beto's.
- **Idle lock.** `run-code "async page => { await page.clock.setFixedTime(Date.now() + 10 * 60_000 + 1_000) }"`. Within 5 seconds, `¿Quién usa el teléfono?` appears.
- **Proof.** Snapshot and screenshot the first-Administrator form, the user list, the wrong-PIN alert, the Seller's Home, and the locked screen.

## Gotchas

- The PIN is checked on the fourth digit, with a deliberately slow hash: `Verificando…` shows for up to a second on a phone.
- The session lives in the tab's sessionStorage: a reload keeps it, a new tab (`tab-new`) asks for a PIN again.
- Without `SYNC_URL`, every enrolled Device has its own Users: a second Device asks for its own first Administrator. With sync, a newly enrolled Device receives the Store's Users on its first pull, and a new User or changed PIN reaches another Device only once it syncs (`apps/web/e2e/sessions.e2e.ts`).
- The idle rule's boundary (9:59 open, 10:00 locked) is proven by `packages/db/test/access.test.ts`; the browser proof only needs the lock to happen.
