import { expect, test } from "bun:test";

import { reusedTokens, tursoPlatformTokens } from "../src/sync/turso-tokens";
import { fixedClock } from "./support";

const config = {
  organization: "velkra",
  database: "store",
  apiToken: "platform-api-token",
};

test("mints a full-access database token through the Turso Platform API that expires within 60 minutes", async () => {
  const clock = fixedClock("2026-12-15T15:00:00Z");
  const requests: Request[] = [];
  const tokens = tursoPlatformTokens(config, clock, async (url, init) => {
    requests.push(new Request(url, init));
    // The documented answer: https://docs.turso.tech/api-reference/databases/create-token
    return Response.json({ jwt: "eyJ.minted.jwt" });
  });

  const issued = await tokens.issue();

  expect(issued).toEqual({
    token: "eyJ.minted.jwt",
    expiresAt: new Date("2026-12-15T16:00:00Z"),
  });
  const [request] = requests;
  expect(request?.method).toBe("POST");
  expect(request?.url).toBe(
    "https://api.turso.tech/v1/organizations/velkra/databases/store/auth/tokens?expiration=60m&authorization=full-access",
  );
  expect(request?.headers.get("authorization")).toBe(
    "Bearer platform-api-token",
  );
});

test("fails loudly when Turso refuses to mint a token", async () => {
  const tokens = tursoPlatformTokens(
    config,
    fixedClock("2026-12-15T15:00:00Z"),
    async () => Response.json({ error: "unauthorized" }, { status: 401 }),
  );

  const failure = await tokens.issue().catch(String);

  expect(failure).toBe("Error: Turso refused a database token: 401");
});

test("hands every Device the same token until five minutes before it expires, then mints another", async () => {
  const clock = fixedClock("2026-12-15T15:00:00Z");
  let minted = 0;
  const tokens = reusedTokens(
    {
      issue: async () => ({
        token: `jwt-${++minted}`,
        expiresAt: new Date(clock.now().getTime() + 60 * 60_000),
      }),
    },
    clock,
  );

  const first = await tokens.issue();
  clock.advanceMinutes(54);
  const reused = await tokens.issue();
  clock.advanceMinutes(1);
  const renewed = await tokens.issue();

  expect(first).toEqual({
    token: "jwt-1",
    expiresAt: new Date("2026-12-15T16:00:00Z"),
  });
  expect(reused).toEqual(first);
  expect(renewed).toEqual({
    token: "jwt-2",
    expiresAt: new Date("2026-12-15T16:55:00Z"),
  });
});
