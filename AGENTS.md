## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues using the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Triage uses the default five-label vocabulary. See `docs/agents/triage-labels.md`.

### Domain docs

Domain documentation uses the single-context layout. See `docs/agents/domain.md`.

## Verification

After every `/implement`, and any change a User can see or record, run the `verify-velkra` skill before reporting done. Done means every feature the change touches in `.claude/skills/verify-velkra/features/` was driven in the real browser, offline included, and reported as verified, failed, or not reachable, with its evidence path. A change that adds or alters a user path updates that feature map in the same commit; `/maintain-verification-skill` audits the map against the app.

## Delivery

Deliver a branch (push, pull request, merge, clean up) only when the user asks or `/deliver-ticket` or `/deliver-spec` runs. The steps are Deliver and Clean up in `.claude/skills/deliver-ticket/SKILL.md`.

## Architecture

Dependency rules (ADR 0003) are enforced by dependency-cruiser: read [README.md#architecture-guardrails](./README.md#architecture-guardrails) before adding a domain, slice, or cross-workspace import.
