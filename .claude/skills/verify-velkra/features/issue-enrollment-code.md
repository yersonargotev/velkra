# Issue an enrollment code

In an Administrator's session, an enrolled Device issues a single-use code, valid for 10 minutes, that enrolls another Device. The Administrator assigns the new Device's receipt prefix, one to three letters that no other Device has.

## Sub-features

- `code-open` opens `Vincular otro teléfono` from the `Vincular teléfono` tile on Home.
- `code-issue` shows the code as `XXXX-XXXX` with its expiry time in Bogota time and the assigned prefix.
- `code-redeem` enrolls a second Device with that code and the assigned prefix.
- `code-refuse` refuses a prefix that is taken or is not one to three letters.
- `code-offline` refuses to issue a code without a connection.

## How to get to it (user POV)

- Tap `Vincular teléfono` on Home.
- Open `http://localhost:4174/nuevo-telefono` directly. A Seller's session lands on Home instead.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md): this session is enrolled with prefix `A`.

- **Open.** Click `getByRole('link', { name: 'Vincular teléfono' })`. The heading `Vincular otro teléfono` and the textbox `Prefijo de recibos` appear.
- **Invalid.** Fill `getByLabel('Prefijo de recibos')` with `1` and click `getByRole('button', { name: 'Crear código' })`. An alert reads `El prefijo es de una a tres letras, de la A a la Z.`
- **Taken.** Fill `A` and click `Crear código`. The alert reads `Ese prefijo ya es de otro teléfono. Elige otro.`
- **Offline.** Run `network-state-set offline`, fill `b`, and click `Crear código`. The alert reads `Sin conexión. Crear un código necesita internet.` Run `network-state-set online`.
- **Issue.** Click `Crear código` again with `b`. The region `Código de vinculación` shows the code and `Vence a las <time>`, ten minutes after now in Bogota (`TZ=America/Bogota date +'%-I:%M'`), and the prefix `B`.
- **Redeem.** In a second session (`-s=velkra-verify-b`, opened as in Launch step 4), redeem the code as in [Enroll a Device](./enroll-device.md). Without `SYNC_URL` it knows no Users, so it asks for its own first Administrator; create one. Its Home shows `Teléfono B`. Redeeming it again in a third session is refused.
- **Done.** Click `Listo` in the first session. Home appears.
- **Proof.** Snapshot and screenshot the issued code and the second session's Home.

## Gotchas

- The 10-minute expiry is proven by the API tests (`apps/server/test/enrollment.test.ts`); do not wait it out in the browser.
- The prefix stays reserved while its code is unexpired and unused, so issuing `B` twice in a row is refused.
