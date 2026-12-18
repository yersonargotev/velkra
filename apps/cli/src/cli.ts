import { Failure, USAGE_EXIT } from "./failure";
import {
  catalogHelp,
  catalogListing,
  commandHelp,
  type JsonSchema,
  subcommand,
  USAGE,
} from "./help";
import { type Profile, readProfiles, saveProfile } from "./profiles";
import { callApi, type Http, login, type LoginDeps, revoke } from "./session";

/** Everything the CLI reaches outside itself, so tests point it at an in-process API. */
export type Deps = Omit<LoginDeps, "say"> & {
  /** Where profiles are kept. */
  configDir: string;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
};

/** Flags that never take a value. */
const SWITCHES = new Set(["json", "help"]);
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

/** A flag's text as its field's schema reads it; the API judges the rest. */
function coerce(value: string | true, schema: JsonSchema | undefined) {
  if (value === true) return true;
  const type = schema?.type;
  if ((type === "integer" || type === "number") && value.trim() !== "") {
    const number = Number(value);
    return Number.isFinite(number) ? number : value;
  }
  if (type === "boolean" && (value === "true" || value === "false"))
    return value === "true";
  if (type === "array" || type === "object") {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      return value;
    }
  }
  return value;
}

function available(names: string[]) {
  return names.length
    ? `Profiles: ${names.join(", ")}.`
    : "No profiles yet: log in with velkra login --store <profile> --url <api-url>.";
}

/** The profile `--store` names; every command needs one, and none is the default. */
async function chosenProfile(deps: Deps, flags: Args["flags"]) {
  const profiles = await readProfiles(deps.configDir);
  const names = Object.keys(profiles).toSorted();
  const name = flags.get("store");
  if (typeof name !== "string")
    throw new Failure(
      `Name the Store's profile with --store <profile>: there is no default Store. ${available(names)}`,
      USAGE_EXIT,
    );
  const profile = profiles[name];
  if (!profile)
    throw new Failure(
      `No profile named "${name}". ${available(names)}`,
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
  const name = flags.get("store");
  if (typeof name !== "string")
    throw new Failure(
      `Name the profile to log in to with --store <profile>. ${available(Object.keys(profiles).toSorted())}`,
      USAGE_EXIT,
    );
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
  let listing;
  try {
    listing = catalogListing.safeParse(JSON.parse(text));
  } catch {
    listing = null;
  }
  if (!response.ok || !listing?.success)
    throw new Failure(
      `Listing the Store's commands failed (${response.status}): ${text}`,
    );
  return listing.data.commands;
}

/** Runs a command of the Store's catalog, or shows its help. */
async function storeCommand(
  deps: Deps,
  [domain, does, ...extra]: string[],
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
  const domains = [...new Set(commands.map((command) => command.domain))];
  if (!domains.includes(domain))
    throw new Failure(
      `No domain named "${domain}". Domains: ${domains.join(", ")}.`,
      USAGE_EXIT,
    );
  const command = commands.find(
    (candidate) =>
      candidate.domain === domain && subcommand(candidate) === does,
  );
  if (!command) {
    if (does) deps.stderr(`No command named "${does}" in ${domain}.\n`);
    deps.stdout(catalogHelp(name, profile.url, commands, domain));
    return help && !does ? 0 : USAGE_EXIT;
  }
  if (help) {
    deps.stdout(commandHelp(command));
    return 0;
  }
  if (extra.length)
    throw new Failure(`Unexpected arguments: ${extra.join(" ")}`, USAGE_EXIT);

  const input: Record<string, unknown> = {};
  for (const [field, value] of flags)
    if (!OWN_FLAGS.has(field))
      input[field] = coerce(value, command.inputSchema.properties?.[field]);
  const response = await call(`/api/${command.name}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  const text = await response.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Failure(`The API answered ${response.status}: ${text}`);
  }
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
