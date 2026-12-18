import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { COMMANDS } from "server/src/agents/commands";

import { run } from "../src/cli";

const SKILL_PATH = join(import.meta.dir, "../skill/SKILL.md");

/** Runs `velkra <argv>` with no Store to reach. */
async function velkra(...argv: string[]) {
  let stdout = "";
  const code = await run(argv, {
    fetch: () => Promise.reject(new Error("The skill reaches no Store")),
    now: () => new Date(),
    openBrowser: () => {},
    hostname: "MacBook",
    loginTimeoutMs: 0,
    configDir: "/nonexistent",
    readFile: () => Promise.reject(new Error("The skill reads no file")),
    readStdin: () => Promise.resolve(""),
    stdout: (text) => {
      stdout += text;
    },
    stderr: () => {},
  });
  return { code, stdout };
}

/** The CLI's own subcommands, which are not the Store's. */
const OWN = new Set(["login", "logout", "skill"]);

/**
 * Every command a text names: as an MCP tool in code, `purchasing_record_purchase`
 * (input fields are camelCase), or in the CLI, `velkra purchasing record_purchase`.
 */
function namedCommands(text: string) {
  const names = new Set<string>();
  for (const [, name = ""] of text.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g))
    names.add(name);
  for (const [, domain = "", does = ""] of text.matchAll(
    /velkra ([a-z_]+)(?: ([a-z_]+))?/g,
  ))
    if (!OWN.has(domain)) names.add(`${domain}_${does}`);
  return names;
}

describe("velkra skill prints the skill that teaches agents the Store's workflows", () => {
  test("it prints the skill as published, needing no profile", async () => {
    const printed = await velkra("skill");

    expect(printed.code).toBe(0);
    expect(printed.stdout).toBe(await readFile(SKILL_PATH, "utf8"));
    expect(printed.stdout).toStartWith("---\nname: velkra\n");
  });

  test("every command it names is in the Store's command catalog", async () => {
    const named = [...namedCommands(await readFile(SKILL_PATH, "utf8"))];
    const catalog = new Set(COMMANDS.map((command) => command.name));
    const domains = new Set(COMMANDS.map((command) => command.domain));

    expect(named.filter((name) => !catalog.has(name))).toEqual([]);
    // It teaches every domain agents reach.
    expect(
      [...domains].filter(
        (domain) => !named.some((name) => name.startsWith(`${domain}_`)),
      ),
    ).toEqual([]);
  });

  test("the check finds a command named either way, and nothing else", () => {
    const text =
      "Run `sales_record_sale` or `velkra cash record_refund --store staging` after `velkra login`, with `dueDate`.";

    expect([...namedCommands(text)]).toEqual([
      "sales_record_sale",
      "cash_record_refund",
    ]);
  });
});
