# Agents act through a server-side write path behind OAuth

AI agents such as Claude Code, Codex, or claude.ai manage the Store's back-office through an HTTP API, a remote MCP server, and a `velkra` CLI. The Worker runs `packages/core` against the Store's database on their behalf, and each one holds only an OAuth token for an Agent Connection that the Administrator approves on her own Device with her PIN. We chose this over making the CLI a Device with its own Turso Sync replica. Every Device holds the Store's events and every User's PIN hash, and a PIN has four digits. So any process with a shell on that computer, including the agent itself, could crack a PIN offline or insert events under any User, and a login would protect nothing. This deliberately widens ADR 0001: the API no longer only enrolls Devices and issues tokens.

## Considered Options

- **The CLI as a local Device**, running core on a Turso Sync replica with a local or stdio MCP: works offline, but rejected because login cannot be a real boundary against the agent on the same machine.
- **A PIN typed into the terminal**: rejected, because the agent can read or type in that terminal, and four digits are weak online.
- **Effect v4 for the new API**: rejected, because the codebase models errors as `{ ok, error }` results and validates with zod, and the official MCP SDK and `@cloudflare/workers-oauth-provider` already cover what is hard here.

## Consequences

- Agents act only as the Administrator and only on back-office work. Sales, Installments, Daily Closes, and Authorizations stay on phones, where the Customer and the money are.
- An Agent Connection is a Device in every Business Event it records, so Activity History names it. Its access token lasts an hour and its refresh ends 12 hours after approval; revoking it under **Teléfonos** stops the next call, because the Worker checks it on every request.
- Business rules now run in two places, the Device and the Worker, both from `packages/core`. Events the Worker records reach phones on their next pull, like any other Device's.
- Agents need a connection. Every write tool and command takes a dry run that shows the events it would record, since recorded events are never deleted.
- OAuth state lives in a Workers KV namespace per Store.
