# Coding standards

Judgement calls a reviewer checks on every diff. Mechanical rules live in the tooling instead: formatting in `bun fmt`, lint in [.oxlintrc.json](./.oxlintrc.json), dependency direction in [.dependency-cruiser.cjs](./.dependency-cruiser.cjs) ([README](./README.md#architecture-guardrails)). Words follow [GLOSSARY.md](./GLOSSARY.md), and architecture the ADRs in [docs/adr](./docs/adr).

## One answer per question

- **Every surface asks core.** An agent command (MCP or REST) answers what the phone shows for the same thing. When the phone derives that answer in a web feature (`apps/web/src/features/**`) or an adapter, the derivation moves into the domain's `packages/core` module and both surfaces call it. A server command that rebuilds logic the web app already holds, even a few lines, is drift waiting to happen.
- **One rule, one home.** A domain rule (what counts as sold, in Stock, overdue, refusable) is written once, in core. Apps compose and present core's answers; they never re-derive them.

## Docs match the code in the same diff

- **Named facts are contracts.** Every status code, error kind, route, tool name, field, or limit that the README, an ADR, a feature recipe under `.claude/skills/verify-velkra/features/`, or a description string an agent reads names must match the code in the same diff. Check each one against the code, not against the ticket.
- **A changed user path changes its recipe.** A diff that adds or alters what a User or an agent can do updates its feature recipe in the same commit (see AGENTS.md, Verification).

## Tests

- **Test through the public interface.** Core is tested through each domain's `index.ts`, against the real EventStore in `packages/db/test`; the API through its routes. A test that reaches into internals to pass is a finding.
- **A behaviour two surfaces share is tested once, in core**, and each surface's test only shows it calls core.
