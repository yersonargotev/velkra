import { expect } from "bun:test";
import { createHash, randomBytes } from "node:crypto";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { createFirstAdministrator, createUser } from "@velkra/core/access";

import { API_ORIGIN, type InProcessApi, inProcessApi } from "./support";

/** Where Claude Code waits for the login on the developer's computer. */
export const CALLBACK = "http://localhost:8976/callback";

/**
 * A Store with the Administrator's phone, A, and a Seller's phone, B, that A
 * enrolled; the Store's events hold both Users, as both phones have synced.
 */
export async function store() {
  const api = await inProcessApi();
  const a = await api.enrolledDevice("A");
  const issued = await api.post(
    "/enrollment-codes",
    { receiptPrefix: "B" },
    a.deviceSecret,
  );
  const { body: b } = await api.post("/devices", { code: issued.body.code });
  const created = await createFirstAdministrator(api.ports, a.deviceId, {
    name: "Marta",
    pin: "4821",
  });
  if (!created.ok) throw new Error(created.error.kind);
  const marta = created.user;
  const martaOnA = {
    userId: marta.id,
    role: marta.role,
    deviceId: a.deviceId,
  };
  const seller = await createUser(api.ports, martaOnA, {
    name: "Beto",
    role: "seller",
    pin: "1357",
  });
  if (!seller.ok) throw new Error(seller.error.kind);
  return { api, a, b, marta, martaOnA, beto: seller.user };
}

/**
 * An MCP client's login, as Claude Code starts it: it registers dynamically,
 * opens the authorization page, and reads the code the page shows.
 */
export async function startLogin(api: InProcessApi) {
  const registered = await api.fetch("/oauth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Claude Code",
      redirect_uris: [CALLBACK],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  });
  expect(registered.status).toBe(201);
  const { client_id: clientId }: { client_id: string } = JSON.parse(
    await registered.text(),
  );
  const verifier = randomBytes(32).toString("base64url");
  const authorize = new URL("/authorize", API_ORIGIN);
  authorize.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: CALLBACK,
    state: "claude-state",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    resource: API_ORIGIN,
  }).toString();
  const started = await api.fetch(authorize);
  expect(started.status).toBe(303);
  const page = new URL(started.headers.get("location") ?? "", API_ORIGIN);
  const html = await (await api.fetch(page)).text();
  const code = html.match(
    /aria-label="Código del agente">([A-Z2-9]{4}-[A-Z2-9]{4})</,
  )?.[1];
  if (!code) throw new Error(`The page shows no code:\n${html}`);
  return { clientId, verifier, page, code };
}

export type Login = Awaited<ReturnType<typeof startLogin>>;

/** The page completes the login, and the client exchanges its code for tokens. */
export async function finishLogin(api: InProcessApi, login: Login) {
  const completed = await api.fetch(login.page, { redirect: "manual" });
  expect(completed.status).toBe(302);
  const callback = new URL(completed.headers.get("location") ?? "");
  expect(callback.origin + callback.pathname).toBe(CALLBACK);
  expect(callback.searchParams.get("state")).toBe("claude-state");
  const exchanged = await api.fetch("/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: callback.searchParams.get("code") ?? "",
      redirect_uri: CALLBACK,
      client_id: login.clientId,
      code_verifier: login.verifier,
      resource: API_ORIGIN,
    }),
  });
  expect(exchanged.status).toBe(200);
  const tokens: {
    access_token: string;
    refresh_token: string;
    expires_in: number;
  } = JSON.parse(await exchanged.text());
  return tokens;
}

/** The official MCP client, connected over the in-process API with an access token. */
export async function mcpClient(api: InProcessApi, accessToken: string) {
  const client = new Client({ name: "claude-code", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("/mcp", API_ORIGIN), {
      fetch: (url, init) => api.fetch(url, init),
      requestInit: { headers: { authorization: `Bearer ${accessToken}` } },
    }),
  );
  return client;
}

/** The Administrator connects Claude Code: an approved code, exchanged for tokens. */
export async function connected() {
  const setup = await store();
  const login = await startLogin(setup.api);
  const approved = await setup.api.post(
    "/agent-connections",
    { code: login.code, userId: setup.marta.id },
    setup.a.deviceSecret,
  );
  const tokens = await finishLogin(setup.api, login);
  return {
    ...setup,
    clientId: login.clientId,
    agentConnectionId: String(approved.body.agentConnectionId),
    tokens,
  };
}

/** Claude Code connected to Marta's Store, over MCP and REST. */
export async function connectedAgent() {
  const setup = await connected();
  const { api, tokens } = setup;
  const client = await mcpClient(api, tokens.access_token);

  /** A command over MCP: its JSON, and whether it was a tool error. */
  async function call(name: string, input: Record<string, unknown>) {
    const result = await client.callTool({ name, arguments: input });
    return {
      isError: result.isError === true,
      // Tests read the answer's fields directly.
      // oxlint-disable-next-line typescript/no-explicit-any
      body: result.structuredContent as Record<string, any>,
    };
  }

  /** A command over REST. */
  async function rest(name: string, input: unknown) {
    const response = await api.fetch(`/api/${name}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${tokens.access_token}`,
      },
      body: JSON.stringify(input),
    });
    // oxlint-disable-next-line typescript/no-explicit-any
    const body: Record<string, any> = JSON.parse(await response.text());
    return { status: response.status, body };
  }

  /** Every event in the Store, as phones receive them. */
  const stored = () => api.ports.events.all();

  return { ...setup, client, call, rest, stored };
}
