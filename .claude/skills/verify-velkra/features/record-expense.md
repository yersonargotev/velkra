# Record an Expense

A User records a routine Store cost: amount first, an active Expense Category with one tap, exactly one payment method (cash or one active Transfer Account), and a description. An incomplete Expense is refused with the reason, and nothing is recorded.

## Sub-features

- `expense-open` opens the Expense screen from Home.
- `expense-record` records a cash Expense and returns to Home with a confirmation.
- `expense-transfer` records an Expense paid from one Transfer Account instead of cash.
- `expense-refuse` refuses a missing amount or description and stays on the screen.
- `expense-back` returns to Home without recording.

## How to get to it (user POV)

- Tap the `Gasto` tile on Home.
- Open `$VELKRA_APP_URL/gasto` directly.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md). For the offline proof, first go offline as in [Offline app](./offline-app.md).

- **Open.** Run `playwright-cli -s=$VELKRA_SESSION click "getByRole('link', { name: 'Gasto' })"`. The heading `Gasto` and the text `Una sola forma de pago` appear; `Servicios` is pressed and `Efectivo` is pressed.
- **Enter the amount.** Run `playwright-cli -s=$VELKRA_SESSION fill "getByLabel('Monto del gasto')" 12000`. The textbox shows `12.000` and the submit button reads `Registrar gasto · $ 12.000`.
- **Pick a category.** Run `playwright-cli -s=$VELKRA_SESSION click "getByRole('button', { name: 'Transporte' })"`. `Transporte` is pressed and `Servicios` is not.
- **Describe it.** Run `playwright-cli -s=$VELKRA_SESSION fill "getByLabel('Descripción')" "Taxi al banco"`.
- **Record.** Save a screenshot, then run `playwright-cli -s=$VELKRA_SESSION click "getByRole('button', { name: /Registrar gasto/ })"`. Home shows the status `Gasto registrado · $ 12.000` and the list item `Gasto · Transporte`.
- **Pay from a Transfer Account.** Create the Transfer Account `Nequi` as in [Manage Transfer Accounts and Expense Categories](./manage-accounts-and-categories.md). On the Expense screen, `Pagado con` offers `Efectivo` and `Nequi`; click `getByRole('button', { name: 'Nequi' })`: `Nequi` is pressed and `Efectivo` is not. Record it: Home lists it with `Nequi · <description>`.
- **Refuse.** Open the Expense screen again, fill only the amount `5000`, and click `Registrar gasto`. An alert reads `Falta la descripción.` and the heading `Gasto` stays. Clear the amount instead and the alert reads `Falta el monto.`.
- **Back.** Click `getByRole('button', { name: 'Volver' })`. Home appears and the list did not change.
- **Proof.** Snapshot and screenshot the filled form and Home after recording; reload and snapshot again as in [Cash Movement list](./cash-movement-list.md).

## Gotchas

- The submit button stays tappable while the form is incomplete, on purpose: the tap explains what is missing. Do not wait for it to become enabled.
- The amount accepts digits only. Typing `12.000` or `12,000` stores `12000`.
- Categories and Transfer Accounts come from the Administrator's lists: a fresh Store has the five starting categories and no Transfer Account, so `Pagado con` shows only `Efectivo` until one is created. Inactive ones are not offered.
- The prototype also shows a photo button and an offline indicator. They are not built yet; do not report their absence as a failure of this feature.
