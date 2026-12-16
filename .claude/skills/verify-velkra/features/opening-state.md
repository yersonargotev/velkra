# Opening State

The Opening State (`Arranque`) is what the Store starts using Velkra with: the cash in the Register, the Layaways active then, Opening Payables, open Supplier Advances, and the Stock counted so far, with an optional unit cost per counted Product. Only the Administrator records it, on one screen whose draft stays on the phone until she confirms it, once, after a summary. No Stock needs counting: what is not counted stays `Sin contar`, and a Product a Layaway names that the catalog lacks is created on the fly, uncounted. Its cash opens the first Daily Close; its Layaways, Payables, and advances join theirs. Once confirmed the screen only shows what it brought. Everything works offline.

## Sub-features

- `opening-card` an Administrator's Home shows the button `Arranque pendiente` (`Efectivo, separados y cuentas · el Stock no es obligatorio`) until she confirms it, then `Arranque confirmado` (`<n> contados · <m> quedaron sin contar`). Sellers see neither.
- `opening-cash` `Arranque` (`Se confirma una sola vez`) shows `1 · Efectivo en caja` with `Efectivo en caja` and `Es el efectivo con que abre el primer cierre del día.`
- `opening-layaway` `2 · Separados activos` (`Ninguno cargado.` when empty) and `Agregar separado` open `Separado del arranque`: `Cliente` (Customers with an identity document, `Nuevo cliente`), `Buscar producto separado` with `Agregar` per hit and `Crear «<typed>»` (`Producto nuevo: queda sin contar`), each line with `Precio guardado de <name>` and a quantity stepper, `Total abonado hasta hoy`, and `Precio guardado hasta` (a date). `Agregar separado · $ <total>` refuses a missing Customer (`Elige el cliente del separado.`), no lines, a zero price, no date, a date already past (`Ese precio guardado ya venció: solo entran separados activos.`), or a paid amount above the total (`Lo abonado no puede superar el total del separado.`), and otherwise lists it with `Total · Abonado · Saldo`, `Precio guardado hasta <dd/mm/yyyy>`, and `Quitar separado de <customer>`.
- `opening-payables` `3 · Cuentas por pagar y anticipos`: `Proveedor de la cuenta`, `Saldo de la cuenta`, `Vencimiento de la cuenta` (optional), `Agregar cuenta por pagar`; `Proveedor del anticipo`, `Monto del anticipo`, `Agregar anticipo`. Each is listed (`Cuenta por pagar · vence <date>` or `sin fecha`, `Anticipo`) with `Quitar`. With no Suppliers it offers `Crear proveedor`.
- `opening-stock` `4 · Stock contado hasta ahora` lists each counted Product with `<n> en Stock` and `Costo unitario de <name>` (optional), or `Aún no se ha contado nada. No es obligatorio.`, then `<n> productos quedarán sin contar` and `Contar Stock`, which opens `Contar`; the draft is still there on return.
- `opening-confirm` `Confirmar arranque` without cash reads `Cuenta el efectivo en caja antes de confirmar.`; with it, the sheet `Confirmar arranque` (`Se confirma una sola vez. Después solo se corrige con correcciones ordinarias.`) lists `Efectivo en caja`, `Separados activos`, `Cuentas por pagar / anticipos`, `Productos contados`, and `Quedan sin contar`, with `Revisar` and `Confirmar`. `Confirmar` returns Home with `Arranque confirmado`.
- `opening-confirmed` `Arranque` then reads `Confirmado: solo correcciones ordinarias`, `Arranque confirmado por <name> · <Bogota time>`, and the region `Resumen del arranque`; nothing is editable.
- `opening-effects` `Cierre` opens with `Apertura $ <cash>`; `Separados` lists each loaded Layaway with its balance, and its screen reads `Traído al arranque por <name>` and `Abonado antes de Velkra $ <paid>` (`sin recibo ni cierre del día`), taking Installments as usual; `Por pagar` lists each Opening Payable as `Saldo inicial del arranque` with `Pagar` and no `Ver compra`, and `Por proveedor` shows each advance; a Product created on the fly reads `Sin contar` and, without a Reference Price, sits in `Revisión`; `Actividad` lists `Separado traído al arranque`, `Cuenta por pagar del arranque`, `Anticipo del arranque`, `Costos del arranque`, and `Arranque confirmado`.

## How to get to it (user POV)

- Tap `Arranque pendiente` (or `Arranque confirmado`) on an Administrator's Home.
- Open `$VELKRA_APP_URL/arranque` directly (a Seller lands on Home).

## Driving it with playwright-cli

Preconditions: the baseline from [README.md](./README.md); `Nevera Haceb` with Reference Price `1500000` as in [Create and duplicate a Product](./record-product.md), counted at `2` by Marta as in [Count Stock](./stock-count.md), and `Licuadora Oster` left uncounted; the Supplier `Distribuidora Andina` as in [Manage Suppliers](./manage-suppliers.md); the Register Device designated as in [Manage Devices](./manage-devices.md); the Seller `Beto` (PIN `2580`) as in [Manage Users](./manage-users.md). Go offline as in [Offline app](./offline-app.md) before loading the Opening State.

- **Card.** Home reads `Arranque pendiente`; tap it.
- **Refuse.** `Confirmar arranque`: `Cuenta el efectivo en caja antes de confirmar.`
- **Cash.** Fill `getByRole('textbox', { name: 'Efectivo en caja' })` with `850000` (`getByLabel` also matches the section and fails as ambiguous).
- **Layaway.** `Agregar separado`; `Nuevo cliente` → `Laura Gómez` with document `1020304050`; search `Sofá Roma` and tap `Crear «Sofá Roma»`; fill `Precio guardado de Sofá Roma` with `900000`, `Total abonado hasta hoy` with `300000`, `Precio guardado hasta` a date months ahead; `Agregar separado · $ 900.000`: listed with `Saldo $ 600.000`.
- **Payable and advance.** Pick `Distribuidora Andina`, `Saldo de la cuenta` `2000000`, a due date, `Agregar cuenta por pagar`; pick it again under the advance, `400000`, `Agregar anticipo`.
- **Cost.** Fill `Costo unitario de Nevera Haceb` with `1100000`. The note reads `2 productos quedarán sin contar` (the Licuadora and the Sofá).
- **Draft survives.** `Contar Stock`, then back to `Arranque`: everything typed is still there.
- **Confirm.** `Confirmar arranque`: the sheet reads `$ 850.000`, `1`, `1 / 1`, `1`, `2`. `Confirmar`: Home with `Arranque confirmado` and the card `1 contados · 2 quedaron sin contar`.
- **Effects.** `Cierre`: `Apertura $ 850.000`, no `Abonos`. `Separados` → `Separado de Laura Gómez`: `Abonado $ 300.000 de $ 900.000`, `Traído al arranque`, `Abonado antes de Velkra $ 300.000`. `Compras` → `Por pagar`: `Saldo inicial del arranque`, `$ 2.000.000`, and Andina `Anticipo $ 400.000`. `Productos`: `Sofá Roma` `Sin contar`.
- **Once.** Reopen `Arranque`: `Confirmado: solo correcciones ordinarias` and `Resumen del arranque`, with no inputs.
- **Persist.** `reload` offline, unlock as Marta: the card and `Resumen del arranque` are the same.
- **Seller.** Switch to Beto: no card on Home; `goto $VELKRA_APP_URL/arranque` lands on Home.
- **Proof.** Snapshot and screenshot the empty screen, the refusal, the Layaway form, the loaded draft, the draft after `Contar Stock`, the confirm sheet, Home after confirming, each effect, the confirmed screen after the reload, and Beto's Home.

## Gotchas

- Nothing is recorded until `Confirmar`: the draft lives in this phone's `localStorage` (`velkra.opening-state-draft`) and a fresh session starts empty.
- Two phones confirming offline both stand; the later one enters the [Review List](./review-list.md) as `Arranque confirmado dos veces`, and the first gives the Opening Cash.
- A paid amount above a Layaway's total, a lapsed hold date, a Customer without an identity document, a cost for an uncounted Product, and a second confirmation are refused by `confirmOpeningState`, with nothing recorded; `packages/db/test/opening-state.test.ts` proves each, the Product Cost the unit costs give Sales, and that what was paid before stays out of the Daily Close.
- Comparing with the prototype: `docs/prototypes/catalogo-conteo-ui.html` (`Lista de arranque`, Variant B) is on branch `prototype/catalog-stock-count`.
