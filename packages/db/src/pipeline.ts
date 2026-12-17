import { z } from "zod";

/**
 * SQL on the Store's Turso database itself, over its HTTP API (Hrana's
 * `/v2/pipeline`), as `turso db shell` runs it: Turso Cloud with a database
 * token, a local `tursodb` sync server with none. One statement per request:
 * the sync server accepts no other kind of request, so neither
 * `@libsql/client` nor `@tursodatabase/serverless` reaches it.
 */
export type StoreConnection = {
  /** The database's `https://` (or `libsql://`) URL, or a sync server's `http://` one. */
  url: string;
  authToken?: string;
};

const value = z.discriminatedUnion("type", [
  z.object({ type: z.literal("null") }),
  z.object({ type: z.literal("integer"), value: z.string() }),
  z.object({ type: z.literal("float"), value: z.number() }),
  z.object({ type: z.literal("text"), value: z.string() }),
  z.object({ type: z.literal("blob"), base64: z.string() }),
]);

const answer = z.object({
  results: z.tuple([
    z.discriminatedUnion("type", [
      z.object({
        type: z.literal("ok"),
        response: z.object({
          result: z.object({
            cols: z.array(z.object({ name: z.string().nullable() })),
            rows: z.array(z.array(value)),
          }),
        }),
      }),
      z.object({
        type: z.literal("error"),
        error: z.object({ message: z.string() }),
      }),
    ]),
  ]),
});

function toValue(argument: unknown) {
  if (argument === null || argument === undefined) return { type: "null" };
  if (typeof argument === "string") return { type: "text", value: argument };
  if (typeof argument === "boolean")
    return { type: "integer", value: argument ? "1" : "0" };
  if (typeof argument === "bigint")
    return { type: "integer", value: argument.toString() };
  if (typeof argument === "number")
    return Number.isInteger(argument)
      ? { type: "integer", value: argument.toString() }
      : { type: "float", value: argument };
  throw new Error(`No SQL value for a ${typeof argument}.`);
}

function fromValue(cell: z.infer<typeof value>) {
  if (cell.type === "null") return null;
  if (cell.type === "integer") return Number(cell.value);
  if (cell.type === "blob")
    return Uint8Array.from(atob(cell.base64), (c) => c.charCodeAt(0));
  return cell.value;
}

function parsedJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

/** Runs one statement and returns its column names and rows. */
export async function execute(
  { url, authToken }: StoreConnection,
  sql: string,
  args: readonly unknown[] = [],
) {
  const base = url.replace(/^libsql:/, "https:").replace(/\/$/, "");
  const response = await fetch(`${base}/v2/pipeline`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(authToken ? { authorization: `Bearer ${authToken}` } : {}),
    },
    body: JSON.stringify({
      requests: [{ type: "execute", stmt: { sql, args: args.map(toValue) } }],
    }),
  });
  const body = await response.text();
  const refused = (reason: string) =>
    new Error(`The Store refused \`${sql.slice(0, 80)}\`: ${reason}`);
  const parsed = response.ok
    ? answer.safeParse(parsedJson(body))
    : { success: false as const };
  if (!parsed.success) throw refused(`${response.status} ${body}`);
  const [result] = parsed.data.results;
  if (result.type === "error") throw refused(result.error.message);
  return {
    columns: result.response.result.cols.map((col) => col.name ?? ""),
    rows: result.response.result.rows.map((row) => row.map(fromValue)),
  };
}
