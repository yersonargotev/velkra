# Expense list

Home lists every Expense recorded on this Device under `Desde el último cierre`, newest first, each with its category, Bogota time, description, and amount. The list reads Turso's local database, so it survives reloads, offline included.

## Sub-features

- `list-empty` shows `Aún no hay movimientos.` when there are no Expenses.
- `list-row` shows `Gasto · <category>`, `<Bogota time> · <description>` (`<Bogota time> · <Transfer Account> · <description>` when paid from one), and `− $ <amount>`. A renamed category or account shows its current name.
- `list-order` puts the newest Expense first.
- `list-persist` keeps every Expense after a reload, offline included.
- `list-voided` keeps a voided Expense listed, reading `Anulado · <reason>` with its amount struck through ([Void an Expense](./void-expense.md)).

## How to get to it (user POV)

- Open Home (`$VELKRA_APP_URL/`).
- Record an Expense; Home opens with it at the top.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md). A fresh session has no Expenses.

- **Empty.** Run `playwright-cli -s=$VELKRA_SESSION snapshot`. The region `Desde el último cierre` contains the paragraph `Aún no hay movimientos.`.
- **Rows.** Record two Expenses as in [Record an Expense](./record-expense.md), `Taxi al banco` then `Recibo de luz`. The snapshot lists `Recibo de luz` first.
- **Bogota time.** Run `TZ=America/Bogota date +'%-I:%M'` in a terminal. Each row's time matches it, even though the browser runs in `Asia/Tokyo`.
- **Persist.** Go offline as in [Offline app](./offline-app.md) if not already, then run `playwright-cli -s=$VELKRA_SESSION reload` and `snapshot`. Both rows are still listed, in the same order.
- **Proof.** Save the snapshot and screenshot after the reload.

## Gotchas

- Each session is a new Device with an empty database. Expenses from an earlier session never appear; that is expected.
- Times use Bogota whatever the browser's zone. A time that matches the browser's zone instead is a failure.
