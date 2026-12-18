import { describe, expect, test } from "bun:test";

import { createProduct } from "@velkra/core/catalog";
import { reviewList } from "@velkra/core/oversight";

import {
  CALLBACK,
  connected,
  finishLogin,
  mcpClient,
  startLogin,
  store,
} from "./agent-login";
import type { InProcessApi } from "./support";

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
    ).toContainEqual({
      name: "oversight_review_list",
      annotations: { readOnlyHint: true },
    });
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

/** The agent's MCP call to read the Review List, with its access token as it holds it. */
async function readReviewList(api: InProcessApi, accessToken: string) {
  const response = await api.fetch("/mcp", {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "oversight_review_list", arguments: {} },
    }),
  });
  return {
    status: response.status,
    challenge: response.headers.get("www-authenticate"),
    body: (await response.json()) as Record<string, unknown>,
  };
}

/** The agent renews its access token with its refresh token, as MCP clients do on their own. */
async function refresh(
  api: InProcessApi,
  clientId: string,
  refreshToken: string,
) {
  const response = await api.fetch("/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: clientId,
    }),
  });
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  };
}

describe("Teléfonos lists Agent Connections apart from phones, and revokes them", () => {
  test("each with its name, approval, end, and no revocation yet", async () => {
    const { api, a, b, agentConnectionId } = await connected();

    const listed = await api.get("/devices", a.deviceSecret);

    expect(listed.status).toBe(200);
    expect(
      listed.body.devices.map(
        (device: { deviceId: string }) => device.deviceId,
      ),
    ).toEqual([a.deviceId, b.deviceId]);
    expect(listed.body.agentConnections).toEqual([
      {
        agentConnectionId,
        clientName: "Claude Code",
        approvedAt: "2026-12-15T15:00:00.000Z",
        endsAt: "2026-12-16T03:00:00.000Z",
        revokedAt: null,
      },
    ]);
  });

  test("revoked through the Devices' revoke route, its next call is refused", async () => {
    const { api, a, clientId, agentConnectionId, tokens } = await connected();
    const before = await readReviewList(api, tokens.access_token);
    api.clock.advanceMinutes(10);

    const revoked = await api.post(
      `/devices/${agentConnectionId}/revoke`,
      {},
      a.deviceSecret,
    );
    const after = await readReviewList(api, tokens.access_token);
    const renewed = await refresh(api, clientId, tokens.refresh_token);
    const listed = await api.get("/devices", a.deviceSecret);

    expect(before.status).toBe(200);
    expect(revoked).toEqual({
      status: 200,
      body: {
        deviceId: agentConnectionId,
        revokedAt: "2026-12-15T15:10:00.000Z",
      },
    });
    expect(after.status).toBe(401);
    expect(after.body).toEqual({
      error: "AgentConnectionRevoked",
      message: expect.stringMatching(/^connection revoked: /),
    });
    expect(after.challenge).toContain('error="invalid_token"');
    expect(renewed.status).toBe(400);
    expect(renewed.body).toEqual({
      error: "invalid_grant",
      error_description: expect.stringMatching(/^connection revoked: /),
    });
    expect(listed.body.agentConnections[0].revokedAt).toBe(
      "2026-12-15T15:10:00.000Z",
    );
  });

  test("revoking it again keeps the first time, and an unknown id is not found", async () => {
    const { api, a, agentConnectionId } = await connected();
    await api.post(`/devices/${agentConnectionId}/revoke`, {}, a.deviceSecret);
    api.clock.advanceMinutes(10);

    const again = await api.post(
      `/devices/${agentConnectionId}/revoke`,
      {},
      a.deviceSecret,
    );
    const unknown = await api.post(
      "/devices/no-such-device/revoke",
      {},
      a.deviceSecret,
    );

    expect(again.body.revokedAt).toBe("2026-12-15T15:00:00.000Z");
    expect(unknown).toEqual({ status: 404, body: { error: "DeviceNotFound" } });
  });

  test("only an enrolled Device revokes it", async () => {
    const { api, agentConnectionId, tokens } = await connected();

    const anonymous = await api.post(
      `/devices/${agentConnectionId}/revoke`,
      {},
    );

    expect(anonymous).toEqual({
      status: 401,
      body: { error: "DeviceNotEnrolled" },
    });
    expect((await readReviewList(api, tokens.access_token)).status).toBe(200);
  });
});

describe("an Agent Connection's tokens last 1 hour, and refresh stops 12 hours after approval", () => {
  test("a refresh after 1 hour works, and its token reads the Review List", async () => {
    const { api, clientId, tokens } = await connected();
    api.clock.advanceMinutes(61);

    const renewed = await refresh(api, clientId, tokens.refresh_token);
    const read = await readReviewList(api, String(renewed.body.access_token));

    expect(tokens.expires_in).toBe(60 * 60);
    expect(renewed.status).toBe(200);
    expect(renewed.body.expires_in).toBe(60 * 60);
    expect(read.status).toBe(200);
  });

  test("near its end, a refreshed token lasts only until the connection ends", async () => {
    const { api, clientId, tokens } = await connected();
    api.clock.advanceMinutes(11.5 * 60);

    const renewed = await refresh(api, clientId, tokens.refresh_token);

    expect(renewed.status).toBe(200);
    expect(renewed.body.expires_in).toBe(30 * 60);
  });

  test("nothing works past 12 hours: no call, no refresh", async () => {
    const { api, clientId, tokens } = await connected();
    api.clock.advanceMinutes(12 * 60);

    const read = await readReviewList(api, tokens.access_token);
    const renewed = await refresh(api, clientId, tokens.refresh_token);

    expect(read.status).toBe(401);
    expect(read.body).toEqual({
      error: "AgentConnectionEnded",
      message: expect.stringMatching(/^connection ended: /),
    });
    expect(renewed.status).toBe(400);
    expect(renewed.body).toEqual({
      error: "invalid_grant",
      error_description: expect.stringMatching(/^connection ended: /),
    });
  });

  test("a login completed in the connection's last minute gets no refresh token, and its token stops at the end", async () => {
    const { api, a, marta } = await store();
    const login = await startLogin(api);
    await api.post(
      "/agent-connections",
      { code: login.code, userId: marta.id },
      a.deviceSecret,
    );
    api.clock.advanceMinutes(12 * 60 - 0.5);

    const tokens = await finishLogin(api, login);
    const before = await readReviewList(api, tokens.access_token);
    api.clock.advanceMinutes(0.5);
    const after = await readReviewList(api, tokens.access_token);

    expect(tokens.expires_in).toBe(60);
    expect(tokens.refresh_token).toBeUndefined();
    expect(before.status).toBe(200);
    expect(after.body.error).toBe("AgentConnectionEnded");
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
