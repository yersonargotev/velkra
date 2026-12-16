# Record a Cash Movement

The Administrator records the Cash Movements Sellers cannot: a Worker Payment (`Pago a trabajador`), an Owner Withdrawal (`Retiro de la dueña`), an Owner Contribution (`Aporte de la dueña`), an Internal Transfer (`Traslado`), or Other Income (`Otro ingreso`). Each takes an amount and exactly one payment method, cash or one active Transfer Account; a `Traslado` takes where the money leaves and where it enters instead. A Worker Payment names who was paid, Other Income requires a description, and any of them may carry a compressed evidence photo. An incomplete one is refused with the reason, and nothing is recorded. Sellers never see the screen.

## Sub-features

- `movement-open` opens `Movimiento de caja` from the Home tile `Movimiento`, for Administrators only.
- `movement-kinds` each kind asks for its own fields: `Pagado a` and `Pagado con` for `Pago a trabajador`; `Pagado con` for `Retiro de la dueña`; `Recibido en` for `Aporte de la dueña` and `Otro ingreso`; `Sale de` and `Entra a` for `Traslado`.
- `movement-record` records it and returns to Home with `<kind> registrado · $ <amount>`.
- `movement-photo` attaches an evidence photo (`Adjuntar foto del soporte (opcional)`), which reads `Foto del soporte adjunta · tocar para quitar` until tapped again.
- `movement-refuse` refuses a missing amount, a Worker Payment without `Pagado a`, Other Income without a description, and a `Traslado` into where it comes from.
- `movement-seller` a Seller sees no `Movimiento` tile, and `/movimientos/nuevo` lands on Home.

## How to get to it (user POV)

- Tap the `Movimiento` tile on Home in an Administrator's session.
- Open `$VELKRA_APP_URL/movimientos/nuevo` directly (Sellers land on Home).
- Tap `Registrar otro ingreso` on a Supplier Return beyond its Payable: the form opens as `Otro ingreso` with the amount and `Devolución a <Supplier>` filled (see [Return products to a Supplier and void a Purchase](./purchase-corrections.md)).

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md): unlocked as the Administrator `Marta`. For a `Traslado` and transfer payments, create the Transfer Account `Nequi` as in [Manage Transfer Accounts and Expense Categories](./manage-accounts-and-categories.md). Every kind works offline; go offline as in [Offline app](./offline-app.md) for that proof.

- **Open.** Click `getByRole('link', { name: 'Movimiento' })`. The heading `Movimiento de caja` appears with the group `Tipo`, where `Pago a trabajador` is pressed, and the group `Pagado con`, where `Efectivo` is pressed.
- **Refuse.** Click `getByRole('button', { name: /Registrar movimiento/ })` with nothing filled: an alert reads `Falta el monto.` Fill `getByLabel('Monto del movimiento')` with `60000` and click again: `Falta a quién se le pagó.`
- **Worker Payment.** Fill `getByLabel('Pagado a')` with `Luis` and record. Home shows the status `Pago a trabajador registrado · $ 60.000` and the row `Pago a trabajador · Luis` with `− $ 60.000`.
- **Other Income.** Open the screen, click `Otro ingreso`, fill the amount `15000`, and record: the alert reads `Falta la descripción.` Fill `getByLabel('Descripción')` with `Venta de cartón` and record: `Otro ingreso registrado · $ 15.000`, row `+ $ 15.000`.
- **Traslado.** Click `Traslado`: the groups `Sale de` (`Efectivo` pressed) and `Entra a` (`Nequi` pressed) appear. Click `getByRole('group', { name: 'Entra a' }).getByRole('button', { name: 'Efectivo' })`, fill `500000`, and record: the alert reads `El traslado debe ir a otra cuenta.` Pick `Nequi` under `Entra a` again and record: the row reads `Efectivo → Nequi` and `$ 500.000`.
- **Owner Contribution.** Click `Aporte de la dueña`: the group `Recibido en` appears. Record `100000`: the row reads `+ $ 100.000`.
- **Photo.** Click `Retiro de la dueña`, fill `200000`, then click `getByText('Adjuntar foto del soporte (opcional)')` and answer the file chooser with `playwright-cli -s=$VELKRA_SESSION upload <an image file>` (any JPEG or PNG, such as one of this run's screenshots). The button `Foto del soporte adjunta · tocar para quitar` appears with a thumbnail. Record it, then open its row: the detail shows the image `Foto del soporte`, as in [Void a Cash Movement](./void-cash-movement.md).
- **Seller.** Create a Seller as in [Manage Users](./manage-users.md) and switch to him: Home has no `Movimiento` tile, and opening `/movimientos/nuevo` lands on Home.
- **Proof.** Snapshot and screenshot each kind's filled form, each refusal, Home after recording, the Seller's Home, and Home after an offline reload.

## Gotchas

- The submit button stays tappable while the form is incomplete, on purpose: the tap explains what is missing.
- Picking `Traslado` with a Transfer Account active moves `Entra a` to the first account, so a transfer never starts into its own source. Without any account, both read `Efectivo` and recording is refused.
- `Descripción` reads `(opcional)` for every kind but `Otro ingreso`.
- Expenses stay on the `Gasto` screen, for every User; this screen never records one.
