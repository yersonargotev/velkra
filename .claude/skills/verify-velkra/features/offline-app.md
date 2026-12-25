# Offline app

The app installs a service worker on first load and then opens Home, and every screen, with the network disabled.

## Sub-features

- `offline-boot` opens Home from the service worker cache with no network.
- `offline-font` draws text and prices in Archivo from the service worker cache.
- `offline-database` starts Turso's local database offline, so recording still works.

## How to get to it (user POV)

- Open the app once while online, then open it again with no connection.

## Driving it with playwright-cli

Preconditions:

- Baseline from [README.md](./README.md), on Home.

- **Install.** Run `playwright-cli -s=$VELKRA_SESSION eval "() => navigator.serviceWorker.controller !== null"`. It returns `true`; if `false`, `reload` once and check again.
- **Go offline.** Run `playwright-cli -s=$VELKRA_SESSION network-state-set offline` and `playwright-cli -s=$VELKRA_SESSION reload`. The snapshot shows the heading `Inicio` and the region `Desde el último cierre`.
- **Font offline.** After that offline reload, run `playwright-cli -s=$VELKRA_SESSION eval "() => [...document.fonts].some((f) => f.family.includes('Archivo') && f.status === 'loaded')"`. It returns `true`.
- **Database offline.** Follow [Record an Expense](./record-expense.md) while offline. The Expense appears in the list.
- **Proof.** Save `snapshot` and `screenshot` of Home while offline.

## Gotchas

- Going offline before the service worker controls the page shows Chrome's offline error page, not Velkra.
- After a rebuild, an existing session keeps serving the old build from its service worker. Close the session and open a new one.
- Turso needs a cross-origin isolated page. If `crossOriginIsolated` is `false`, the database never starts and recording hangs; run the doctor.
