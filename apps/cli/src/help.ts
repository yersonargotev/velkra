import { z } from "zod";

/** A JSON Schema as the API publishes a command's input. */
export type JsonSchema = {
  type?: string | string[];
  description?: string;
  default?: unknown;
  enum?: unknown[];
  minimum?: number;
  maximum?: number;
  items?: JsonSchema;
  anyOf?: JsonSchema[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
};

/** The Store's catalog, as `GET /api` lists it. */
export const catalogListing = z.object({
  commands: z.array(
    z.object({
      name: z.string(),
      domain: z.string(),
      title: z.string(),
      description: z.string(),
      writes: z.boolean(),
      inputSchema: z.custom<JsonSchema>(
        (value) => typeof value === "object" && value !== null,
      ),
    }),
  ),
});

/** One command of the Store's catalog. */
export type CatalogCommand = z.infer<typeof catalogListing>["commands"][number];

/** The domains the commands belong to, in catalog order. */
export function domainsOf(commands: CatalogCommand[]) {
  return [...new Set(commands.map((command) => command.domain))];
}

/** The command's name after its domain, as `list_products`. */
export function subcommand({ name, domain }: CatalogCommand) {
  return name.slice(domain.length + 1);
}

export const USAGE = `velkra: manage a Velkra Store's back-office as its Administrator approves.

Usage:
  velkra login --store <profile> [--url <api-url>]
      Log in through the browser: the Administrator approves the page's code on her phone.
      A new profile needs the Store's API URL; later logins reuse it.
  velkra logout --store <profile>
      Forget the profile's login.
  velkra <domain> <command> --store <profile> [--<field> <value> ...] [--json]
      Run a command of the Store's catalog, its input given field by field.
      A list or an object is JSON: inline, read from a file as @<path>, or from stdin as @-.
  velkra --store <profile> --help
      List the Store's commands.
  velkra <domain> <command> --store <profile> --help
      Describe a command's input.
  velkra skill
      Print the Velkra skill, which teaches an agent the Store's workflows.

Every command names its Store profile with --store: there is no default Store.
--json prints the answer as JSON. A refused command exits 1 and prints its refusal as JSON.
`;

/** Whether a field takes JSON: a list or an object, alone or among other types. */
export function takesJson(schema: JsonSchema | undefined): boolean {
  if (!schema) return false;
  const types = new Set([schema.type ?? []].flat());
  return (
    types.has("array") ||
    types.has("object") ||
    (schema.anyOf ?? []).some(takesJson)
  );
}

function typeOf(schema: JsonSchema): string {
  if (schema.enum) return schema.enum.map(String).join("|");
  if (schema.anyOf) return schema.anyOf.map(typeOf).join("|");
  if (Array.isArray(schema.type)) return schema.type.join("|");
  if (schema.type === "array" && schema.items)
    return `${typeOf(schema.items).replace(/ as JSON$/, "")}[] as JSON`;
  if (schema.type === "object") return "object as JSON";
  return schema.type ?? "value";
}

function bounds({ minimum, maximum }: JsonSchema) {
  if (minimum !== undefined && maximum !== undefined)
    return `From ${minimum} to ${maximum}.`;
  if (minimum !== undefined) return `At least ${minimum}.`;
  if (maximum !== undefined) return `At most ${maximum}.`;
  return "";
}

/** Lines in two columns: what to type, and what it means. */
function columns(rows: [string, string][]) {
  const width = Math.max(...rows.map(([left]) => left.length)) + 2;
  return rows.map(([left, right]) =>
    `  ${left.padEnd(width)}${right}`.trimEnd(),
  );
}

/** A command's help: what it does, and each input field from its schema. */
export function commandHelp(command: CatalogCommand) {
  const { properties = {}, required = [] } = command.inputSchema;
  const fields = Object.entries(properties).map(
    ([name, schema]): [string, string] => [
      // A write's dry run is a switch, as `--dry-run`.
      name === "dryRun" ? "--dry-run" : `--${name} <${typeOf(schema)}>`,
      [
        schema.description ?? "",
        required.includes(name) ? "Required." : "",
        schema.default === undefined
          ? ""
          : `Default: ${JSON.stringify(schema.default)}.`,
        bounds(schema),
      ]
        .filter(Boolean)
        .join(" "),
    ],
  );
  return [
    `velkra ${command.domain} ${subcommand(command)}: ${command.title}`,
    "",
    command.description,
    command.writes
      ? "It records Business Events: try it first with --dry-run, which records nothing."
      : "It only reads: it records nothing.",
    "",
    `Usage: velkra ${command.domain} ${subcommand(command)} --store <profile>${fields.length ? " [input]" : ""} [--json]`,
    "",
    "Input:",
    ...(fields.length ? columns(fields) : ["  none"]),
    ...(Object.values(properties).some(takesJson)
      ? [
          "",
          "A list or an object is JSON: inline, read from a file as @<path>, or from stdin as @-.",
        ]
      : []),
    "",
    "Flags:",
    ...columns([
      ["--store <profile>", "The Store profile to act on."],
      ["--json", "Print the answer as JSON."],
      ["--help", "Show this help."],
    ]),
    "",
  ].join("\n");
}

/** The Store's commands, by domain, for `--help` without a command. */
export function catalogHelp(
  profile: string,
  url: string,
  commands: CatalogCommand[],
  domain?: string,
) {
  const lines = [`Commands of ${profile} (${url}):`];
  for (const name of domain ? [domain] : domainsOf(commands)) {
    lines.push("", name);
    lines.push(
      ...columns(
        commands
          .filter((command) => command.domain === name)
          .map((command): [string, string] => [
            subcommand(command),
            `${command.title}${command.writes ? " (records)" : ""}`,
          ]),
      ),
    );
  }
  lines.push(
    "",
    `Run velkra <domain> <command> --store ${profile} --help to see a command's input.`,
    "",
  );
  return lines.join("\n");
}
