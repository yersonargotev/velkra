import { expect, test } from "@playwright/test";

import { bootstrapCode, enroll, uniquePrefix } from "./support";

test("a new phone opens on enrollment and refuses a code that does not exist", async ({
  page,
}) => {
  await page.goto("/gasto");

  await expect(
    page.getByRole("heading", { name: "Vincular este teléfono" }),
  ).toBeVisible();
  await page.getByLabel("Código de vinculación").fill("ABCD-EFGH");
  await page.getByRole("button", { name: "Vincular" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    /ya se usó, venció o no existe/,
  );
});

test("the first phone enrolls with the bootstrap code and shows its receipt prefix", async ({
  page,
}) => {
  const prefix = uniquePrefix();
  await enroll(page, bootstrapCode(prefix));

  await expect(page.getByRole("status")).toHaveText(
    `Teléfono vinculado · recibos con prefijo ${prefix}`,
  );
  const sync = page.getByRole("region", { name: "Sincronización" });
  await expect(sync).toContainText(`Teléfono ${prefix}`);
  await expect(sync).toContainText("Sincronizado");
  await expect(sync).toContainText("Última sincronización:");

  await page.reload();
  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
});

test("an Administrator's phone issues a code that enrolls another phone with the prefix she assigns", async ({
  page,
  browser,
}) => {
  await enroll(page);
  const prefix = uniquePrefix();
  await page.getByRole("link", { name: "Vincular teléfono" }).click();
  await page.getByLabel("Prefijo de recibos").fill(prefix.toLowerCase());
  await page.getByRole("button", { name: "Crear código" }).click();
  const code = await page
    .getByRole("region", { name: "Código de vinculación" })
    .locator("p")
    .first()
    .textContent();
  expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

  const otherPhone = await browser.newPage();
  await enroll(otherPhone, code!);
  await expect(
    otherPhone.getByRole("region", { name: "Sincronización" }),
  ).toContainText(`Teléfono ${prefix}`);
  await otherPhone.close();

  await page.getByRole("button", { name: "Listo" }).click();
  await page.getByRole("link", { name: "Vincular teléfono" }).click();
  await page.getByLabel("Prefijo de recibos").fill(prefix);
  await page.getByRole("button", { name: "Crear código" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Ese prefijo ya es de otro teléfono. Elige otro.",
  );
});
