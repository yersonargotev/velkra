import {
  GrantType,
  OAuthError,
  type TokenExchangeCallbackOptions,
  type TokenExchangeCallbackResult,
} from "@cloudflare/workers-oauth-provider";
import { z } from "zod";

import {
  type AgentConnections,
  CONNECTION_HOURS,
  REFUSAL_MESSAGES,
} from "./connections";

/** What the OAuth provider decrypts from an agent's access token. */
const tokenProps = z.object({ agentConnectionId: z.string() });

/** How long one access token lets an agent call, at most. */
export const ACCESS_TOKEN_SECONDS = 60 * 60;
/** How long a grant may be refreshed: until the Agent Connection ends. */
export const REFRESH_TOKEN_SECONDS = CONNECTION_HOURS * 60 * 60;
/** The shortest lifetime the OAuth provider accepts for a token or a grant. */
const MINIMUM_TTL_SECONDS = 60;

/** The Agent Connection a token's props name, or "" for one that names none. */
export function connectionId(props: unknown) {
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
