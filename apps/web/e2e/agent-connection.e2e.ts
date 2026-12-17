/**
 * The Administrator connects an AI agent: its authorization page shows a
 * code, she types it under Teléfonos → Conectar agente and confirms with her
 * PIN, and the agent's login completes.
 */
import { createHash, randomBytes } from "node:crypto";

import { expect, test } from "@playwright/test";

import { apiUrl } from "./ports";
import {
  ADMINISTRATOR,
  createUser,
  enroll,
  typePin,
  unlockAs,
} from "./support";

/** Where an agent such as Claude Code waits for its login on the computer. */
const CALLBACK = "http://localhost:8976/callback";

/** An agent's login, as an MCP client starts it: it registers, then opens the authorization page. */
async function startLogin() {
  const registered = await fetch(`${apiUrl}/oauth/register`, {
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

  // The agent's page continues: back to the agent with an authorization code.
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

  // With its token, the agent reads the Review List as the Administrator.
  const called = await fetch(`${apiUrl}/mcp`, {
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
