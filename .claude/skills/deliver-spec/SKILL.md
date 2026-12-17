---
name: deliver-spec
description: "Deliver every ticket of a spec to main: one PR per ticket, several tickets at once, each verified in the browser before it merges."
disable-model-invocation: true
---

Deliver the spec issue the user names. Each ticket becomes its own pull request to `main`, built and verified in its own worktree, and merged by the Delivery steps in `AGENTS.md`. This session is the dispatcher: it reads the task graph, hands out tickets, and stays out of the code.

## The task graph

A spec's tickets are the open issues whose body names it under `## Parent`. They block one another through GitHub's native issue dependencies (`docs/agents/issue-tracker.md`, Blocking). The **frontier** is every ticket of the spec that is open, labelled `ready-for-agent`, unassigned, and has no open `blocked_by` issue.

A ticket labelled `ready-for-human` belongs to the user: it never enters the frontier, and the tickets it blocks wait for the user to close it.

## Steps

1. Read the spec and list its open tickets with their open blockers. State the frontier.
2. Dispatch the frontier: up to `VELKRA_VERIFY_SLOTS` tickets in flight at once (default 3), the limit `verify-slot` enforces on the machine. For each ticket, assign it with `gh issue edit <n> --add-assignee @me`, then start one background general-purpose agent with `isolation: "worktree"` and this brief, only pointers, since the agent reads the rest itself:

> Deliver ticket #<n> of spec #<spec> in this worktree by following `.claude/skills/deliver-ticket/SKILL.md`.

3. When an agent reports, record its outcome, recompute the frontier, and dispatch into the freed place.
4. Stop when no ticket is in flight and the frontier is empty. Report every ticket of the spec: merged (with its PR), handed to the user (with the reason and its evidence path), or still blocked (with the open blocker). Name the `ready-for-human` tickets that now gate the rest.
