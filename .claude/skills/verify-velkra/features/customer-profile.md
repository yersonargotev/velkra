# Customer profile

A Customer's screen shows their details, who captured their Data Consent and when, and their change history. Any User edits the details, and each edit joins the history. On the Customer's request, an Administrator anonymizes them: their personal data is erased on each Device as it syncs, history included, while the Customer, and so their Sales, remain.

## Sub-features

- `customer-open` opens a Customer from `Clientes`.
- `customer-edit` edits the details; the history shows the new and the earlier details.
- `customer-edit-refuse` refuses an edit that changes nothing or drops a required field.
- `customer-anonymize` asks, then erases the Customer's personal data, for Administrators only.

## How to get to it (user POV)

- Tap a Customer in the `Clientes de la tienda` list.
- Open `$VELKRA_APP_URL/clientes/<customer id>` directly.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md), with `Laura Gómez` recorded as in [Record a Customer](./record-customer.md). For the Seller's view, create a Seller as in [Manage Users](./manage-users.md). Editing and anonymizing work offline; go offline as in [Offline app](./offline-app.md) for that proof.

- **Open.** On `Clientes`, click `getByRole('button', { name: /Laura Gómez/ })`. The heading `Laura Gómez`, the region `Datos del cliente` with `3001234567`, the region `Autorización de datos` naming `Marta` and a Bogota time, and the region `Historial de cambios` with one item `Registrado por Marta` appear.
- **Refuse.** Click `Editar datos`, then `Guardar cambios` without changing anything: the alert reads `No cambiaste ningún dato.` Clear `getByLabel('Teléfono')`: `Falta el teléfono.`
- **Edit.** Fill the phone with `310 555 0000` and `getByLabel('Dirección (opcional)')` with `Calle 10 # 4-32`, and click `Guardar cambios`. The status reads `Cambios guardados`, `Datos del cliente` shows `3105550000` and the address, and the history lists `Editado por Marta` above `Registrado por Marta`, each with its details.
- **Seller.** Switch to the Seller as in [Unlock a session](./unlock-session.md) and open Laura: he can edit, and there is no `Anonimizar cliente` button. Switch back to Marta.
- **Anonymize.** Click `Anonimizar cliente`, read the warning, and click `Sí, anonimizar`. The status reads `Cliente anonimizado`, the heading reads `Cliente anonimizado`, a note says the personal data was removed and the Sales are kept, `Datos del cliente` and `Editar datos` are gone, and the history shows `Anonimizado por Marta` above two items reading `Datos eliminados`.
- **Persist.** `reload` (offline when proving offline): the Customer stays anonymized, and neither `Laura Gómez` nor `3105550000` appears on `Clientes` or the profile; the list shows `Cliente anonimizado`.
- **Proof.** Snapshot and screenshot the profile before and after editing, the Seller's view, the anonymize warning, and the profile and list after anonymizing and after the reload.

## Gotchas

- Erasure reaches another Device when it syncs, and needs a sync server to prove across two Devices; `packages/db/test/customers.test.ts` proves it on real Turso Sync, including an edit made offline before the anonymization arrived.
- History is newest first. An anonymization cannot be undone, and an anonymized Customer is never edited again.
