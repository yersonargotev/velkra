# Return products to a Supplier and void a Purchase

On a received Purchase (`Compras` → a Purchase), the Administrator corrects it two ways. `Devolver al proveedor` records a Supplier Return linked to the Purchase: how many units of each Product go back, a serialized unit by its serial; they leave Stock at once and the Purchase's Payable drops by what they cost, never below zero. What they cost beyond the Payable's balance is money the Supplier hands back later: Velkra keeps no Supplier credit, and `Registrar otro ingreso` opens the Cash Movement form prefilled as Other Income for when it arrives. `Anular compra` voids the Purchase with a reason: it stays listed as `Anulada`, its units not already returned leave Stock, its Payable closes with what was paid held as the Supplier's advance (less what its returns left the Supplier owing back), earlier Sales keep their Product Cost, and `Registrar de nuevo` opens `Recibir compra` with its Supplier and the units not returned. A void that would leave a Product's known Stock below zero is refused and offers `Ajustar Stock de <name>` instead. Sellers see returns and voids on a Purchase but record neither. Everything works offline.

## Sub-features

- `return-open` an Administrator's Purchase that is not voided shows `Devolver al proveedor` (while any unit is left to return) and `Anular compra`; a Seller sees neither.
- `return-form` the form `Devolver al proveedor` lists each Product with units left as `Unidades a devolver de <name>`, `Quedan <n> unidades de esta compra · Costo unitario $ <c>`, and, for units with a serial still in Stock, the checkboxes `Devolver serial <serial>` under `Seriales que devuelves` (checking one counts its unit). Once a quantity is typed it reads `Valor de la devolución $ <v>.` and either `Se descuentan $ <v> de lo que se debe.` or `Se descuentan $ <balance> de lo que se debe; los $ <excess> restantes el proveedor los devuelve en dinero: regístralos como otro ingreso cuando los recibas.`
- `return-refuse` nothing typed reads `Escribe cuántas unidades devuelves.`, more than are left `De <name> quedan <n> unidades por devolver.`, a serialized unit with a known serial unchecked `Marca el serial de cada unidad de <name> que devuelves.`; nothing is recorded.
- `return-confirm` `Registrar devolución` reads `Devolución registrada · $ <v>`, plus ` · El proveedor devuelve $ <excess>` beyond the Payable (`Devolución registrada · Stock actualizado` for a Purchase pending costs). `Por pagar` reads `Valor … · Pagado … · Devuelto $ <credited>` and the lower balance or `Pagada`; the line reads `Devueltas: <n>`; the region `Devoluciones al proveedor` lists `<name> × <n>`, its serials, `Devuelta por <User> · <Bogota time>`, and `Valor $ <v> · Descontado $ <c>`. `Productos` shows the Stock lower by the units returned; `Por pagar` (the view) shows the row's `Devuelto`.
- `return-other-income` a return beyond the Payable shows `El proveedor devuelve $ <excess> en dinero: entra como otro ingreso cuando lo recibas.` with `Registrar otro ingreso`, which opens `Movimiento de caja` with `Otro ingreso` pressed, `Monto del movimiento` and `Descripción` (`Devolución a <Supplier>`) filled; confirming it is an ordinary Other Income (see [Record a Cash Movement](./record-cash-movement.md)). No money is recorded until then.
- `void-form` `Anular compra` opens the form `Anular compra` with `Motivo de la anulación`, the explanation, `Cancelar`, and `Sí, anular`. No reason reads `Falta el motivo.`
- `void-refuse-stock` when known Stock is lower than the units the void would take out, `Sí, anular` reads `Anularla dejaría el Stock de <name> en <n> (hay <s>, saldrían <r>). Registra un ajuste de Stock en su lugar.` with `Ajustar Stock de <name>`, which opens the Product (see [Product](./product-detail.md)); nothing is recorded.
- `void-confirm` `Sí, anular` reads `Compra anulada`, or `Compra anulada · $ <held> quedan como anticipo de <Supplier>` when something was paid. The region `Compra anulada` reads `Compra anulada · <reason>` and `Anulada por <User> · <Bogota time>`; `Por pagar` reads `$ 0` and `Anulada: $ <held> de lo pagado quedaron como anticipo de <Supplier>.` or `Anulada: no se debe nada por ella.`, with no `Pagar`, `Aplicar anticipo`, `Devolver al proveedor`, or `Anular compra`. `Compras` lists it with `Anulada`; `Productos` shows its units gone; `Por pagar` (the view) drops it and `Por proveedor` shows the advance; a pending-cost Purchase voided leaves `Revisión`.
- `void-record-again` `Registrar de nuevo` opens `Recibir compra` with the Supplier selected and each line's units not returned, unit cost, and serials filled; `Costo anterior` ignores voided Purchases.
- `corrections-activity` `Actividad` lists `Devolución a proveedor`, and `Compra anulada` with `Corrige: Compra recibida, <its time> · Motivo: <reason>`.

## How to get to it (user POV)

- `Compras` → a received Purchase → `Devolver al proveedor` or `Anular compra`.
- `Por pagar` → a row's `Ver compra`.
- Open `$VELKRA_APP_URL/compras/<id>` directly.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md): unlocked as `Marta`, the Supplier `Distribuidora Andina` as in [Manage Suppliers](./manage-suppliers.md), and a Purchase from it as in [Receive a Purchase](./receive-purchase.md) of a new Product `Sofá Roma`, quantity `3`, cost `500000`, then `Pagar` `1200000` `Fuera de caja` as in [Pay Suppliers and view Payables](./pay-suppliers.md). For the offline proof, first go offline as in [Offline app](./offline-app.md).

- **Refuse return.** `Devolver al proveedor`, `Registrar devolución` with nothing typed: `Escribe cuántas unidades devuelves.` Type `4`: `De Sofá Roma quedan 3 unidades por devolver.`
- **Return.** Type `2`: `Valor de la devolución $ 1.000.000. Se descuentan $ 300.000 de lo que se debe; los $ 700.000 restantes …`. `Registrar devolución`: `Devolución registrada · $ 1.000.000 · El proveedor devuelve $ 700.000`; `Por pagar` `Valor $ 1.500.000 · Pagado $ 1.200.000 · Devuelto $ 300.000`, `Pagada`; `Devoluciones al proveedor` lists `Sofá Roma × 2`. `Productos`: `1 en Stock`.
- **Other Income.** `Registrar otro ingreso`: `Otro ingreso` pressed, `700.000`, `Devolución a Distribuidora Andina`. `Registrar movimiento · $ 700.000`: `Otro ingreso registrado · $ 700.000`.
- **Refuse void.** Back on the Purchase, record a Sale of `2` Sofás as in [Record a Sale](./record-sale.md) (or a Stock Adjustment `Restar` `2`), so Stock is below what the void takes out. `Anular compra`, `Sí, anular`: `Falta el motivo.` Fill `Costo equivocado`, `Sí, anular`: `Anularla dejaría el Stock de Sofá Roma en …` with `Ajustar Stock de Sofá Roma`; tap it and `Sumar` the difference with a reason.
- **Void.** Back on the Purchase, `Anular compra`, `Costo equivocado`, `Sí, anular`: `Compra anulada · $ 500.000 quedan como anticipo de Distribuidora Andina`, the region `Compra anulada`, and `Anulada: $ 500.000 de lo pagado quedaron como anticipo …`. `Compras` lists it `Anulada`; `Por pagar` shows `Anticipo $ 500.000` for Andina.
- **Record again.** `Registrar de nuevo`: `Recibir compra` with `Distribuidora Andina`, `Cantidad de Sofá Roma` `1` (the unit not returned), `Costo unitario de Sofá Roma` `500.000`.
- **Persist.** `reload` (offline when proving offline), unlock, reopen the Purchase: the void, the return, and the Payable read the same.
- **Seller.** Switch to a Seller and open `$VELKRA_APP_URL/compras/<id>`: `Compra anulada` and `Devoluciones al proveedor` without costs, and no `Devolver al proveedor` or `Anular compra`.
- **Proof.** Snapshot and screenshot each refusal, the return form before and after, the Other Income form, the void refusal, the voided Purchase, `Compras`, `Por pagar`, the prefilled `Recibir compra`, the view after the reload, and the Seller's view.

## Gotchas

- A void never touches a recorded Sale: its lines and any Product Cost fixed on them stay as recorded.
- A return beyond the Payable records no money and no Supplier credit: only the Other Income, when the Administrator records it, moves money. A void later holds as advance only what was paid less that amount.
- Records from Devices offline fold in Device time: the earlier of two voids stands, a return takes out only units the Purchase still has, a void only those no earlier return took, and a return after the void takes nothing.
- A void reads Stock as this Device knows it; a Sale synced later from another Device may still take it below zero, which the Review List flags.
- `apps/web/e2e/purchase-corrections.e2e.ts` drives `return-form`, `return-confirm`, `return-other-income`, `void-form`, `void-confirm`, and `void-record-again` on every CI build; [the core tests](../../../../packages/db/test/purchase-corrections.test.ts) prove the Stock, Payable, advance, and serial rules.
