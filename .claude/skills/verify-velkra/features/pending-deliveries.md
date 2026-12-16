# Pending Deliveries

A Seller marks a Sale Line `Se entrega después` while recording a Sale: the line is a Pending Delivery, paid now and handed over later. Its units leave Stock at Sale time, and the Sale needs the Customer who receives it, picked from the Store's Customers or recorded on the spot without losing the draft. `Entregas` on Home lists what still waits at the Store, the oldest first, and any User records a delivery: the User who records it is who delivered it, at that moment. Delivered ones stay listed under `Entregadas` with who and when. A Pending Delivery never expires. Everything works offline.

## Sub-features

- `delivery-mark` each line on `Paso 1 de 3 · Productos` has the checkbox `Se entrega después: <name>`; checked, the line shows the badge `Pendiente`.
- `delivery-customer` on `Cobro`, with a line delivered later, the section `Se entrega después: <names>.` holds the select `Cliente` (`Elige el cliente`, then each Customer as `<name> · <phone>`) and `Nuevo cliente`. Confirming without a Customer reads `Elige el cliente que recibe la entrega.` and records nothing. `Nuevo cliente` opens the `Nuevo cliente` form; `Registrar cliente` returns to `Cobro` with the new Customer chosen, `Volver` returns with the draft intact.
- `delivery-confirm` the confirmation shows `Pendiente de entrega: <names>.` and the receipt shows `* Pendiente de entrega` under the line.
- `delivery-stock` the line's units leave Stock at Sale time (`Productos` shows the count down at once); recording the delivery does not move Stock again.
- `delivery-list` the Home tile `Entregas` opens `Entregas pendientes`, which lists what waits under `Por entregar, la más antigua primero`, each item `Entrega de <name>` with `<qty> x <name>`, the Customer's name and phone, `Serial <serial>` for each serialized unit, `Recibo <number> · <date>`, and its age (`Vendido hoy`, `Vendido ayer`, `Hace <n> días`, warned from 7 days). With none it reads `No hay entregas pendientes.`
- `delivery-record` `Registrar entrega` asks to confirm (`Queda registrado que tú lo entregas ahora a <customer>.`, `Cancelar`, `Confirmar entrega`); confirmed, the status reads `Entrega registrada · <name>`, the item leaves `Por entregar`, and `Entregadas` lists it with `Entregado por <User> · <Bogota date and time>`. The Administrator's `Actividad` lists it as `Entrega registrada`.

## How to get to it (user POV)

- Tap `Nueva venta` on Home and check `Se entrega después` on a line.
- Tap the `Entregas` tile on Home, or open `$VELKRA_APP_URL/entregas` directly.

## Driving it with playwright-cli

Preconditions: the baseline from [README.md](./README.md), enrolled with prefix `A`; `Colchón Spring` with Reference Price `900000` counted at `2` as in [Count Stock](./stock-count.md); the Seller `Beto` (PIN `2580`) as in [Manage Users](./manage-users.md). For the offline proof, go offline as in [Offline app](./offline-app.md) before switching to Beto.

- **Mark.** As Beto, open `Nueva venta`, add the Colchón, check `getByLabel('Se entrega después: Colchón Spring')`: the badge `Pendiente`.
- **Refuse.** Click `Cobrar`, then `Confirmar venta · $ 900.000`: the alert `Elige el cliente que recibe la entrega.`
- **Customer.** Click `Nuevo cliente`, fill `Nombre` `Laura Gómez`, `Teléfono` `300 123 4567`, check the consent, click `Registrar cliente`: back on `Cobro` with `Cliente` set to `Laura Gómez · 3001234567` and the total unchanged.
- **Confirm.** Click `Confirmar venta · $ 900.000`: `Pendiente de entrega: Colchón Spring.` and `* Pendiente de entrega` in the receipt. `Productos` shows the Colchón `1 en Stock`.
- **List.** On Home, open `Entregas`: `Entrega de Colchón Spring` with `Laura Gómez · 3001234567`, `Recibo A-000001`, and `Vendido hoy`.
- **Deliver.** Click `Registrar entrega`, then `Confirmar entrega`: `Entrega registrada · Colchón Spring`, `No hay entregas pendientes.`, and `Entregadas` reads `Entregado por Beto · <today>`. `Productos` still shows `1 en Stock`.
- **Persist.** `reload` (offline when proving offline): `Entregadas` keeps it; Marta's `Actividad` lists `Entrega registrada` and `Cliente registrado`.
- **Proof.** Snapshot and screenshot the marked line, the refusal, the chosen Customer, the confirmation, the list before and after delivering, and the reload.

## Gotchas

- A Sale Reversal of a line not yet delivered takes it off `Entregas`: nothing is left to hand over. A line already delivered stays listed with who delivered it. See [Reverse Sales and pay Refunds](./reverse-sale.md).
- A Pending Delivery is a whole Sale Line: its units are delivered together.
- Ages count Bogota dates, so a Sale at 11 p.m. Bogota is `Vendido ayer` a few hours later. None expires; an old one only shows a larger age.
- A Serialized Product's line needs each unit's serial before the Sale confirms (see [Record a Sale](./record-sale.md)); that specific unit leaves Stock at Sale time, and its `Por entregar` item reads `Serial <serial>`.
- `apps/web/e2e/sale.e2e.ts` drives `delivery-mark`, `delivery-customer`, `delivery-confirm`, `delivery-list`, and `delivery-record` offline on every CI build. `packages/db/test/pending-deliveries.test.ts` proves the Customer rule, Stock at Sale time, the order by age, who delivered and when, and that none expires.
