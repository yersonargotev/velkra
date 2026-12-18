import { callCommand, type OpenContext, refusalJson } from "./commands";

/** Where REST answers each command, by its name: `/api/reports_period`. */
export const REST_ROUTE = "/api";

/** The status of a refusal; any other refusal of a command is a 400. */
const STATUS: Record<string, number> = {
  CommandNotFound: 404,
  AdministratorOnly: 403,
  StoreUnavailable: 503,
};

/**
 * The REST API: `POST /api/<name>` with the command's input as a JSON body,
 * answered with the same JSON as its MCP tool, or its refusal with a 4xx.
 */
export async function restAnswer(request: Request, open: OpenContext) {
  if (request.method !== "POST")
    return Response.json(
      { error: "MethodNotAllowed" },
      { status: 405, headers: { allow: "POST" } },
    );
  const name = new URL(request.url).pathname.slice(REST_ROUTE.length + 1);
  const body = await request.text();
  let input: unknown = {};
  try {
    if (body.trim()) input = JSON.parse(body);
  } catch {
    return Response.json(
      {
        error: "InputInvalid",
        issues: [{ field: "", message: "The body is not JSON" }],
      },
      { status: 400 },
    );
  }
  const outcome = await callCommand(name, input, open);
  if (outcome.ok) return Response.json(outcome.value);
  return Response.json(refusalJson(outcome.error), {
    status: STATUS[outcome.error.kind] ?? 400,
  });
}
