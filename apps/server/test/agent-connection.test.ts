import { describe, expect, test } from "bun:test";
import { createHash, randomBytes } from "node:crypto";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { createFirstAdministrator, createUser } from "@velkra/core/access";
import { createProduct } from "@velkra/core/catalog";
import { reviewList } from "@velkra/core/oversight";

import { API_ORIGIN, type InProcessApi, inProcessApi } from "./support";

/** Where Claude Code waits for the login on the developer's computer. */
const CALLBACK = "http://localhost:8976/callback";

/**
 * A Store with the Administrator's phone, A, and a Seller's phone, B, that A
 * enrolled; the Store's events hold both Users, as both phones have synced.
 */
async function store() {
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
async function startLogin(api: InProcessApi) {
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
  const { client_id: clientId } = (await registered.json()) as {
    client_id: string;
  };
  const verifier = randomBytes(32).toString("base64url");
  const authorize = new URL("/authorize", API_ORIGIN);
  authorize.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: CALLBACK,
    state: "claude-state",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    resource: `${API_ORIGIN}/mcp`,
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

type Login = Awaited<ReturnType<typeof startLogin>>;

/** The page completes the login, and the client exchanges its code for tokens. */
async function finishLogin(api: InProcessApi, login: Login) {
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
      resource: `${API_ORIGIN}/mcp`,
    }),
  });
  expect(exchanged.status).toBe(200);
  return (await exchanged.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
  };
}

/** The official MCP client, connected over the in-process API with an access token. */
async function mcpClient(api: InProcessApi, accessToken: string) {
  const client = new Client({ name: "claude-code", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("/mcp", API_ORIGIN), {
      fetch: (url, init) => api.fetch(url, init),
      requestInit: { headers: { authorization: `Bearer ${accessToken}` } },
    }),
  );
  return client;
}

describe("an agent connects by the Administrator approving its code on her phone", () => {
  test("register, authorize, approve as her Device, exchange the code, and read the Review List", async () => {
    const { api, a, marta, martaOnA } = await store();
    await createProduct(api.ports, martaOnA, {
      name: "Sofá 3 puestos",
      brand: "Muebles Andes",
      reference: "S3",
      color: "Gris",
      categoryId: null,
      attributes: [],
      photo: null,
      serialized: null,
      referencePrice: null,
    });
    const login = await startLogin(api);

    const approved = await api.post(
      "/agent-connections",
      { code: login.code, userId: marta.id },
      a.deviceSecret,
    );
    const tokens = await finishLogin(api, login);
    const client = await mcpClient(api, tokens.access_token);
    const { tools } = await client.listTools();
    const result = await client.callTool({ name: "oversight_review_list" });

    expect(approved).toEqual({
      status: 201,
      body: {
        agentConnectionId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        clientName: "Claude Code",
        approvedAt: "2026-12-15T15:00:00.000Z",
        endsAt: "2026-12-16T03:00:00.000Z",
      },
    });
    expect(tokens.expires_in).toBeLessThanOrEqual(60 * 60);
    expect(
      tools.map(({ name, annotations }) => ({ name, annotations })),
    ).toEqual([
      { name: "oversight_review_list", annotations: { readOnlyHint: true } },
    ]);
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(
      JSON.parse(
        JSON.stringify({
          items: await reviewList({ events: api.ports.events }),
        }),
      ),
    );
    expect(result.structuredContent).toMatchObject({
      items: [{ flag: { reason: "ProductWithoutReferencePrice" } }],
    });
  });

  test("the page shows the code until she approves it, then works once", async () => {
    const { api, a, marta } = await store();
    const login = await startLogin(api);

    const waiting = await api.fetch(login.page);
    await api.post(
      "/agent-connections",
      { code: login.code, userId: marta.id },
      a.deviceSecret,
    );
    await finishLogin(api, login);
    const again = await api.fetch(login.page);

    expect(waiting.status).toBe(200);
    expect(await waiting.text()).toContain(login.code);
    expect(again.status).toBe(410);
    expect(await again.text()).toContain(
      "Vuelve a iniciar sesión desde el agente",
    );
  });

  test("her Device shows which agent a code connects, and where it returns, before she confirms", async () => {
    const { api, a } = await store();
    const login = await startLogin(api);

    const waiting = await api.get(
      `/agent-approvals/${login.code}`,
      a.deviceSecret,
    );
    const wrong = await api.get(
      `/agent-approvals/${login.code === "ABCD-EFGH" ? "HGFE-DCBA" : "ABCD-EFGH"}`,
      a.deviceSecret,
    );
    api.clock.advanceMinutes(5);
    const expired = await api.get(
      `/agent-approvals/${login.code}`,
      a.deviceSecret,
    );

    expect(waiting).toEqual({
      status: 200,
      body: { clientName: "Claude Code", returnsTo: "localhost" },
    });
    expect(wrong).toEqual({
      status: 400,
      body: { error: "CodeNotApprovable" },
    });
    expect(expired).toEqual({
      status: 400,
      body: { error: "CodeNotApprovable" },
    });
  });

  test("the code is accepted as people type it: lower case, without the dash", async () => {
    const { api, a, marta } = await store();
    const login = await startLogin(api);

    const approved = await api.post(
      "/agent-connections",
      {
        code: ` ${login.code.replace("-", "").toLowerCase()} `,
        userId: marta.id,
      },
      a.deviceSecret,
    );

    expect(approved.status).toBe(201);
  });

  test("without a valid access token, the MCP server answers with an OAuth challenge", async () => {
    const { api } = await store();

    const anonymous = await api.fetch("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });

    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.get("www-authenticate")).toContain(
      "resource_metadata=",
    );
  });
});

describe("a code that cannot be approved is refused, and the page says to start again", () => {
  const refused = { status: 400, body: { error: "CodeNotApprovable" } };

  test("a wrong code", async () => {
    const { api, a, marta } = await store();
    const login = await startLogin(api);

    const wrong = await api.post(
      "/agent-connections",
      {
        code: login.code === "ABCD-EFGH" ? "HGFE-DCBA" : "ABCD-EFGH",
        userId: marta.id,
      },
      a.deviceSecret,
    );

    expect(wrong).toEqual(refused);
    expect((await api.fetch(login.page)).status).toBe(200);
  });

  test("a code already used", async () => {
    const { api, a, marta } = await store();
    const login = await startLogin(api);
    await api.post(
      "/agent-connections",
      { code: login.code, userId: marta.id },
      a.deviceSecret,
    );

    const reused = await api.post(
      "/agent-connections",
      { code: login.code, userId: marta.id },
      a.deviceSecret,
    );

    expect(reused).toEqual(refused);
  });

  test("a code expires after 5 minutes", async () => {
    const { api, a, marta } = await store();
    const login = await startLogin(api);

    api.clock.advanceMinutes(5);
    const expired = await api.post(
      "/agent-connections",
      { code: login.code, userId: marta.id },
      a.deviceSecret,
    );
    const page = await api.fetch(login.page);

    expect(expired).toEqual(refused);
    expect(page.status).toBe(410);
    expect(await page.text()).toContain(
      "Vuelve a iniciar sesión desde el agente para obtener un código nuevo.",
    );
  });

  test("a code still works just before it expires", async () => {
    const { api, a, marta } = await store();
    const login = await startLogin(api);

    api.clock.advanceMinutes(4.9);
    const approved = await api.post(
      "/agent-connections",
      { code: login.code, userId: marta.id },
      a.deviceSecret,
    );

    expect(approved.status).toBe(201);
  });
});

describe("only the Administrator, from an enrolled Device not revoked, approves", () => {
  test("a Seller's session cannot approve, and the code stays usable", async () => {
    const { api, a, b, beto, marta } = await store();
    const login = await startLogin(api);

    const asSeller = await api.post(
      "/agent-connections",
      { code: login.code, userId: beto.id },
      b.deviceSecret,
    );
    const asAdministrator = await api.post(
      "/agent-connections",
      { code: login.code, userId: marta.id },
      a.deviceSecret,
    );

    expect(asSeller).toEqual({
      status: 403,
      body: { error: "AdministratorOnly" },
    });
    expect(asAdministrator.status).toBe(201);
  });

  test("a User the Store does not know cannot approve", async () => {
    const { api, a } = await store();
    const login = await startLogin(api);

    const unknown = await api.post(
      "/agent-connections",
      { code: login.code, userId: "no-such-user" },
      a.deviceSecret,
    );

    expect(unknown).toEqual({
      status: 403,
      body: { error: "AdministratorOnly" },
    });
  });

  test("a revoked Device cannot approve, even in the Administrator's name", async () => {
    const { api, a, b, marta } = await store();
    await api.post(`/devices/${b.deviceId}/revoke`, {}, a.deviceSecret);
    const login = await startLogin(api);

    const revoked = await api.post(
      "/agent-connections",
      { code: login.code, userId: marta.id },
      b.deviceSecret,
    );

    expect(revoked).toEqual({ status: 403, body: { error: "DeviceRevoked" } });
  });

  test("nothing but an enrolled Device approves", async () => {
    const { api, marta } = await store();
    const login = await startLogin(api);

    const anonymous = await api.post("/agent-connections", {
      code: login.code,
      userId: marta.id,
    });

    expect(anonymous).toEqual({
      status: 401,
      body: { error: "DeviceNotEnrolled" },
    });
  });
});

test("an authorization request from an unregistered client is refused on the page", async () => {
  const { api } = await store();

  const page = await api.fetch(
    `/authorize?response_type=code&client_id=nobody&redirect_uri=${encodeURIComponent(CALLBACK)}&state=s`,
  );

  expect(page.status).toBe(400);
  expect(await page.text()).toContain("No se pudo conectar el agente");
});
