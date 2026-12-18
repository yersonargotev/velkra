import skill from "../skill/SKILL.md" with { type: "text" };
import { Failure, USAGE_EXIT } from "./failure";
import {
  catalogHelp,
  catalogListing,
  commandHelp,
  domainsOf,
  type JsonSchema,
  subcommand,
  USAGE,
} from "./help";
import { parseJson } from "./json";
import { type Profile, readProfiles, saveProfile } from "./profiles";
import { callApi, type Http, login, type LoginDeps, revoke } from "./session";

/** Everything the CLI reaches outside itself, so tests point it at an in-process API. */
export type Deps = Omit<LoginDeps, "say"> & {
  /** Where profiles are kept. */
  configDir: string;
  /** A file's text, its path as typed. */
  readFile: (path: string) => Promise<string>;
  /** Everything piped to the CLI. */
  readStdin: () => Promise<string>;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
};

/** Flags that never take a value. */
const SWITCHES = new Set(["json", "help", "dry-run", "dryRun"]);
/** Flags of the CLI itself, never input fields. */
const OWN_FLAGS = new Set(["store", "url", "json", "help"]);

type Args = { positionals: string[]; flags: Map<string, string | true> };

/** `--name value`, `--name=value`, or a bare `--name` before another flag or at the end. */
function parse(argv: string[]): Args {
  const positionals: string[] = [];
  const flags = new Map<string, string | true>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (arg === "-h") flags.set("help", true);
    else if (arg.startsWith("--")) {
      const body = arg.slice(2);
      const equals = body.indexOf("=");
      if (equals >= 0) flags.set(body.slice(0, equals), body.slice(equals + 1));
      else {
        const next = argv[i + 1];
        if (SWITCHES.has(body) || next === undefined || next.startsWith("--"))
          flags.set(body, true);
        else {
          flags.set(body, next);
          i++;
        }
      }
    } else positionals.push(arg);
  }
  return { positionals, flags };
}

/** A flag's text as one JSON Schema type reads it, or the text itself. */
function read(value: string, type: string) {
  if ((type === "integer" || type === "number") && value.trim() !== "") {
    const number = Number(value);
    return Number.isFinite(number) ? number : value;
  }
  if (type === "boolean" && (value === "true" || value === "false"))
    return value === "true";
  if (type === "null" && value === "null") return null;
  if (type === "array" || type === "object") return parseJson(value) ?? value;
  return value;
}

/**
 * A flag's text as its field's schema reads it; the API judges the rest. A
 * field of several types, or a union, reads as the first that takes the
 * text: a nullable price as a number, `null` as null, a payment's source as
 * JSON.
 */
function coerce(value: string | true, schema: JsonSchema | undefined): unknown {
  if (value === true) return true;
  for (const type of [schema?.type ?? []].flat()) {
    const typed = read(value, type);
    if (typed !== value) return typed;
  }
  for (const member of schema?.anyOf ?? []) {
    const typed = coerce(value, member);
    if (typed !== value) return typed;
  }
  return value;
}

/** Whether a field takes JSON: a list or an object, alone or among other types. */
function takesJson(schema: JsonSchema | undefined): boolean {
  if (!schema) return false;
  const types = new Set([schema.type ?? []].flat());
  return (
    types.has("array") ||
    types.has("object") ||
    (schema.anyOf ?? []).some(takesJson)
  );
}

/**
 * A JSON field's flag as `@<path>` reads its JSON from that file, and as
 * `@-` from stdin; any other value is the flag's own text.
 */
async function flagText(
  deps: Deps,
  flag: string,
  value: string | true,
  schema: JsonSchema | undefined,
) {
  if (typeof value !== "string" || !value.startsWith("@") || !takesJson(schema))
    return value;
  const path = value.slice(1);
  let text;
  try {
    text = path === "-" ? await deps.readStdin() : await deps.readFile(path);
  } catch (error) {
    throw new Failure(
      `--${flag}: could not read ${path === "-" ? "stdin" : path}: ${error instanceof Error ? error.message : String(error)}`,
      USAGE_EXIT,
    );
  }
  if (parseJson(text) === undefined)
    throw new Failure(
      `--${flag}: ${path === "-" ? "stdin" : path} holds no JSON.`,
      USAGE_EXIT,
    );
  return text;
}

/** The input field a flag names, written as it is or in kebab case: `--dry-run` is `dryRun`. */
function fieldOf(flag: string) {
  return flag.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

function available(names: string[]) {
  return names.length
    ? `Profiles: ${names.join(", ")}.`
    : "No profiles yet: log in with velkra login --store <profile> --url <api-url>.";
}

/** The profile name `--store` gives; every command needs one, and none is the default. */
function storeFlag(flags: Args["flags"], profiles: Record<string, Profile>) {
  const name = flags.get("store");
  if (typeof name !== "string")
    throw new Failure(
      `Name the Store's profile with --store <profile>: there is no default Store. ${available(Object.keys(profiles).toSorted())}`,
      USAGE_EXIT,
    );
  return name;
}

/** The existing profile `--store` names. */
async function chosenProfile(deps: Deps, flags: Args["flags"]) {
  const profiles = await readProfiles(deps.configDir);
  const name = storeFlag(flags, profiles);
  const profile = profiles[name];
  if (!profile)
    throw new Failure(
      `No profile named "${name}". ${available(Object.keys(profiles).toSorted())}`,
      USAGE_EXIT,
    );
  return { name, profile };
}

/** Whether a value prints on lines of its own: a non-empty object or array. */
function nested(item: unknown): item is object {
  return (
    typeof item === "object" && item !== null && Object.keys(item).length > 0
  );
}

function scalar(item: unknown) {
  if (Array.isArray(item)) return "[]";
  if (typeof item === "object" && item !== null) return "{}";
  return String(item);
}

/** Plain text for a person: one `key: value` per line, nested by indent. */
function readable(value: unknown, indent = ""): string[] {
  if (!nested(value)) return [`${indent}${scalar(value)}`];
  const lines: string[] = [];
  if (Array.isArray(value))
    for (const item of value) {
      if (!nested(item)) {
        lines.push(`${indent}- ${scalar(item)}`);
        continue;
      }
      const [first = "", ...rest] = readable(item, `${indent}  `);
      lines.push(`${indent}- ${first.slice(indent.length + 2)}`, ...rest);
    }
  else
    for (const [key, item] of Object.entries(value))
      if (nested(item))
        lines.push(`${indent}${key}:`, ...readable(item, `${indent}  `));
      else lines.push(`${indent}${key}: ${scalar(item)}`);
  return lines;
}

async function loginCommand(deps: Deps, flags: Args["flags"]) {
  const profiles = await readProfiles(deps.configDir);
  const name = storeFlag(flags, profiles);
  const given = flags.get("url");
  const raw = typeof given === "string" ? given : profiles[name]?.url;
  if (!raw)
    throw new Failure(
      `A new profile needs the Store's API URL: velkra login --store ${name} --url <api-url>`,
      USAGE_EXIT,
    );
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Failure(`Not a URL: ${raw}`, USAGE_EXIT);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:")
    throw new Failure(`Not an http(s) URL: ${raw}`, USAGE_EXIT);
  const session = await login(
    { ...deps, say: (line) => deps.stdout(`${line}\n`) },
    url.origin,
  );
  await saveProfile(deps.configDir, name, { url: url.origin, session });
  deps.stdout(`Logged in to ${name} (${url.origin}).\n`);
  return 0;
}

async function logoutCommand(deps: Deps, flags: Args["flags"]) {
  const { name, profile } = await chosenProfile(deps, flags);
  if (!profile.session) {
    deps.stdout(`Not logged in to ${name}.\n`);
    return 0;
  }
  await revoke(deps, profile.session);
  await saveProfile(deps.configDir, name, { ...profile, session: null });
  deps.stdout(`Logged out of ${name}.\n`);
  return 0;
}

/** The Store's commands, from its `GET /api` answer. */
async function readCatalog(response: Response) {
  const text = await response.text();
  const listing = catalogListing.safeParse(parseJson(text));
  if (!response.ok || !listing.success)
    throw new Failure(
      `Listing the Store's commands failed (${response.status}): ${text}`,
    );
  return listing.data.commands;
}

/** Runs a command of the Store's catalog, or shows its help. */
async function storeCommand(
  deps: Deps,
  [domain, commandName, ...extra]: string[],
  flags: Args["flags"],
) {
  const { name, profile } = await chosenProfile(deps, flags);
  let current: Profile = profile;
  const http: Http = deps;
  const call = (path: string, init?: RequestInit) =>
    callApi(
      http,
      name,
      current,
      async (session) => {
        current = { ...current, session };
        await saveProfile(deps.configDir, name, current);
      },
      path,
      init,
    );

  const commands = await readCatalog(await call("/api"));
  const help = flags.has("help");
  if (!domain) {
    deps.stdout(catalogHelp(name, profile.url, commands));
    return help ? 0 : USAGE_EXIT;
  }
  const domains = domainsOf(commands);
  if (!domains.includes(domain))
    throw new Failure(
      `No domain named "${domain}". Domains: ${domains.join(", ")}.`,
      USAGE_EXIT,
    );
  const command = commands.find(
    (candidate) =>
      candidate.domain === domain && subcommand(candidate) === commandName,
  );
  if (!command) {
    if (commandName)
      deps.stderr(`No command named "${commandName}" in ${domain}.\n`);
    deps.stdout(catalogHelp(name, profile.url, commands, domain));
    return help && !commandName ? 0 : USAGE_EXIT;
  }
  if (help) {
    deps.stdout(commandHelp(command));
    return 0;
  }
  if (extra.length)
    throw new Failure(`Unexpected arguments: ${extra.join(" ")}`, USAGE_EXIT);

  const input = Object.fromEntries(
    await Promise.all(
      [...flags]
        .filter(([flag]) => !OWN_FLAGS.has(flag))
        .map(async ([flag, value]) => {
          const field = fieldOf(flag);
          const schema = command.inputSchema.properties?.[field];
          return [
            field,
            coerce(await flagText(deps, flag, value, schema), schema),
          ];
        }),
    ),
  );
  const response = await call(`/api/${command.name}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  const text = await response.text();
  const body = parseJson(text);
  if (body === undefined)
    throw new Failure(`The API answered ${response.status}: ${text}`);
  if (!response.ok) {
    deps.stderr(`${JSON.stringify(body, null, 2)}\n`);
    return 1;
  }
  deps.stdout(
    `${flags.has("json") ? JSON.stringify(body, null, 2) : readable(body).join("\n")}\n`,
  );
  return 0;
}

/** Runs the CLI on its arguments, as `velkra <argv>`, and answers its exit code. */
export async function run(argv: string[], deps: Deps): Promise<number> {
  const { positionals, flags } = parse(argv);
  try {
    const [first] = positionals;
    if (first === "login") return await loginCommand(deps, flags);
    if (first === "logout") return await logoutCommand(deps, flags);
    if (first === "skill") {
      deps.stdout(skill);
      return 0;
    }
    if (!first && !flags.has("store")) {
      deps.stdout(USAGE);
      return 0;
    }
    return await storeCommand(deps, positionals, flags);
  } catch (error) {
    if (!(error instanceof Failure)) throw error;
    deps.stderr(`velkra: ${error.message}\n`);
    return error.exitCode;
  }
}
