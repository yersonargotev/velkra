# Cash Movement list

Home lists every Cash Movement on this Device that no confirmed Daily Close covers yet under `Desde el último cierre`, newest first: Expenses and the Administrator's Worker Payments, Owner Withdrawals, Owner Contributions, Internal Transfers, and Other Income, each with its Bogota time and amount. Voided ones stay listed, marked. The list reads Turso's local database, so it survives reloads, offline included.

## Sub-features

- `list-empty` shows `Aún no hay movimientos.` when there are none.
- `list-expense` shows `Gasto · <category>`, `<Bogota time> · <description>` (`<Bogota time> · <Transfer Account> · <description>` when paid from one), and `− $ <amount>`. A renamed category or account shows its current name.
- `list-movement` shows the kind (`Pago a trabajador · <worker>`, `Retiro de la dueña`, `Aporte de la dueña`, `Traslado`, `Otro ingreso`), `<Bogota time> · <Transfer Account> · <description>` (cash goes unsaid; a `Traslado` reads `<source> → <destination>`), and the amount: `− $` leaving the Register, `+ $` entering it, bare `$` for a `Traslado`. Each is a link to its detail, as in [Void a Cash Movement](./void-cash-movement.md).
- `list-voided` a voided movement reads `<Bogota time> · Anulado · …` with its amount struck through; a voided Expense reads `Anulado · <reason>` below its details, its amount struck through, as in [Void an Expense](./void-expense.md).
- `list-closed` once a [Daily Close](./daily-close.md) is confirmed, what it covered leaves the list; the Administrator finds it under `Ver movimientos de cierres anteriores`, as in [Reverse a closed Cash Movement](./reverse-cash-movement.md).
- `list-order` puts the newest first, Expenses and other movements interleaved.
- `list-persist` keeps every row after a reload, offline included.

## How to get to it (user POV)

- Open Home (`$VELKRA_APP_URL/`).
- Record an Expense or a Cash Movement; Home opens with it at the top.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md). A fresh session has no Cash Movements.

- **Empty.** Run `playwright-cli -s=$VELKRA_SESSION snapshot`. The region `Desde el último cierre` contains the paragraph `Aún no hay movimientos.`.
- **Rows.** Record the Expense `Taxi al banco` as in [Record an Expense](./record-expense.md), then the Other Income `Venta de cartón` as in [Record a Cash Movement](./record-cash-movement.md). The snapshot lists `Otro ingreso` with `Venta de cartón` and `+ $ …` first, then `Gasto · Transporte`.
- **Bogota time.** Run `TZ=America/Bogota date +'%-I:%M'` in a terminal. Each row's time matches it, even though the browser runs in `Asia/Tokyo`.
- **Voided.** Void a movement as in [Void a Cash Movement](./void-cash-movement.md) and go back: its row reads `Anulado`.
- **Persist.** Go offline as in [Offline app](./offline-app.md) if not already, then run `playwright-cli -s=$VELKRA_SESSION reload` and `snapshot`. Every row is still listed, in the same order.
- **Proof.** Save the snapshot and screenshot after the reload.

## Gotchas

- Each session is a new Device with an empty database. Records from an earlier session never appear; that is expected.
- Times use Bogota whatever the browser's zone. A time that matches the browser's zone instead is a failure.
- Expense rows are not links yet; only the Administrator's Cash Movements open a detail. An Expense is voided from its row's `Anular` instead.
