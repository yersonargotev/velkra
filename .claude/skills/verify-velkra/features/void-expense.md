# Void an Expense

A Seller voids her own Expense, and an Administrator any Expense, from Home's list with a reason. The Expense stays listed, marked `Anulado · <reason>` with its amount struck through; nothing is deleted. A Seller's void goes to the Administrator's [Review List](./review-list.md). Voiding works offline.

## Sub-features

- `void-open` shows `Anular` (`Anular gasto <description>`) on the Seller's own Expenses and on every Expense for an Administrator; a Seller sees none on another User's Expense, and a voided Expense has none.
- `void-refuse` refuses a blank reason with `Falta el motivo.`, voiding nothing.
- `void-cancel` `Cancelar` closes the form, voiding nothing.
- `void-record` `Sí, anular` marks the row `Anulado · <reason>` and strikes its amount.
- `void-persist` the void survives a reload, offline included.

## How to get to it (user POV)

- On Home, tap `Anular` on an Expense in `Desde el último cierre` ([Cash Movement list](./cash-movement-list.md)).

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md). Create the Seller `Beto` (PIN `2580`) as in [Manage Users](./manage-users.md).

- **Own only.** As Marta, record `Taxi`. Switch to Beto as in [Unlock a session](./unlock-session.md): `Taxi`'s row has no `Anular` button. Go offline as in [Offline app](./offline-app.md) and record `5000` `Agua` as in [Record an Expense](./record-expense.md): its row has `Anular`.
- **Refuse.** Click `getByRole('button', { name: 'Anular gasto Agua' })`, then `Sí, anular` with no reason: the alert reads `Falta el motivo.` Click `Cancelar`: the row is unchanged.
- **Void.** Click `Anular gasto Agua` again, fill `getByLabel('Motivo de la anulación')` with `Repetido`, and click `Sí, anular`. The row reads `Anulado · Repetido`, its amount is struck through, and it has no `Anular` button.
- **Persist.** Still offline, `reload` and unlock as Beto: the row still reads `Anulado · Repetido`.
- **Administrator.** Switch to Marta: `Taxi` has `Anular`; `Agua` has none.
- **Proof.** Snapshot and screenshot the refusal, the row before and after voiding, and the row after the reload.

## Gotchas

- An Expense a confirmed [Daily Close](./daily-close.md) covers leaves Home's list, so it can no longer be voided there. A void another phone recorded before the close but synced after it gives the money back in the next close.
- Two offline Devices may void the same Expense; the earlier void stands, and the list shows its reason.
