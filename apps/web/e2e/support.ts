import { execFileSync } from "node:child_process";
import { join } from "node:path";

import { expect, type Page } from "@playwright/test";

let prefixes = 0;

const letter = (i: number) => String.fromCharCode(65 + (i % 26));

/** A receipt prefix no other Device in this run has: one to three letters. */
function freshPrefix() {
  const n = prefixes++ + process.pid * 7;
  return letter(n) + letter(Math.floor(n / 26)) + letter(Math.floor(n / 676));
}

/** What the developer runs on the server: a bootstrap code for the first Device. */
export function bootstrapCode(prefix = freshPrefix()) {
  return execFileSync("bun", ["run", "src/devices/bootstrap-code.ts", prefix], {
    cwd: join(import.meta.dirname, "../../server"),
    env: {
      ...process.env,
      ACCESS_DATABASE_URL: `file:${process.env.VELKRA_E2E_ACCESS_DB}`,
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
}
