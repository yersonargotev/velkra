import { execFileSync } from "node:child_process";
import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";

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

/** What the developer runs on the server: a bootstrap code for the first Device. */
export function bootstrapCode(prefix = uniquePrefix()) {
  return execFileSync("bun", ["run", "src/devices/bootstrap-code.ts", prefix], {
    cwd: join(import.meta.dirname, "../../server"),
    env: {
      ...process.env,
      ACCESS_DATABASE_URL: `file:${join(process.env.VELKRA_E2E_DIR ?? "", "access.db")}`,
    },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

/** Enrolls the page's Device online with a code, landing on Home. */
export async function enroll(page: Page, code = bootstrapCode()) {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Vincular este teléfono" }),
  ).toBeVisible();
  await page.getByLabel("Código de vinculación").fill(code);
  await page.getByRole("button", { name: "Vincular" }).click();
  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
  // A new Device first downloads the Store's database; it is usable after that.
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
