# Pay Suppliers and view Payables

The Administrator's `Por pagar` screen, reached from `Compras`, shows what the Store owes: `Total por pagar`, the region `Por proveedor` with each Supplier's open balance, its count of open Payables, and any Supplier Advance it holds (`Anticipo $ <n>`), and the region `Cuentas por pagar` with each open Payable, soonest due first and undated ones last, marked `Vencida hace <n> días`, `Vence hoy`, `Vence mañana`, `Vence en <n> días` (within 7 days), or `Sin fecha`. `Pago a proveedor` records a Supplier Payment toward exactly one Payable, or an `Anticipo` before the products arrive, from the Register (`Caja`: cash or a Transfer Account, counted in the Daily Close under `Pagos a proveedores`) or `Fuera de caja` with who paid, which stays out of the close. A Payable never goes below zero: what is paid beyond its balance is held as the Supplier's advance, which the Administrator applies to the Purchase that later receives the products. Sellers never see any of it. Everything works offline.

## Sub-features

- `payables-open` `Compras` → `Por pagar` opens the heading `Por pagar` with `Total por pagar`, `Registrar pago`, `Por proveedor` (`No se le debe nada a ningún proveedor.` when empty), and `Cuentas por pagar` (`No hay cuentas por pagar.`).
- `payables-row` each open Payable is an article named `<Supplier> · $ <balance>` with `Compra del <day and Bogota time>` (an Opening Payable reads `Saldo inicial del arranque` and has no `Ver compra`), `Valor $ <amount> · Pagado $ <paid>`, `Vence <dd/mm/yyyy>` when dated, its marker, `Ver compra` (opens the Purchase), and `Pagar`.
- `payables-order` rows sort by due date, undated last; `Por proveedor` sorts by balance, most owed first. The markers count Bogota dates.
- `payment-form` `Pago a proveedor`: `Proveedor`, `Paga` (one button per open Payable, `Compra del <date>` or `Saldo inicial del arranque` · `Saldo $ <n>`, then `Anticipo` · `La mercancía aún no llega`), `Monto del pago`, `Pagado desde` `Caja` (`Sale de` `Efectivo` or a Transfer Account) or `Fuera de caja` (`Quién pagó`). Above a Payable's balance it reads `Se pagan $ <balance> de la cuenta y $ <excess> quedan como anticipo de <Supplier>.`
- `payment-refuse` no Supplier reads `Elige el proveedor.`, nothing picked under `Paga` `Elige qué pagas.`, no amount `Falta el monto.`, `Fuera de caja` without who paid `Falta quién pagó.`; nothing is recorded.
- `payment-confirm` `Registrar pago · $ <n>` returns to where it started (the Purchase or `Por pagar`) with `Pago registrado · $ <n>`, `Pago registrado · $ <applied> y anticipo de $ <excess>`, or `Anticipo registrado · $ <n>`.
- `purchase-payable` a Purchase's region `Por pagar` shows the balance, `Valor … · Pagado …` once paid, `Vence …`, `Sin fecha de pago`, or `Pagada`, the list `Pagos` (`Efectivo`, a Transfer Account, `Fuera de caja · <who>`, or `Anticipo aplicado`, with the User and Bogota time), `Pagar`, and, when its Supplier holds an advance, `Aplicar anticipo · $ <n>`, which reads `Anticipo aplicado · $ <n>`.
- `payment-close` a Register payment shows in `Cierre` as `Pagos a proveedores − $ <n>` under its payment method; one `Fuera de caja` does not.
- `payables-seller` a Seller sees no `Compras` tile, and `/por-pagar` and `/por-pagar/pago` land on Home; a Purchase a Seller opens shows no `Por pagar`, `Pagar`, or `Aplicar anticipo`.
- `payables-pending-costs` a Purchase pending costs has no Payable: it is absent from `Por pagar` and `Paga` until the Administrator completes its costs (see [Receive a Purchase](./receive-purchase.md)).

## How to get to it (user POV)

- Tap `Compras` on Home in an Administrator's session, then `Por pagar`; `Registrar pago` or a row's `Pagar` opens the payment.
- `Pagar` on a Purchase (`Compras` → a received Purchase).
- Open `$VELKRA_APP_URL/por-pagar` or `$VELKRA_APP_URL/por-pagar/pago` directly (Sellers land on Home).

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md): unlocked as `Marta`, with the Transfer Account `Nequi` as in [Manage Transfer Accounts and Expense Categories](./manage-accounts-and-categories.md), the Suppliers `Distribuidora Andina` and `Muebles Roma` as in [Manage Suppliers](./manage-suppliers.md), and three Purchases received as in [Receive a Purchase](./receive-purchase.md): from Andina `$ 2.000.000` due a past date, from Andina `$ 1.000.000` with no due date, and from Roma `$ 800.000` due within the week. For the offline proof, first go offline as in [Offline app](./offline-app.md).

- **Open.** `Compras` → `Por pagar`: `Total por pagar $ 3.800.000`; `Por proveedor` lists Andina `$ 3.000.000` (`2 cuentas abiertas`) then Roma; `Cuentas por pagar` lists Andina's dated one (`Vencida hace …`), Roma's (`Vence en … días`), then Andina's undated one (`Sin fecha`).
- **Refuse.** `Registrar pago`, then `Registrar pago` in the footer: `Elige el proveedor.` Select Andina: `Elige qué pagas.` Pick its overdue Payable: `Falta el monto.`
- **Register payment.** Fill `Monto del pago` with `500000`, `Sale de` `Nequi`, `Registrar pago · $ 500.000`: `Pago registrado · $ 500.000`; the row reads `Distribuidora Andina · $ 1.500.000`, `Pagado $ 500.000`.
- **Overpay outside.** That row's `Pagar`, `Monto del pago` `1600000`: `Se pagan $ 1.500.000 de la cuenta y $ 100.000 quedan como anticipo de Distribuidora Andina.` `Fuera de caja`, `Quién pagó` `Marta, de su cuenta`, confirm: `Pago registrado · $ 1.500.000 y anticipo de $ 100.000`. The row is gone; `Por proveedor` reads Andina `1 cuenta abierta · Anticipo $ 100.000`.
- **Advance.** `Registrar pago`, Roma, `Anticipo`, `300000` from cash: `Anticipo registrado · $ 300.000`.
- **Apply.** `Ver compra` on Andina's undated row: `Aplicar anticipo · $ 100.000`; tap it: `Anticipo aplicado · $ 100.000`, `Por pagar $ 900.000`, and `Pagos` lists `Anticipo aplicado`. `Pagar` there opens the form with the Payable picked.
- **Close.** `Cierre`: under `Efectivo`, `Pagos a proveedores − $ 300.000`; under `Nequi`, `Pagos a proveedores − $ 500.000`; the payment `Fuera de caja` is absent.
- **Persist.** `reload` (offline when proving offline), unlock, reopen `Por pagar`: the same totals and rows.
- **Seller.** Switch to a Seller: no `Compras` tile; `goto $VELKRA_APP_URL/por-pagar` lands on Home.
- **Proof.** Snapshot and screenshot `Por pagar` before paying, each refusal, the form with the overpayment note, each confirmation, the Purchase with its payments, the close, the view after the reload, and the Seller's Home.

## Gotchas

- Due markers count from when the screen opened, in Bogota dates; `dueStatus` in [the core tests](../../../../packages/db/test/supplier-payments.test.ts) proves the day boundary with a fixed clock.
- A Payable already paid refuses another payment (`Esa cuenta ya está pagada. Registra un anticipo.`); pay an advance instead.
- Two offline Devices may pay the same balance: the later payment's excess becomes an advance, so no Payable goes below zero.
- A voided Purchase's Payable leaves `Por pagar` and `Paga`, and what was paid toward it becomes its Supplier's advance; a Supplier Return lowers a Payable's balance and the row reads `Devuelto` (see [Return products to a Supplier and void a Purchase](./purchase-corrections.md)).
- Supplier Payments have no void or reversal yet; Expenses and Cash Movements a close covered are reversed as in [Reverse a closed Cash Movement](./reverse-cash-movement.md). Opening Payables and open advances come from the [Opening State](./opening-state.md); paying one from `Por pagar` returns there.
- `apps/web/e2e/payables.e2e.ts` drives `payment-confirm`, `purchase-payable`, `payables-row`, and `payment-close` on every CI build.
