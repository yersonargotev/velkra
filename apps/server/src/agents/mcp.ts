// The low-level Server, since McpServer answers invalid input with its own
// error text, and agents get the same structured refusal over MCP as over REST.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

import {
  callCommand,
  COMMANDS,
  inputJsonSchema,
  type OpenContext,
  refusalJson,
} from "./commands";

const INSTRUCTIONS =
  "Velkra runs a furniture and appliance Store. These tools act as the Administrator through her Agent Connection. Reads see what the Store's phones have synced so far: an offline phone's records appear after it syncs. Amounts are whole Colombian pesos, and dates are Bogota dates, as 2026-12-15. Every write takes `dryRun: true`, which records nothing and answers the Business Events it would record, and an optional `requestId` you choose, so a retry records nothing twice: dry-run first, since recorded events are never deleted. For bulk work, the list writes (as `catalog_set_reference_prices`) apply a list of items in one call, all or nothing, a refused item named by its `index`. A refused or invalid call answers a tool error whose JSON names the refusal as `error`, with its fields.";

/** Each command as an MCP tool, its input schema the one it validates. */
const TOOLS = COMMANDS.map((command) => ({
  name: command.name,
  title: command.title,
  description: command.description,
  inputSchema: inputJsonSchema(command),
  annotations: command.writes
    ? { readOnlyHint: false, destructiveHint: command.destructive }
    : { readOnlyHint: true },
}));

function toolResult(value: Record<string, unknown>, isError: boolean) {
  return {
    // The JSON as text, which every client reads, and as structured content.
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
    structuredContent: value,
    ...(isError ? { isError } : {}),
  };
}

/** A server of its own for one request, whose tools are the command catalog. */
function agentServer(open: OpenContext) {
  const server = new Server(
    { name: "velkra", version: "1.0.0" },
    { capabilities: { tools: {} }, instructions: INSTRUCTIONS },
  );
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: TOOLS }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const outcome = await callCommand(params.name, params.arguments, open);
    return outcome.ok
      ? toolResult(outcome.value, false)
      : toolResult(refusalJson(outcome.error), true);
  });
  return server;
}

/** The remote MCP server, over stateless Streamable HTTP. */
export async function mcpAnswer(request: Request, open: OpenContext) {
  const server = agentServer(open);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(request);
}
