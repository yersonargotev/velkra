import { z } from "zod";

import { CASH } from "./cash";
import { CATALOG } from "./catalog";
import type { AgentCommand, OpenContext } from "./command";
import { OVERSIGHT } from "./oversight";
import { PURCHASING } from "./purchasing";
import { REPORTS } from "./reports";
import { STOCK } from "./stock";

export type {
  AgentCommand,
  CommandContext,
  OpenContext,
  Outcome,
  Refusal,
} from "./command";
export { refusalJson } from "./command";

/**
 * Every command agents reach. The MCP tools and the REST routes are made
 * from it, so names, inputs, and refusals match on both.
 *
 * To add one: in its domain's file here, wrap the core command with `read`
 * or `write` (./command), calling it with the arguments the phone's slice in
 * apps/web/src/features/<domain>/ passes, as `() => listStock(ports)`. A
 * write that agents apply to lists too is defined once with `defineWrite`,
 * then given to both `write` and `writeEach`, as catalog.ts does. Test
 * it as apps/server/test/agent-stock-writes.test.ts does. Name it where
 * the docs list agent commands: README.md's command catalog paragraph,
 * .claude/skills/verify-velkra/features/connect-agent.md, and, for a new
 * domain, its line in that folder's README.md.
 */
export const COMMANDS: readonly AgentCommand[] = [
  ...REPORTS,
  ...CATALOG,
  ...STOCK,
  ...PURCHASING,
  ...CASH,
  ...OVERSIGHT,
];

/** A command's input as JSON Schema: what MCP, REST, and the CLI publish. */
export function inputJsonSchema(command: AgentCommand) {
  const { $schema: _, ...schema } = z.toJSONSchema(command.input, {
    io: "input",
  });
  return { ...schema, type: "object" as const };
}

const byName = new Map(COMMANDS.map((command) => [command.name, command]));

/** Runs the command named, or refuses a name the catalog does not hold. */
export function callCommand(name: string, input: unknown, open: OpenContext) {
  const command = byName.get(name);
  if (!command)
    return Promise.resolve({
      ok: false as const,
      error: { kind: "CommandNotFound", name },
    });
  return command.call(input, open);
}
