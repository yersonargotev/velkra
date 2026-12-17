import {
  AuthorizationError,
  type OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";
import { Hono } from "hono";
import { z } from "zod";

import { listUsers } from "@velkra/core/access";

import type { DeviceRegistry } from "../devices/registry";
import { requireDevice } from "../devices/require-device";
import type { StoreEvents } from "../store/store-events";
import {
  endedPage,
  PAGE_HEADERS,
  refusedPage,
  waitingPage,
} from "./authorize-page";
import type { AgentConnections } from "./connections";

/** What the OAuth provider hands the routes it does not handle itself. */
export type OAuthBindings = { OAUTH_PROVIDER: OAuthHelpers };

/** The name an Agent Connection gets when its client registered none. */
const UNNAMED_CLIENT = "Agente";

/**
 * Connecting an agent: its authorization page shows a short code, and the
 * Administrator approves it from her own Device, which creates the Agent
 * Connection the agent then acts through.
 */
export function agentRoutes(
  devices: DeviceRegistry,
  agents: AgentConnections,
  store: StoreEvents | null,
) {
  return new Hono<{ Bindings: OAuthBindings }>()
    .get("/authorize", async (c) => {
      const oauth = c.env.OAUTH_PROVIDER;
      let request;
      try {
        request = await oauth.parseAuthRequest(c.req.raw);
      } catch (error) {
        if (!(error instanceof AuthorizationError)) throw error;
        if (error.redirectTo) return c.redirect(error.redirectTo);
        return c.html(refusedPage(error.description), 400, PAGE_HEADERS);
      }
      const client = await oauth.lookupClient(request.clientId);
      const { secret } = await agents.start(
        client?.clientName?.trim() || UNNAMED_CLIENT,
        request,
      );
      // The page's own address, so refreshing it waits on the same code.
      return c.redirect(`/authorize/${secret}`, 303);
    })
    .get("/authorize/:secret", async (c) => {
      const approval = await agents.approval(c.req.param("secret"));
      if (approval.kind === "Waiting")
        return c.html(waitingPage(approval), 200, PAGE_HEADERS);
      if (approval.kind === "Ended")
        return c.html(endedPage(), 410, PAGE_HEADERS);
      const { connection, request } = approval;
      const { redirectTo } = await c.env.OAUTH_PROVIDER.completeAuthorization({
        request,
        // Each Agent Connection is a grant of its own, so approving another
        // never ends this one.
        userId: connection.id,
        metadata: { clientName: connection.clientName },
        scope: request.scope,
        props: { agentConnectionId: connection.id },
      });
      c.header("referrer-policy", "no-referrer");
      return c.redirect(redirectTo);
    })
    .get("/agent-approvals/:code", requireDevice(devices), async (c) => {
      const waiting = await agents.waitingFor(c.req.param("code"));
      if (!waiting) return c.json({ error: "CodeNotApprovable" }, 400);
      return c.json(waiting);
    })
    .post("/agent-connections", requireDevice(devices), async (c) => {
      const body = z
        .object({ code: z.string(), userId: z.string() })
        .safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json({ error: "CodeNotApprovable" }, 400);
      if (!store) return c.json({ error: "StoreUnavailable" }, 503);
      // Her role as the Store's events record it, not as the Device says.
      const users = await listUsers({ events: await store() });
      const user = users.find(({ id }) => id === body.data.userId);
      if (user?.role !== "administrator")
        return c.json({ error: "AdministratorOnly" }, 403);
      const result = await agents.approve({
        code: body.data.code,
        userId: user.id,
        deviceId: c.var.deviceId,
      });
      if (!result.ok) return c.json({ error: result.error.kind }, 400);
      const { connection } = result;
      return c.json(
        {
          agentConnectionId: connection.id,
          clientName: connection.clientName,
          approvedAt: connection.approvedAt.toISOString(),
          endsAt: connection.endsAt.toISOString(),
        },
        201,
      );
    });
}
