import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

import { reviewList } from "@velkra/core/oversight";

import type { StoreEvents } from "../store/store-events";
import type { AgentConnections } from "./connections";

/** What the OAuth provider decrypts from an agent's access token. */
const tokenProps = z.object({ agentConnectionId: z.string() });

/** A tool's answer: the JSON as text, which every client reads, and as structured content. */
function answer(value: Record<string, unknown>) {
  // Dates and the like as JSON writes them.
  const json: Record<string, unknown> = JSON.parse(JSON.stringify(value));
  return {
    content: [{ type: "text" as const, text: JSON.stringify(json) }],
    structuredContent: json,
  };
}

function refusal(kind: string) {
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify({ error: kind }) }],
  };
}

/** The tools an agent reaches, run on the Store's events as the Administrator. */
function agentServer(store: StoreEvents | null) {
  const server = new McpServer({ name: "velkra", version: "1.0.0" });
  server.registerTool(
    "oversight_review_list",
    {
      title: "Review List",
      description:
        "The Administrator's Review List: each record flagged for her attention, why it is flagged, and whether she has marked it reviewed. It holds what phones have synced to the Store so far.",
      annotations: { readOnlyHint: true },
    },
    async () => {
      if (!store) return refusal("StoreUnavailable");
      return answer({ items: await reviewList({ events: await store() }) });
    },
  );
  return server;
}

/**
 * The remote MCP server, over stateless Streamable HTTP: each request is
 * answered by a server of its own, once its token's Agent Connection is
 * checked to be still active.
 */
export function mcpHandler(
  agents: AgentConnections,
  store: StoreEvents | null,
) {
  return {
    async fetch(request: Request, _env: unknown, context: { props?: unknown }) {
      const props = tokenProps.safeParse(context.props);
      const active = props.success
        ? await agents.active(props.data.agentConnectionId)
        : ({
            ok: false,
            error: { kind: "AgentConnectionNotFound" },
          } as const);
      if (!active.ok)
        return Response.json({ error: active.error.kind }, { status: 403 });
      const server = agentServer(store);
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      await server.connect(transport);
      return transport.handleRequest(request);
    },
  };
}
