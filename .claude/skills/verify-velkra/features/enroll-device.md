# Enroll a Device

A Device that is not enrolled opens on `Vincular este teléfono`, whatever screen was asked for. It enrolls online by redeeming a single-use code: the bootstrap code the developer issues on the server for the first Device, or an enrollment code from an enrolled Device. Enrollment assigns the Device's receipt prefix.

## Sub-features

- `enroll-gate` sends every screen to `Vincular este teléfono` until the Device is enrolled, and sends `/vincular` to Home once it is.
- `enroll-bootstrap` redeems a bootstrap code and opens Home with `Teléfono vinculado · recibos con prefijo A`.
- `enroll-refuse` refuses an unknown, used, or expired code with the reason, and enrolls nothing.
- `enroll-offline` refuses to enroll without a connection and says it needs internet.

## How to get to it (user POV)

- Open the app on a Device that was never enrolled, at `$VELKRA_APP_URL/` or any other screen such as `/gasto`.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md) up to the open session, before enrolling (Launch step 5 in [SKILL.md](../SKILL.md)).

- **Gate.** Run `playwright-cli -s=$VELKRA_SESSION goto $VELKRA_APP_URL/gasto`. The heading `Vincular este teléfono` appears, not `Gasto`.
- **Offline.** Run `network-state-set offline`, fill `getByLabel('Código de vinculación')` with `ABCD-EFGH`, and click `getByRole('button', { name: 'Vincular' })`. An alert reads `Sin conexión. Vincular el teléfono necesita internet.` Run `network-state-set online`.
- **Refuse.** Click `Vincular` again with `ABCD-EFGH`. The alert reads `El código no sirve: ya se usó, venció o no existe. Pide uno nuevo.`
- **Bootstrap.** Run `ACCESS_DATABASE_URL=file:$PWD/.verify-artifacts/<run-id>/access.db bun run --silent --cwd apps/server bootstrap-code A` and fill the printed code (`XXXX-XXXX`; lower case and without the dash also work). Save a screenshot, then click `Vincular`. A Device that knows no Users, as in this baseline without `SYNC_URL`, shows `Crea el Administrador`: create `Marta` as in [Unlock a session](./unlock-session.md). A Device that received Users on its first pull shows `¿Quién usa el teléfono?` instead: unlock as one of them. Home shows the heading `Inicio`, the status `Teléfono vinculado · recibos con prefijo A`, and `Teléfono A` in the region `Sincronización`.
- **Single use.** Open a second session (`playwright-cli -s=$VELKRA_SESSION-b open ...` as in Launch step 4) and redeem the same code. The alert from **Refuse** appears.
- **Persist.** `reload` the first session. Home stays; `goto $VELKRA_APP_URL/vincular` lands on Home.
- **Proof.** Snapshot and screenshot the refusal, the filled form, and Home after enrolling.

## Gotchas

- The bootstrap command prints the code on stdout and when it expires on stderr; without `--silent`, `bun run` first echoes `$ bun run …` on stderr too. With both streams merged, the code is the line shaped `XXXX-XXXX`, never the last one.
- Each bootstrap code takes its receipt prefix: a second `bootstrap-code A` in the same access database fails with `already belongs to a Device`. Use `B`, `C`, and so on.
- Close any extra session (`-s=$VELKRA_SESSION-b close`) in Cleanup.
