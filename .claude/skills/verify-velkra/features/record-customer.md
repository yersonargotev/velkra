# Record a Customer

Any User records a Customer with a name, a phone number, and Data Consent, which the Customer gives after reading the privacy text on the screen. Address and identity document are optional. A Customer without the required data is refused with the reason, and nothing is recorded.

## Sub-features

- `customers-open` opens `Clientes` from the Home tile, for Sellers and Administrators.
- `customer-record` records a Customer with Data Consent and lists them by name.
- `customer-refuse` refuses a missing name, a missing or malformed phone, or missing Data Consent.
- `customer-back` returns to `Clientes` without recording.

## How to get to it (user POV)

- Tap the `Clientes` tile on Home, then `Nuevo cliente`.
- Open `$VELKRA_APP_URL/clientes/nuevo` directly.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md). For the offline proof, first go offline as in [Offline app](./offline-app.md).

- **Open.** Click `getByRole('link', { name: 'Clientes' })`. The heading `Clientes`, the button `Nuevo cliente`, and the region `Clientes de la tienda` appear; an empty Store reads `Aún no hay clientes.`
- **Read the privacy text.** Click `getByRole('button', { name: 'Nuevo cliente' })`. The heading `Nuevo cliente` and the region `Aviso de privacidad` appear, with the checkbox `El cliente leyó el aviso y autoriza el tratamiento de sus datos` unchecked.
- **Refuse.** Click `Registrar cliente` with nothing filled: the alert reads `Falta el nombre.` Fill `getByLabel('Nombre')` with `Laura Gómez`: the alert reads `Falta el teléfono.` Fill `getByLabel('Teléfono')` with `12 34`: `El teléfono debe tener entre 7 y 15 dígitos.` Fill it with `300 123 4567`: `Falta la autorización de datos del cliente.` The heading `Nuevo cliente` stays.
- **Record.** Check the consent checkbox, fill `getByLabel('Documento de identidad (opcional)')` with `52123456`, and click `Registrar cliente`. `Clientes` shows the status `Cliente registrado · Laura Gómez` and the list item `Laura Gómez` with `3001234567`.
- **Persist.** `reload` (offline when proving offline) and reopen `Clientes`: Laura is still listed.
- **Back.** On `Nuevo cliente`, click `getByRole('button', { name: 'Volver' })`: `Clientes` appears and the list did not change.
- **Proof.** Snapshot and screenshot the privacy text with the refusal, the filled form, and the list after recording and after the reload.

## Gotchas

- The phone is stored as digits: spaces, dashes, dots, and parentheses are dropped, and a leading `+` is kept.
- The privacy text is a placeholder until the Store's adviser supplies the final wording (`apps/web/src/features/customers/record-customer/privacy-notice.ts`); report its wording, not its presence, as out of scope.
- The submit button stays tappable while the form is incomplete, on purpose: the tap explains what is missing.
- There is no Customer search yet. A Sale picks or records its Customer only for a Pending Delivery (see [Pending Deliveries](./pending-deliveries.md)).
