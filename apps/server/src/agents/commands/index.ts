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
