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

Once `verify-velkra` reports every feature the change touches as verified, deliver the branch without waiting to be asked:

1. Push the branch and open a pull request whose body follows the `pr` skill.
2. Merge with `gh pr merge --squash --delete-branch` once every gate holds: `gh pr checks --watch` exits green, and the branch contains the latest `main` (`git fetch origin && git merge-base --is-ancestor origin/main HEAD`). A branch behind `main` takes `main` in, passes `bun run check` locally, is pushed, and returns to the gates. A red check is fixed and pushed, then the gates run again.
3. Clean and sync, in the main checkout only: `git switch main`, `git pull --ff-only`, `git branch -d <branch>`, `git fetch --prune`. In a worktree (`git rev-parse --git-dir` differs from `--git-common-dir`), the merge is the last step; the worktree's owner removes it.

## Architecture

Dependency rules (ADR 0003) are enforced by dependency-cruiser: read [README.md#architecture-guardrails](./README.md#architecture-guardrails) before adding a domain, slice, or cross-workspace import.
