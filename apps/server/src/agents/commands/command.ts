import { z } from "zod";

import type { Actor, Ports } from "@velkra/core/events";

/**
 * The domains agents reach: the back-office only. Sales, Layaways, Daily
 * Closes, Customers, the Opening State, and access stay on the phones.
 */
export type CommandDomain =
  "catalog" | "stock" | "purchasing" | "cash" | "oversight" | "reports";

/** What a command runs with: core's ports on the Store's events, and the Administrator the Agent Connection acts as. */
export type CommandContext = { ports: Ports; actor: Actor };

/** Why a command gives no answer: its kind, and the fields that explain it, as core's refusals carry them. */
export type Refusal = { kind: string } & Record<string, unknown>;

/** A command's outcome: its answer as plain JSON, or its refusal. */
export type Outcome =
  { ok: true; value: Record<string, unknown> } | { ok: false; error: Refusal };

/** The context a command runs in, opened once its input is valid. */
export type OpenContext = () => Promise<
  { ok: true; context: CommandContext } | { ok: false; error: Refusal }
>;

/** One command agents reach, by the same name and input over MCP and REST. */
export type AgentCommand = {
  /** Its domain, then what it does, as `reports_period`. */
  name: string;
  domain: CommandDomain;
  title: string;
  description: string;
  /** Whether it records Business Events. */
  writes: boolean;
  /** Its input, which both surfaces validate and publish. */
  input: z.ZodObject;
  /** Validates the input, then runs the command in the context `open` gives. */
  call(input: unknown, open: OpenContext): Promise<Outcome>;
};

/** The fields an input got wrong, each named by its path, as `from` or `lines.0.quantity`. */
function inputInvalid(error: z.ZodError): Refusal {
  return {
    kind: "InputInvalid",
    issues: error.issues.flatMap((issue) =>
      issue.code === "unrecognized_keys"
        ? issue.keys.map((key) => ({
            field: [...issue.path, key].join("."),
            message: "Unknown field",
          }))
        : [{ field: issue.path.join("."), message: issue.message }],
    ),
  };
}

/** A command that only reads the Store's events. */
export function read<Input extends z.ZodObject>(command: {
  domain: CommandDomain;
  /** What it does, as `list_products`; its name is its domain's, then this. */
  does: string;
  title: string;
  description: string;
  input: Input;
  run(context: CommandContext, input: z.output<Input>): Promise<Outcome>;
}): AgentCommand {
  const { domain, does, title, description, input } = command;
  return {
    name: `${domain}_${does}`,
    domain,
    title,
    description,
    writes: false,
    input,
    async call(raw, open) {
      const parsed = input.safeParse(raw ?? {});
      if (!parsed.success)
        return { ok: false, error: inputInvalid(parsed.error) };
      const opened = await open();
      if (!opened.ok) return opened;
      const outcome = await command.run(opened.context, parsed.data);
      // Dates and the like as JSON writes them, so both surfaces answer alike.
      return outcome.ok
        ? { ok: true, value: JSON.parse(JSON.stringify(outcome.value)) }
        : outcome;
    },
  };
}

/** A refusal as both surfaces answer it: its kind as `error`, beside its fields. */
export function refusalJson({ kind, ...fields }: Refusal) {
  return { error: kind, ...fields };
}

/** A list as an answer under its name. */
export function listed(name: string, items: unknown): Outcome {
  return { ok: true, value: { [name]: items } };
}

/** A core result carrying a report, as an answer or its refusal. */
export function reported(
  result: { ok: true; report: unknown } | { ok: false; error: Refusal },
): Outcome {
  return result.ok ? { ok: true, value: { report: result.report } } : result;
}

const DATE_MESSAGE = "A Bogota date, as 2026-12-15";

/** A Bogota calendar date, as `2026-12-15`. */
export const bogotaDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { message: DATE_MESSAGE, abort: true })
  .refine((date) => {
    // 2026-02-31 rolls over to 2026-03-03, so it is no calendar date.
    const day = new Date(`${date}T00:00:00Z`);
    return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(date);
  }, DATE_MESSAGE);

/** An input with no fields. */
export const noInput = z.strictObject({});
