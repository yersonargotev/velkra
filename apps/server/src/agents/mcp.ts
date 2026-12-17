import {
  GrantType,
  OAuthError,
  type TokenExchangeCallbackOptions,
  type TokenExchangeCallbackResult,
} from "@cloudflare/workers-oauth-provider";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

import { reviewList } from "@velkra/core/oversight";

import type { StoreEvents } from "../store/store-events";
import { type AgentConnections, REFUSAL_MESSAGES } from "./connections";

/** What the OAuth provider decrypts from an agent's access token. */
const tokenProps = z.object({ agentConnectionId: z.string() });

/** How long one access token lets an agent call, at most. */
export const ACCESS_TOKEN_SECONDS = 60 * 60;
/** The shortest lifetime the OAuth provider accepts for a token or a grant. */
const MINIMUM_TTL_SECONDS = 60;

/** The Agent Connection a token's props name, or "" for one that names none. */
function connectionId(props: unknown) {
  const parsed = tokenProps.safeParse(props);
  return parsed.success ? parsed.data.agentConnectionId : "";
}

/**
 * Checks the Agent Connection on every token the provider issues: a revoked
 * or ended one gets none, and its grant is revoked. No token outlives the
 * connection, so refreshing stops 12 hours after approval, with no renewal.
 */
export function agentTokenLifetimes(agents: AgentConnections) {
  return async ({
    grantType,
    props,
  }: TokenExchangeCallbackOptions): Promise<TokenExchangeCallbackResult> => {
    const active = await agents.active(connectionId(props));
    if (!active.ok)
      throw new OAuthError("invalid_grant", {
        description: REFUSAL_MESSAGES[active.error.kind],
      });
    const { secondsLeft } = active;
    // The provider issues nothing for under a minute (KV's shortest expiry);
    // in a connection's last minute its token may outlast it, but every call
    // checks the connection, so it is refused all the same.
    const lastMinute = secondsLeft < MINIMUM_TTL_SECONDS;
    return {
      accessTokenTTL: Math.max(
        MINIMUM_TTL_SECONDS,
        Math.min(ACCESS_TOKEN_SECONDS, secondsLeft),
      ),
      // At the code exchange only: the grant ends with the connection.
      ...(grantType === GrantType.AUTHORIZATION_CODE
        ? { refreshTokenTTL: lastMinute ? 0 : secondsLeft }
        : {}),
    };
  };
}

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
      const active = await agents.active(connectionId(context.props));
      if (!active.ok) {
        const message = REFUSAL_MESSAGES[active.error.kind];
        // An invalid token by OAuth's rules, so the client asks for a new
        // login rather than retrying; the message says why.
        return Response.json(
          { error: active.error.kind, message },
          {
            status: 401,
            headers: {
              "www-authenticate": `Bearer error="invalid_token", error_description="${message}"`,
            },
          },
        );
      }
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
