import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { createServer } from "node:net";
import { join } from "node:path";

import {
  type Browser,
  type BrowserContext,
  expect,
  type Page,
  test,
} from "@playwright/test";

import { apiUrl, appUrl } from "./ports";

let devices = 0;

const letter = (i: number) => String.fromCharCode(65 + (i % 26));

/**
 * A receipt prefix no other Device in this run has: three letters encoding
 * the worker and its count of Devices, as every test shares one access database.
 */
export function uniquePrefix() {
  const n = test.info().workerIndex * 100 + devices++;
  return letter(Math.floor(n / 676)) + letter(Math.floor(n / 26)) + letter(n);
}

/** The run's scratch folder, which holds the API's access database and the Store's synced one. */
export const runDir = process.env.VELKRA_E2E_DIR ?? "";

/**
 * What the developer runs on the server: a bootstrap code for the first
 * Device, in the run's API's access database unless another is given.
 */
export function bootstrapCode(
  prefix = uniquePrefix(),
  accessDatabase = join(runDir, "access.db"),
) {
  return execFileSync("bun", ["run", "src/devices/bootstrap-code.ts", prefix], {
    cwd: join(import.meta.dirname, "../../server"),
    env: {
      ...process.env,
      ACCESS_DATABASE_URL: `file:${accessDatabase}`,
    },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

/**
 * The Administrator every test unlocks as. Every test shares one Store, so the
 * first Device of the run creates her and later Devices receive her by sync;
 * Devices that raced to an empty Store each created one, all with this PIN.
 */
export const ADMINISTRATOR = { name: "Administradora", pin: "1234" };

/** A port nothing listens on, for a server a test starts on its own. */
export async function freePort() {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  if (!address || typeof address === "string") throw new Error("No port.");
  return address.port;
}

/** Starts a process, such as a Store database or an API of a test's own, and waits until `url` answers. */
export async function startServer(
  command: string[],
  url: string,
  options: { cwd: string; env?: Record<string, string> },
): Promise<ChildProcess> {
  const [executable = "", ...args] = command;
  const child = spawn(executable, args, {
    cwd: options.cwd,
    env: { ...process.env, ...options.env },
    stdio: "ignore",
  });
  await expect(async () => {
    await fetch(url);
  }).toPass({ timeout: 15_000 });
  return child;
}

/** The repository's root, where its scripts run. */
export const repoRoot = join(import.meta.dirname, "../../..");

/**
 * A Store of a test's own: its own Turso Sync server and an API that issues
 * its tokens, for a test whose records must not reach the run's shared Store.
 * Stop it after the test: its phones keep syncing through it until then.
 */
export async function storeOfItsOwn() {
  const id = Math.random().toString(36).slice(2, 7);
  const syncPort = await freePort();
  const syncUrl = `http://127.0.0.1:${syncPort}`;
  const servers = [
    await startServer(
      [
        "bun",
        "packages/db/scripts/tursodb.ts",
        join(runDir, `store-${id}.db`),
        "--sync-server",
        `127.0.0.1:${syncPort}`,
      ],
      syncUrl,
      { cwd: repoRoot },
    ),
  ];
  const accessDatabase = join(runDir, `store-access-${id}.db`);
  const port = await freePort();
  const storeApiUrl = `http://localhost:${port}`;
  servers.push(
    await startServer(["bun", "run", "src/index.ts"], storeApiUrl, {
      cwd: join(repoRoot, "apps/server"),
      env: {
        PORT: String(port),
        CORS_ORIGIN: appUrl,
        ACCESS_DATABASE_URL: `file:${accessDatabase}`,
        SYNC_URL: syncUrl,
      },
    }),
  );
  const phones: BrowserContext[] = [];
  return {
    syncUrl,
    /** A bootstrap code for this Store's first Device. */
    bootstrapCode: () => bootstrapCode(uniquePrefix(), accessDatabase),
    /** A new phone whose API calls, which the build makes to the run's API, go to this Store's. */
    async phone(browser: Browser) {
      const page = await newPhone(browser);
      phones.push(page.context());
      await page.context().route(`${apiUrl}/**`, async (route) => {
        const response = await route.fetch({
          url: route.request().url().replace(apiUrl, storeApiUrl),
        });
        await route.fulfill({ response });
      });
      return page;
    },
    /** Closes its phones, then stops its servers. */
    async stop() {
      await Promise.all(phones.map((phone) => phone.close()));
      for (const server of servers) server.kill();
    },
  };
}

export type OwnStore = Awaited<ReturnType<typeof storeOfItsOwn>>;

/** Another phone: a new browser context, so a Device of its own. */
export async function newPhone(browser: Browser) {
  const context = await browser.newContext({
    ...test.info().project.use,
    baseURL: appUrl,
  });
  return context.newPage();
}

/** Taps a PIN on the unlock keypad. */
export async function typePin(page: Page, pin: string) {
  for (const digit of pin)
    // oxlint-disable-next-line eslint/no-await-in-loop -- each tap follows the last
    await page.getByRole("button", { name: digit, exact: true }).click();
}

/** Picks a User on the locked Device and unlocks with their PIN, landing on the app. */
export async function unlockAs(
  page: Page,
  user: { name: string; pin: string } = ADMINISTRATOR,
) {
  await expect(
    page.getByRole("heading", { name: "¿Quién usa el teléfono?" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: user.name, exact: true })
    .first()
    .click();
  await typePin(page, user.pin);
}

/** Enrolls the page's Device online with a code and unlocks it as the Administrator, landing on Home. */
export async function enroll(page: Page, code = bootstrapCode()) {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Vincular este teléfono" }),
  ).toBeVisible();
  await page.getByLabel("Código de vinculación").fill(code);
  await page.getByRole("button", { name: "Vincular" }).click();

  const createAdministrator = page.getByRole("heading", {
    name: "Crea el Administrador",
  });
  const chooseUser = page.getByRole("heading", {
    name: "¿Quién usa el teléfono?",
  });
  const home = page.getByRole("heading", { name: "Inicio" });
  // A new Device first downloads the Store's database, Users included.
  await expect(createAdministrator.or(chooseUser)).toBeVisible({
    timeout: 20_000,
  });
  // Another phone of the run may create the Administrator while this one
  // shows the empty Store's form: her record then arrives by sync and the
  // form gives way to the User picker mid-typing. Retry on whichever holds.
  await expect(async () => {
    if (await home.isVisible()) return;
    if (await createAdministrator.isVisible()) {
      const quick = { timeout: 2_000 };
      await page.getByLabel("Nombre").fill(ADMINISTRATOR.name, quick);
      await page.getByLabel("PIN de 4 dígitos").fill(ADMINISTRATOR.pin, quick);
      await page.getByLabel("Repite el PIN").fill(ADMINISTRATOR.pin, quick);
      await page.getByRole("button", { name: "Crear y entrar" }).click(quick);
    } else await unlockAs(page);
    await expect(home).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
  await expect(syncRegion(page)).toContainText("Sincronizado", {
    timeout: 20_000,
  });
}

/** Home's region with the Device's prefix, last sync, and pending records. */
export function syncRegion(page: Page) {
  return page.getByRole("region", { name: "Sincronización" });
}

/** Home's Expense list. */
export function expenseList(page: Page) {
  return page.getByRole("region", { name: "Desde el último cierre" });
}

/** Records a cash Expense through the Expense screen, as a User does. */
export async function recordExpense(
  page: Page,
  expense: { amount: string; category: string; description: string },
) {
  await page.getByRole("link", { name: "Gasto" }).click();
  await page.getByLabel("Monto del gasto").fill(expense.amount);
  await page.getByRole("button", { name: expense.category }).click();
  await page.getByLabel("Descripción").fill(expense.description);
  await page.getByRole("button", { name: /Registrar gasto/ }).click();
  await expect(page.getByRole("status")).toContainText("Gasto registrado");
}

/** Issues an enrollment code on an enrolled Device's page, as the Administrator does. */
export async function issueEnrollmentCode(page: Page, receiptPrefix: string) {
  await page.getByRole("link", { name: "Vincular teléfono" }).click();
  await page.getByLabel("Prefijo de recibos").fill(receiptPrefix);
  await page.getByRole("button", { name: "Crear código" }).click();
  const code = await page
    .getByRole("region", { name: "Código de vinculación" })
    .locator("p")
    .first()
    .textContent();
  await page.getByRole("button", { name: "Listo" }).click();
  if (!code) throw new Error("No enrollment code was shown.");
  return code;
}

/** Waits until the installed app's service worker controls the page, so it opens offline. */
export async function installed(page: Page) {
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

/** Creates a User on the Users screen, as the Administrator does, and returns Home. */
export async function createUser(
  page: Page,
  user: { name: string; role: "Vendedor" | "Administrador"; pin: string },
) {
  await page.getByRole("link", { name: "Usuarios" }).click();
  await page.getByLabel("Nombre").fill(user.name);
  await page.getByRole("button", { name: user.role }).click();
  await page.getByLabel("PIN de 4 dígitos").fill(user.pin);
  await page.getByRole("button", { name: "Crear usuario" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Usuario creado · ${user.name}`,
  );
  await page.getByRole("button", { name: "Volver" }).click();
}
