# velkra

The command line for a [Velkra](https://github.com/yersonargotev/velkra) Store's back-office, for AI agents with a shell and for scripts. It is a thin client of the Store's API: every command runs on the Store's server, as the Administrator who approved the login, and obeys the same rules her phone does.

## Install

```sh
npm install -g velkra
```

Or run it without installing: `npx velkra <command>`. It needs Node.js 20 or later.

## Log in

Each Store is a named profile, and every command names its profile with `--store`: there is no default Store, so nothing reaches production by accident. The first login to a profile gives the Store's API URL; later logins reuse it.

```sh
velkra login --store staging --url https://velkra-api-staging.yersonargotev.workers.dev
```

The login opens the Store's authorization page in your browser, as `gh auth login` does, and prints its address in case the browser does not open. The page shows a short code. The Administrator types it on her own phone under **Teléfonos** → **Conectar agente** and confirms with her PIN; the page then hands the login back to the CLI on `http://127.0.0.1`, and the CLI says `Logged in to staging`. Her PIN never touches the computer.

The login creates an Agent Connection named `Velkra CLI en <computer>`. It acts as her for 12 hours after she approves it, or until she revokes it under **Teléfonos**. The CLI renews its hourly access token on its own; once the connection ends or is revoked, every command says so and asks you to log in again:

```text
velkra: connection revoked: the Administrator revoked this Agent Connection; ...
Log in again: velkra login --store staging
```

`velkra logout --store staging` forgets the profile's login and revokes its tokens; the profile keeps its URL.

## Run commands

The commands are the Store's command catalog, the same ones its MCP server offers as tools, with the same names and inputs: `velkra <domain> <command>` runs the tool `<domain>_<command>`.

```sh
velkra --store staging --help                       # the Store's commands, by domain
velkra oversight activity_history --store staging --help   # a command's input
velkra reports period --store staging --from 2026-12-01 --to 2026-12-15
velkra catalog list_products --store staging --query "sofá gris" --limit 10 --json
```

- Each input field is a flag, `--<field> <value>` or `--<field>=<value>`, read as its schema types it: numbers as numbers, `true` and `false` as booleans, `null` as null where the field takes it, and arrays or objects as JSON, given inline, read from a file as `@<path>`, or from stdin as `@-`. A list write applies a whole list in one call: `velkra catalog set_reference_prices --store staging --items @prices.json`.
- `--json` prints the answer as JSON; without it the answer prints as indented text.
- A refused command, or an invalid input, exits `1` and prints the API's structured refusal on stderr, as `{"error": "InputInvalid", "issues": [{"field": "from", "message": "..."}]}`. A usage mistake, such as a missing profile, exits `2`.
- Reads see what the Store's phones have synced so far: an offline phone's records appear after it syncs.

## Teach your agent

`velkra skill` prints the Velkra skill: the Store's vocabulary, its back-office workflows (loading and repricing the catalog, receiving a Purchase and completing its costs, paying Suppliers, recording Expenses, counting Stock, working the Review List, reading Reports), how to connect, the dry run before every write, and what agents leave to the phone. It needs no profile. Install it where your agent reads skills, as for Claude Code:

```sh
mkdir -p ~/.claude/skills/velkra
npx velkra skill > ~/.claude/skills/velkra/SKILL.md
```

An agent connected through the MCP server alone takes the same file. Run it again after upgrading the CLI to get the skill that matches its commands.

## Profiles

Profiles live in `~/.config/velkra/profiles.json` (`$XDG_CONFIG_HOME/velkra` when set, or the folder `VELKRA_CONFIG_DIR` names), readable only by you, since they hold each login's tokens.
