# Void a Cash Movement

Tapping one of the Administrator's Cash Movements on Home opens its detail: amount, payment method or route, who was paid, description, who recorded it and when in Bogota time, and its evidence photo. The User who recorded it voids it with a reason before its Daily Close (none exist yet, so any of hers): the movement stays, marked `Anulado` with the reason, who voided it, and when, and stops counting. Nothing is deleted.

## Sub-features

- `detail-open` opens the detail from a row on Home.
- `detail-photo` shows the image `Foto del soporte` of a movement recorded with one.
- `void-refuse` refuses a void without a reason (`Falta el motivo.`).
- `void-record` voids it: the status `Movimiento anulado`, the note `Anulado · <reason>` with `Por <User> · <day and Bogota time>`, and no `Anular movimiento` button anymore.
- `void-recorder-only` another User, even another Administrator, sees no `Anular movimiento`.
- `void-persist` the void survives a reload, offline included, and Home's row reads `Anulado`.

## How to get to it (user POV)

- Tap a Cash Movement row under `Desde el último cierre` on Home.
- Open `$VELKRA_APP_URL/movimientos/<id>` directly.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md), with an Owner Withdrawal recorded with a photo as in [Record a Cash Movement](./record-cash-movement.md). Go offline as in [Offline app](./offline-app.md) for the offline proof.

- **Open.** Click the row's link, `getByRole('link', { name: /Retiro de la dueña/ })`. The heading `Retiro de la dueña` and the region `Detalle` appear, listing `Monto`, `Pagado con`, `Descripción`, and `Registrado` `Marta · <day and Bogota time>`; the region `Foto del soporte` shows the image `Foto del soporte`.
- **Refuse.** Click `Anular movimiento`, then `Sí, anular` with `Motivo` empty: the alert reads `Falta el motivo.`
- **Void.** Fill `getByLabel('Motivo')` with `Monto equivocado` and click `Sí, anular`. The status reads `Movimiento anulado`, the note reads `Anulado · Monto equivocado` and `Por Marta · …`, and `Anular movimiento` is gone.
- **Persist.** `reload` (offline too): the note is still there. `Volver`: Home's row reads `Anulado`, amount struck through.
- **Recorder only.** Create a second Administrator as in [Manage Users](./manage-users.md), switch to her, and open a movement Marta recorded and did not void: no `Anular movimiento` button.
- **Proof.** Snapshot and screenshot the detail with its photo, the refusal, the voided detail, Home's voided row, and the other Administrator's view.

## Gotchas

- A movement a confirmed [Daily Close](./daily-close.md) covers leaves Home's list, and its detail no longer offers `Anular movimiento`: the Administrator reverses it instead, as in [Reverse a closed Cash Movement](./reverse-cash-movement.md).
- A photo recorded on another Device shows `La foto aún no llega a este teléfono.` until it syncs.
- Expenses cannot be voided here; Seller voids of Expenses come with the Review List (#25).
