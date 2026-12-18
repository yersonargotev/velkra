import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { Hono, type MiddlewareHandler } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";

import type { Clock } from "@velkra/core/events";

import { agentApi } from "./agents/api";
import type { AgentConnections } from "./agents/connections";
import { mcpAnswer } from "./agents/mcp";
import type { OAuthKv } from "./agents/memory-kv";
import { REST_ROUTE, restAnswer } from "./agents/rest";
import { agentRoutes, type OAuthBindings } from "./agents/routes";
import {
  ACCESS_TOKEN_SECONDS,
  agentTokenLifetimes,
  REFRESH_TOKEN_SECONDS,
} from "./agents/tokens";
import type { DeviceRegistry } from "./devices/registry";
import { deviceRoutes } from "./devices/routes";
import type { StoreEvents } from "./store/store-events";
import { syncRoutes } from "./sync/routes";
import type { TokenIssuer } from "./sync/turso-tokens";

export type AppDependencies = {
  devices: DeviceRegistry;
  /** Agent Connections and the logins that create them. */
  agents: AgentConnections;
  tokens: TokenIssuer;
  /** The Turso database Devices sync with, or null to keep each Device's records local. */
  syncUrl: string | null;
  /**
   * The Business Events in that database, or null without one: what agents'
   * tools run core against (ADR 0005).
   */
  store: StoreEvents | null;
  /** Where the OAuth provider keeps clients, grants, and tokens: the Store's KV namespace. */
  oauthKv: OAuthKv;
  /** The API's origin as agents reach it, such as `https://velkra-api.example.dev`. */
  origin: string;
  clock: Clock;
};

/** What a Worker hands each request; the provider sets the token's props on it. */
export type RequestContext = {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
  props: unknown;
};

/** A request's context on Bun, where nothing outlives the response. */
function bunContext(): RequestContext {
  return {
    waitUntil: (promise) => {
      promise.catch((error: unknown) => console.error(error));
    },
    passThroughOnException: () => {},
    props: {},
  };
}

/**
 * The API: the Devices' routes, and the OAuth 2.1 provider that lets agents
 * log in and reach the command catalog: the remote MCP server at `/mcp`, and
 * REST at `/api/<command>`. `middleware` runs on the Devices' routes and the
 * authorization page.
 */
export function createApp(
  {
    devices,
    agents,
    tokens,
    syncUrl,
    store,
    oauthKv,
    origin,
    clock,
  }: AppDependencies,
  middleware: MiddlewareHandler[] = [],
) {
  const routes = new Hono<{ Bindings: OAuthBindings }>();
  for (const handler of middleware) routes.use(handler);
  routes
    .get("/", (c) => c.text("OK"))
    .route("/", deviceRoutes(devices, agents, syncUrl))
    .route("/", syncRoutes(devices, tokens))
    .route("/", agentRoutes(devices, agents, store));

  // Who agents' commands act through, on both surfaces.
  const acting = { agents, store, clock };
  const provider = new OAuthProvider({
    apiHandlers: {
      "/mcp": agentApi(acting, mcpAnswer),
      [REST_ROUTE]: agentApi(acting, restAnswer),
    },
    defaultHandler: routes,
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/oauth/token",
    clientRegistrationEndpoint: "/oauth/register",
    // An hour per access token, renewed until the Agent Connection ends,
    // 12 hours after approval: the exchange checks it and bounds both.
    accessTokenTTL: ACCESS_TOKEN_SECONDS,
    refreshTokenTTL: REFRESH_TOKEN_SECONDS,
    tokenExchangeCallback: agentTokenLifetimes(agents),
    // Clients such as claude.ai name themselves by a metadata document's URL.
    clientIdMetadataDocumentEnabled: true,
    // The whole API is the one resource agents' tokens are for: MCP and REST.
    resourceMetadata: {
      resource: origin,
      authorization_servers: [origin],
    },
  });
  const env = { OAUTH_KV: oauthKv };

  return {
    fetch(request: Request, context: RequestContext = bunContext()) {
      return provider.fetch(request, env, context);
    },
  };
}

/** The API as it runs: request logging, and CORS for the web app's origin on the Devices' routes. */
export function createServer({
  corsOrigin,
  ...dependencies
}: AppDependencies & { corsOrigin: string }) {
  return createApp(dependencies, [
    logger(),
    cors({ origin: corsOrigin, allowMethods: ["GET", "POST", "OPTIONS"] }),
  ]);
}
