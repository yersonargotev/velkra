# Phone-first SPA on Turso Sync, with a small Hono API on Bun

Velkra v1 is an offline-first PWA for Android phones with no public pages. It is a React single-page app on TanStack Router (no SSR), stored on the device in Turso's local database and synchronized with Turso Sync. A small Hono API on Bun only enrolls and revokes Devices and issues short-lived Turso tokens. ADR 0005 widens it to run agents' commands. We chose this over TanStack Start and PowerSync with PostgreSQL. SSR adds nothing to an app that must boot from cache offline. The developer chose a SQLite-family backend over the research recommendation to keep PostgreSQL ([issue 15](https://github.com/yersonargotev/velkra/issues/15)).

## Considered Options

- **TanStack Start**: rejected, because SSR fights the offline service-worker shell and there is no SEO need.
- **PowerSync with PostgreSQL**: recommended by research, overridden by the developer. PowerSync cannot sync from a SQLite-family source.
- **TanStack DB's own SQLite persistence (wa-sqlite)**: rejected, because it would create a second local database beside Turso's. TanStack DB is used only as the reactive layer, through a custom collection over Turso.

## Consequences

- Turso Sync has no server-side write hook, so business rules are enforced on the device. A revoked Device is stopped by refusing it a token, and tokens last 60 minutes or less.
- Turso Sync is pre-1.0. The two-device offline proof must pass before the rest of v1 is built. The fallback is a Cloudflare SQLite Durable Object or D1 behind a Worker, with a custom event sync.
