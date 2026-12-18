import { z } from "zod";

import type { Actor, Ports } from "@velkra/core/events";
import type { ListEventStore } from "@velkra/db/store";

import { recordedFor, recording, requestIds } from "./recording";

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

/**
 * The context a command runs in, opened once its input is valid: on the
 * Store's events, which take a write's events in one request.
 */
export type OpenContext = () => Promise<
  | {
      ok: true;
      context: CommandContext & { ports: { events: ListEventStore } };
    }
  | { ok: false; error: Refusal }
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
  /** Whether it ends something for good, as deactivating a Category does. */
  destructive: boolean;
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
    destructive: false,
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

/** What every write's description ends with. */
export const WRITE_NOTE =
  " Records Business Events as the Administrator, with the Agent Connection as their Device.";

/** What every write takes beside its own input. */
const WRITE_OPTIONS = {
  dryRun: z
    .boolean()
    .default(false)
    .describe(
      "Records nothing: answers the Business Events the call would record, or the refusal it would get.",
    ),
  requestId: z
    .uuid()
    .optional()
    .describe(
      "A UUID you choose for this request. Its first event takes it as its id, and a retry with the same requestId records nothing again: it answers the events already recorded.",
    ),
};

const writeOptions = z.object(WRITE_OPTIONS);

/** How a write's run ended: its events kept for the commit, or its refusal. */
type WriteResult = { ok: true } | { ok: false; error: Refusal };

/** A command that records Business Events, as `write` takes it. */
export type Write<Input extends z.ZodObject> = {
  domain: CommandDomain;
  /** What it does, as `create_product`; its name is its domain's, then this. */
  does: string;
  title: string;
  description: string;
  destructive?: boolean;
  input: Input;
  run(context: CommandContext, input: z.output<Input>): Promise<WriteResult>;
};

/** A write's definition, typed by its input, for `write` and `writeEach` to share. */
export function defineWrite<Input extends z.ZodObject>(command: Write<Input>) {
  return command;
}

/**
 * A command that records Business Events. It takes a dry run and a request
 * id, and answers the events it recorded: `{ dryRun, events }`, with
 * `repeated: true` when its request id had already recorded them.
 */
export function write<Input extends z.ZodObject>(
  command: Write<Input>,
): AgentCommand {
  const { domain, does } = command;
  return recorder({ ...command, name: `${domain}_${does}` });
}

/** The most items one call of a list write takes. */
export const MOST_ITEMS = 500;

/**
 * A write applied to a list in one call, named by what it does to the list,
 * as `set_reference_prices`. Its items run through the write in order, each
 * seeing the events the ones before it recorded, and all or nothing: a
 * refused item records nothing, and the refusal names its `index`, from 0.
 * The call's dry run and request id cover the whole list, and its events
 * reach the Store in one request.
 */
export function writeEach<Input extends z.ZodObject>(
  command: Write<Input>,
  list: { does: string; title: string; description: string },
): AgentCommand {
  const single = `${command.domain}_${command.does}`;
  return recorder({
    domain: command.domain,
    name: `${command.domain}_${list.does}`,
    title: list.title,
    description: `${list.description} Each item is the input of \`${single}\`, without dryRun or requestId. The items run in order, each seeing what the ones before it recorded, and all or nothing: when one is refused the call records nothing and its refusal names the item's \`index\`, from 0. Use it for bulk work: one call, one dry run, one requestId for the whole list.${WRITE_NOTE}`,
    destructive: command.destructive ?? false,
    input: z.strictObject({
      items: z
        .array(command.input)
        .min(1)
        .max(MOST_ITEMS)
        .describe(
          `The list, each item as \`${single}\` takes its input; at most ${MOST_ITEMS}.`,
        ),
    }),
    async run(context, { items }) {
      for (const [index, item] of items.entries()) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- each item sees the ones before it
        const result = await command.run(context, item);
        if (!result.ok) return { ok: false, error: { ...result.error, index } };
      }
      return { ok: true };
    },
  });
}

/** A command that records what `run` records, once its input is valid. */
function recorder<Input extends z.ZodObject>(
  command: Omit<Write<Input>, "does"> & { name: string },
): AgentCommand {
  const { name, domain, title, description } = command;
  const input = command.input.extend(WRITE_OPTIONS);
  return {
    name,
    domain,
    title,
    description,
    writes: true,
    destructive: command.destructive ?? false,
    input,
    async call(raw, open) {
      const parsed = input.safeParse(raw ?? {});
      if (!parsed.success)
        return { ok: false, error: inputInvalid(parsed.error) };
      // Read apart, as TypeScript cannot follow an extended schema's output.
      const { dryRun, requestId } = writeOptions.parse(parsed.data);
      const own = command.input.parse(
        Object.fromEntries(
          Object.entries(parsed.data).filter(
            ([key]) => !(key in WRITE_OPTIONS),
          ),
        ),
      );
      const opened = await open();
      if (!opened.ok) return opened;
      const { ports, actor } = opened.context;
      const answer = (events: unknown[], repeated: boolean) => ({
        ok: true as const,
        // Dates as JSON writes them, so both surfaces answer alike.
        value: JSON.parse(
          JSON.stringify({ dryRun, events, ...(repeated ? { repeated } : {}) }),
        ),
      });
      if (requestId) {
        const recorded = await recordedFor(ports.events, requestId);
        if (recorded.length > 0) return answer(recorded, true);
      }
      const { events, appended, commit } = recording(ports.events);
      const result = await command.run(
        {
          actor,
          ports: {
            ...ports,
            events,
            ids: requestId ? requestIds(requestId) : ports.ids,
          },
        },
        own,
      );
      if (!result.ok) return result;
      return answer(dryRun ? appended : await commit(), false);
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
