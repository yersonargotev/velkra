---
name: deliver-ticket
description: "Deliver one ticket to main from a fresh worktree off origin/main: implement, verify in the browser, open the PR, merge, and clean up."
disable-model-invocation: true
---

Deliver the ticket the user names as one pull request to `main`. Fetch it with `gh issue view <n> --json title,body,labels,state,comments` (plain `gh issue view` prints nothing when piped and the issue has no comments) and state its title, and its spec if it names one under `## Parent`. A ticket labelled `ready-for-human`, or with an open blocker, is not deliverable: name the reason and stop. `gh issue view <n> --json blockedBy --jq '[.blockedBy.nodes[] | select(.state == "OPEN") | .number]'` lists the open blockers; `[]` means none.

## Steps

1. **Isolate.** Claim the ticket with `gh issue edit <n> --add-assignee @me`. When the session is not already in a worktree (`git rev-parse --git-dir` equals `--git-common-dir`), enter a new one with the EnterWorktree tool, named `ticket-<n>`. In the worktree, `git fetch origin && git reset --hard origin/main`, then `bun install`. Done when `git rev-parse HEAD` equals `git rev-parse origin/main`.
2. **Implement** by following `.claude/skills/implement/SKILL.md`, on the worktree's branch renamed for the ticket (`git branch -m <n>-<slug>`).
3. **Verify** with the `verify-velkra` skill against the ticket's acceptance criteria, under a leased slot. A verification failure goes back into the code with its evidence. After two failed fixes, stop: label the ticket `ready-for-human`, comment the failure and its evidence path, and go to step 6.
4. **Deliver.** Push the branch and open a pull request whose body follows the `pr` skill and closes the ticket. A criterion only a human can complete (credentials, accounts) leaves the ticket open: reference it without closing (`Part of #<n>`), comment the remaining step on the ticket, and name it in the Report. Merge with `gh pr merge --squash --delete-branch` once every gate holds: `gh pr checks --watch` exits green, and the branch contains the latest `main` (`git fetch origin && git merge-base --is-ancestor origin/main HEAD`). A branch behind `main` takes `main` in, passes `bun run check` locally, is pushed, and returns to the gates; when taking in `main` brings conflicts or touches the feature you verified, verify again first. A red check is fixed and pushed, then the gates run again. Done when `gh pr view --json state` reads `MERGED`.
5. **Clean up.** From a worktree this session entered in step 1, leave with ExitWorktree, `action: "keep"`, then from the main checkout run `git worktree remove <path>` and `git branch -D <branch>` (a squash merge leaves it unmerged to git). From the main checkout itself, `git switch main` and `git branch -D <branch>`. Either way, finish with `git fetch --prune`, and `git pull --ff-only` when the main checkout is on `main`. A worktree a dispatcher handed you stays: its owner removes it.
6. **Report**: the PR and whether it merged, each feature touched with its verification outcome and evidence path, and anything the user must do.
