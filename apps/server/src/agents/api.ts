import { randomUUID } from "node:crypto";

import { listUsers } from "@velkra/core/access";
import type { Clock } from "@velkra/core/events";

import type { StoreEvents } from "../store/store-events";
import type { OpenContext } from "./commands";
import {
  type AgentConnection,
  type AgentConnections,
  REFUSAL_MESSAGES,
} from "./connections";
import { connectionId } from "./tokens";

/**
 * The context an Agent Connection's commands run in: the Store's events as
 * of the call (store-events.ts), acted on as the Administrator who approved it, while
 * the Store's events still name her one. Every Business Event it records
 * names the Agent Connection as its Device.
 */
function actingAs(
  connection: AgentConnection,
  store: StoreEvents | null,
  clock: Clock,
): OpenContext {
  return async () => {
    if (!store) return { ok: false, error: { kind: "StoreUnavailable" } };
    const events = await store();
    const user = (await listUsers({ events })).find(
      ({ id }) => id === connection.userId,
    );
    if (user?.role !== "administrator")
      return { ok: false, error: { kind: "AdministratorOnly" } };
    return {
      ok: true,
      context: {
        ports: { events, clock, ids: { next: randomUUID } },
        actor: { userId: user.id, role: user.role, deviceId: connection.id },
      },
    };
  };
}

/**
 * An API the OAuth provider serves to a valid access token: it answers only
 * while the token's Agent Connection may still act, so revoking or ending
 * it stops the very next call.
 */
export function agentApi(
  {
    agents,
    store,
    clock,
  }: {
    agents: AgentConnections;
    store: StoreEvents | null;
    clock: Clock;
  },
  answer: (request: Request, open: OpenContext) => Promise<Response>,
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
      return answer(request, actingAs(active.connection, store, clock));
    },
  };
}
