import type { Clock } from "@velkra/core/events";

/** Issues the tokens Devices sync with. Each lasts 60 minutes or less. */
export interface TokenIssuer {
  issue(): Promise<{ token: string; expiresAt: Date }>;
}

/** The longest a token lives: a Device refused new tokens loses access within this time. */
export const TOKEN_LIFETIME_MINUTES = 60;

function expiryFrom(clock: Clock) {
  return new Date(clock.now().getTime() + TOKEN_LIFETIME_MINUTES * 60_000);
}

/**
 * Mints short-lived database tokens through the Turso Platform API
 * (https://docs.turso.tech/api-reference/databases/create-token).
 */
export function tursoPlatformTokens(
  config: { organization: string; database: string; apiToken: string },
  clock: Clock,
  fetchImpl: (url: string, init: RequestInit) => Promise<Response> = fetch,
): TokenIssuer {
  const url =
    `https://api.turso.tech/v1/organizations/${encodeURIComponent(config.organization)}` +
    `/databases/${encodeURIComponent(config.database)}/auth/tokens` +
    `?expiration=${TOKEN_LIFETIME_MINUTES}m&authorization=full-access`;
  return {
    async issue() {
      // Measured before the request, so the token never outlives the stated time.
      const expiresAt = expiryFrom(clock);
      const response = await fetchImpl(url, {
        method: "POST",
        headers: { authorization: `Bearer ${config.apiToken}` },
      });
      if (!response.ok)
        throw new Error(`Turso refused a database token: ${response.status}`);
      const json: unknown = await response.json();
      if (
        typeof json !== "object" ||
        json === null ||
        !("jwt" in json) ||
        typeof json.jwt !== "string"
      )
        throw new Error("Turso answered without a database token.");
      return { token: json.jwt, expiresAt };
    },
  };
}

/**
 * For a local sync server, which checks no tokens: Devices get an empty one.
 * Development only.
 */
export function unauthenticatedTokens(clock: Clock): TokenIssuer {
  return {
    issue: async () => ({ token: "", expiresAt: expiryFrom(clock) }),
  };
}
