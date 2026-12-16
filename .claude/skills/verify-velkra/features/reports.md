# Reports

The Administrator's `Reportes` screen reports a period of Bogota dates from the Business Events the Device holds, offline too: Sales (total, count, Discounts), Estimated Margin in value and percentage per day or month, per Product and per Category, Expenses by category, and Cash Movements by kind. Each report has a TanStack chart and a TanStack table that fit a phone. A Sale Reversal takes the lines it undid out of every figure, on the Sale's own date; a Product Change does too, and its new product counts on its own date, adding no Sale to the count. Sales with an unknown Product Cost stay in Sales but out of Estimated Margin, and their count is shown. Voided and reversed Expenses and Cash Movements count for nothing. Sellers never see it.

## Sub-features

- `reports-open` opens `Reportes` from the Home tile, for Administrators only.
- `reports-period` picks the period under `Periodo`: `Hoy`, `Últimos 7 días`, `Este mes` (the default), `Mes anterior`, or `Otras fechas` with `Desde` and `Hasta`; the line below reads `Del <dd/mm/aaaa> al <dd/mm/aaaa>, en hora de Bogotá`. An end before the start reads `La fecha final debe ser igual o posterior a la inicial.` and an empty date `Elige las dos fechas.`; the reports hide until the period is valid. A period up to 31 days goes day by day; a longer one month by month.
- `reports-sales` shows the region `Ventas` with `Total`, `Ventas`, and `Descuentos`, the chart `Ventas por día` (or `por mes`), and the table `Ventas por día` with `Fecha`, `Ventas`, `Total`, and `Descuentos` for each day with Sales.
- `reports-margin` shows the region `Margen estimado` with `Margen` and `Sobre las ventas` (a percentage), `1 venta con costo desconocido no se incluye.` (`<n> ventas … no se incluyen.` for more) or `Todas las ventas tienen costo conocido.`, the chart and the table `Margen estimado por día` (a day whose Sales all have an unknown cost draws no bar and reads `—`).
- `reports-products` and `reports-categories` show `Por producto` and `Por categoría`: a horizontal bar chart of the top eight and the tables `Ventas y margen por producto` and `Ventas y margen por categoría` with `Unid.`, `Total`, and `Margen` (value over percentage, `—` while unknown); Products with no Category read `Sin categoría`; under each table, `Margen: 1 venta con costo desconocido no se incluye.` while any is left out.
- `reports-expenses` shows `Gastos por categoría` with `Total` and `Gastos`, its chart, and its table.
- `reports-movements` shows `Movimientos de caja por tipo`: `Gastos`, `Pago a proveedor` (from the Register only), `Pago a trabajador`, `Retiro de la dueña`, `Aporte de la dueña`, `Otro ingreso`, and `Traslado`, each with `Entra`, `Sale`, or `Entre cuentas`.
- `reports-seller` hides the tile from Sellers and sends `/reportes` to Home.

## How to get to it (user POV)

- Tap the `Reportes` tile on Home in an Administrator's session.
- Open `$VELKRA_APP_URL/reportes` directly (Sellers land on Home).

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md), unlocked as `Marta`, with a Seller `Beto` (PIN `2580`) created as in [Manage Users](./manage-users.md).
- A Supplier and two priced Products, one in a Category (`Licuadora` at `200000` in `Cocina`) and one without (`Nevera` at `1500000`), as in [Manage Categories](./manage-categories.md) and [Create and duplicate a Product](./record-product.md).
- A Purchase of the Licuadora with a unit cost of `120000` ([Receive a Purchase](./receive-purchase.md)), and the Nevera received by Beto without costs, so its cost is unknown.

- **Data.** Record two Sales as in [Record a Sale](./record-sale.md): one Licuadora at `180000` (a `20.000` Discount), and one Nevera at `1500000`. Record an Expense of `12000` in `Transporte` and another of `5000` that you then void ([Void an Expense](./void-expense.md)), and an Owner Withdrawal of `50000` ([Record a Cash Movement](./record-cash-movement.md)).
- **Open.** Click `getByRole('link', { name: 'Reportes' })`. The heading `Reportes` and `Este mes` under `Periodo` appear.
- **Sales.** The region `Ventas` reads `Total $ 1.680.000`, `Ventas 2`, `Descuentos $ 20.000`; the table `Ventas por día` has today's row (Bogota date, `TZ=America/Bogota date +%d/%m/%Y`).
- **Margin.** `Margen estimado` reads `Margen $ 60.000`, `Sobre las ventas 33,3 %`, and `1 venta con costo desconocido no se incluye.` In `Ventas y margen por producto`, the Nevera's `Margen` reads `—`; in `Ventas y margen por categoría`, `Cocina` and `Sin categoría`.
- **Expenses and Cash Movements.** `Gastos por categoría` reads `Total $ 12.000` and `Gastos 1` (the voided one left out); `Movimientos de caja por tipo` lists `Gastos` `Sale` `$ 12.000` and `Retiro de la dueña` `Sale` `$ 50.000`.
- **Charts.** Each section shows an `img` named after its chart (`Ventas por día`, `Margen estimado por día`, `Ventas por producto`, …) that fits the phone's width without sideways scrolling of the page; tapping a bar shows its amount.
- **Period.** Select `Otras fechas` and fill `Hasta` with yesterday's Bogota date: the error line appears and the reports hide. Fill `Desde` with a date two months back and `Hasta` with today: the charts and tables go month by month. Select `Mes anterior`: `No hay ventas en este periodo.`
- **Reversal.** Reverse the Licuadora's Sale as in [Reverse a Sale](./reverse-sale.md) and reopen `Reportes`: `Total $ 1.500.000`, `Ventas 1`, `Descuentos $ 0`, and `Margen` `—` with `1 venta con costo desconocido no se incluye.`
- **Offline.** Go offline as in [Offline app](./offline-app.md) and `reload`, then open `Reportes` again: the same figures.
- **Seller.** Switch to Beto: Home has no `Reportes` tile, and `goto $VELKRA_APP_URL/reportes` lands on Home.
- **Proof.** Snapshot and screenshot each section, the period error, the month-by-month view, the offline reload, and the Seller's Home.

## Gotchas

- Figures are fixed by the rules in `packages/db/test/reports.test.ts`; this recipe proves they reach the screen.
- A Sale counts on its Bogota date, so a Sale made after 19:00 in Bogota already falls on the next UTC day but stays on today's row.
- The `Este mes`, `Hoy`, and `Últimos 7 días` periods count from when the screen opened; reopen it after midnight in Bogota.
