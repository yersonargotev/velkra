/**
 * The Administrator connects an AI agent: its authorization page shows a
 * code, she types it under Teléfonos → Conectar agente and confirms with her
 * PIN, and the agent's login completes. Teléfonos then lists the Agent
 * Connection, Activity History names it as the Device of its records, and
 * revoking it refuses the agent's next call.
 */
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";

import { apiUrl, syncUrl } from "./ports";
import {
  ADMINISTRATOR,
  createUser,
  enroll,
  repoRoot,
  typePin,
  unlockAs,
} from "./support";

/** Where an agent such as Claude Code waits for its login on the computer. */
const CALLBACK = "http://localhost:8976/callback";

/** An agent's login, as an MCP client starts it: it registers, then opens the authorization page. */
async function startLogin(clientName = "Claude Code") {
  const registered = await fetch(`${apiUrl}/oauth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: clientName,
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
  const authorize = new URL("/authorize", apiUrl);
  authorize.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: CALLBACK,
    state: "agent-state",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    resource: `${apiUrl}/mcp`,
  }).toString();
  // The browser follows the authorization page to its own address.
  const page = await fetch(authorize);
  const code = (await page.text()).match(
    /aria-label="Código del agente">([A-Z2-9]{4}-[A-Z2-9]{4})</,
  )?.[1];
  if (!code) throw new Error("The authorization page shows no code.");
  return { clientId, verifier, page: page.url, code };
}

type Login = Awaited<ReturnType<typeof startLogin>>;

/**
 * The agent's page completes its login, back to the agent with an
 * authorization code, which the agent exchanges for its access token.
 */
async function finishLogin(login: Login) {
  const completed = await fetch(login.page, { redirect: "manual" });
  expect(completed.status).toBe(302);
  const callback = new URL(completed.headers.get("location") ?? "");
  expect(callback.origin + callback.pathname).toBe(CALLBACK);
  const exchanged = await fetch(`${apiUrl}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: callback.searchParams.get("code") ?? "",
      redirect_uri: CALLBACK,
      client_id: login.clientId,
      code_verifier: login.verifier,
      resource: `${apiUrl}/mcp`,
    }),
  });
  expect(exchanged.status).toBe(200);
  const { access_token: accessToken } = (await exchanged.json()) as {
    access_token: string;
  };
  return accessToken;
}

/** The agent calls the MCP tool that reads the Review List. */
function callReviewList(accessToken: string) {
  return fetch(`${apiUrl}/mcp`, {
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
}

/** She approves a code under Teléfonos → Conectar agente with her PIN, back on Teléfonos. */
async function approveOnPhone(page: Page, code: string) {
  await page.getByRole("link", { name: "Teléfonos" }).click();
  await page.getByRole("button", { name: "Conectar agente" }).click();
  await page.getByLabel("Código del agente").fill(code);
  await page.getByRole("button", { name: "Continuar" }).click();
  await typePin(page, ADMINISTRATOR.pin);
  await expect(page.getByRole("status")).toContainText("quedó conectado");
  await page.getByRole("button", { name: "Listo" }).click();
}

/**
 * Records a Product in the Store as the agent will once it writes (ADR 0005):
 * core's command on the Store's database, as the Administrator, with the
 * Agent Connection as its Device. Phones receive it on their next sync.
 */
function recordAsAgent(agentConnectionId: string, productName: string) {
  execFileSync(
    "bun",
    [
      "--eval",
      `
      import { randomUUID } from "node:crypto";
      import { listUsers } from "@velkra/core/access";
      import { createProduct } from "@velkra/core/catalog";
      import { openStoreEvents } from "./src/store.ts";
      const events = openStoreEvents({ url: process.env.STORE_URL });
      const ports = { events, clock: { now: () => new Date() }, ids: { next: randomUUID } };
      const users = await listUsers({ events });
      const administrator = users.find((user) => user.role === "administrator");
      const created = await createProduct(
        ports,
        { userId: administrator.id, role: "administrator", deviceId: process.env.AGENT_CONNECTION_ID },
        { name: process.env.PRODUCT_NAME, brand: "Agente", reference: "AG", color: "Gris",
          categoryId: null, attributes: [], photo: null, serialized: null, referencePrice: 100000 },
      );
      if (!created.ok) throw new Error(created.error.kind);
      `,
    ],
    {
      cwd: join(repoRoot, "packages/db"),
      env: {
        ...process.env,
        STORE_URL: syncUrl,
        AGENT_CONNECTION_ID: agentConnectionId,
        PRODUCT_NAME: productName,
      },
      stdio: ["ignore", "ignore", "inherit"],
    },
  );
}

/** The Agent Connection the Store lists by this name, as her phone asks for it. */
async function connectionNamed(page: Page, clientName: string) {
  const deviceSecret = await page.evaluate(
    () =>
      (
        JSON.parse(localStorage.getItem("velkra.enrollment") ?? "{}") as {
          deviceSecret?: string;
        }
      ).deviceSecret,
  );
  const listed = await fetch(`${apiUrl}/devices`, {
    headers: { authorization: `Bearer ${deviceSecret}` },
  });
  const { agentConnections } = (await listed.json()) as {
    agentConnections: { agentConnectionId: string; clientName: string }[];
  };
  const found = agentConnections.find(
    (connection) => connection.clientName === clientName,
  );
  if (!found) throw new Error(`No Agent Connection named ${clientName}.`);
  return found.agentConnectionId;
}

test("the Administrator approves an agent's code on her phone, and the agent's login completes", async ({
  page,
}) => {
  await enroll(page);
  const login = await startLogin();

  await page.getByRole("link", { name: "Teléfonos" }).click();
  await page.getByRole("button", { name: "Conectar agente" }).click();
  await expect(
    page.getByRole("heading", { name: "Conectar agente" }),
  ).toBeVisible();

  // A code no agent showed is refused before her PIN is asked.
  await page
    .getByLabel("Código del agente")
    .fill(login.code === "ABCD-EFGH" ? "HGFE-DCBA" : "ABCD-EFGH");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Ese código no existe, ya se usó o venció. Inicia sesión de nuevo en el agente para obtener otro.",
  );

  // Her phone names the agent before she confirms.
  await page
    .getByLabel("Código del agente")
    .fill(login.code.replace("-", "").toLowerCase());
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(
    page.getByRole("region", { name: "Agente por conectar" }),
  ).toHaveText(/Claude Code\s*Vuelve a localhost/);
  await typePin(page, ADMINISTRATOR.pin);
  await expect(page.getByRole("status")).toContainText(
    "Claude Code quedó conectado. Actúa como tú hasta el",
  );

  // The agent's page continues and its token reads the Review List as the
  // Administrator.
  const accessToken = await finishLogin(login);
  const called = await callReviewList(accessToken);
  expect(called.status).toBe(200);
  const { result } = (await called.json()) as {
    result: {
      isError?: boolean;
      content: unknown;
      structuredContent: { items: unknown[] };
    };
  };
  expect(result.isError, JSON.stringify(result.content)).toBeFalsy();
  expect(Array.isArray(result.structuredContent.items)).toBe(true);

  // A used code is refused on the page too: the agent must start again.
  const again = await fetch(login.page);
  expect(again.status).toBe(410);
  expect(await again.text()).toContain(
    "Vuelve a iniciar sesión desde el agente para obtener un código nuevo.",
  );
});

test("a Seller never reaches Conectar agente", async ({ page }) => {
  await enroll(page);
  const seller = {
    name: `Agentless ${Math.random().toString(36).slice(2, 7)}`,
    role: "Vendedor" as const,
    pin: "2468",
  };
  await createUser(page, seller);
  await page.getByRole("button", { name: "Cambiar usuario" }).click();
  await unlockAs(page, seller);
  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Teléfonos" })).toHaveCount(0);

  await page.goto("/conectar-agente");

  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Conectar agente" }),
  ).toHaveCount(0);
});

test("Teléfonos lists an Agent Connection, Activity History names it, and revoking it refuses its next call", async ({
  page,
}) => {
  // Its own name: other tests' agents connect to the same Store.
  const clientName = `Codex ${Math.random().toString(36).slice(2, 7)}`;
  await enroll(page);
  const login = await startLogin(clientName);
  await approveOnPhone(page, login.code);
  const accessToken = await finishLogin(login);

  // Teléfonos lists it apart from phones: name, approval, end, and Revocar.
  const agents = page.getByRole("list", { name: "Agentes conectados" });
  const row = agents.getByRole("listitem").filter({ hasText: clientName });
  await expect(row).toContainText("Aprobado ·");
  await expect(row).toContainText("Termina ·");
  await expect(
    row.getByRole("button", { name: `Revocar ${clientName}` }),
  ).toBeVisible();

  // What it records reaches the phone, named after it in Activity History.
  const product = `Mesa del agente ${clientName}`;
  recordAsAgent(await connectionNamed(page, clientName), product);
  await page.getByRole("button", { name: "Volver" }).click();
  await page.getByRole("link", { name: "Actividad" }).click();
  await expect(async () => {
    await page.reload();
    await expect(page.getByText(` · Agente ${clientName}`).first()).toBeVisible(
      { timeout: 5_000 },
    );
  }).toPass({ timeout: 60_000 });

  // She revokes it: it leaves the list, and its next call is refused.
  await page.getByRole("button", { name: "Volver" }).click();
  await page.getByRole("link", { name: "Teléfonos" }).click();
  await row.getByRole("button", { name: `Revocar ${clientName}` }).click();
  await expect(
    page.getByRole("group", { name: `Revocar ${clientName}` }),
  ).toContainText("deja de actuar como tú en su próxima llamada");
  await page.getByRole("button", { name: "Sí, revocar" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `${clientName} revocado: ya no actúa como tú.`,
  );
  await expect(agents.getByText(clientName)).toHaveCount(0);

  const refused = await callReviewList(accessToken);
  expect(refused.status).toBe(401);
  expect(await refused.json()).toMatchObject({
    error: "AgentConnectionRevoked",
  });
});
