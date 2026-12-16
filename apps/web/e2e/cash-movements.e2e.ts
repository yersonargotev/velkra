import { expect, test } from "@playwright/test";

import { createUser, enroll, expenseList, installed, typePin } from "./support";

/** Names unique to this test run, since every test shares one Store. */
const run = Math.random().toString(36).slice(2, 7);

/** A 1×1 PNG, as the camera or gallery hands a photo to the page. */
const RECEIPT = {
  name: "soporte.png",
  mimeType: "image/png",
  buffer: Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  ),
};

test("the Administrator records Cash Movements offline, with an evidence photo, and voids one", async ({
  page,
}) => {
  await enroll(page);
  await installed(page);
  await page.context().setOffline(true);
  await page.reload();

  await page.getByRole("link", { name: "Movimiento", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Movimiento de caja" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Otro ingreso" }).click();
  await page.getByLabel("Monto del movimiento").fill("15000");
  await page.getByRole("button", { name: /Registrar movimiento/ }).click();
  await expect(page.getByRole("alert")).toHaveText("Falta la descripción.");
  await page.getByLabel("Descripción").fill(`Cartón ${run}`);
  await page.getByRole("button", { name: /Registrar movimiento/ }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Otro ingreso registrado · $ 15.000",
  );
  const income = expenseList(page)
    .getByRole("listitem")
    .filter({ hasText: `Cartón ${run}` });
  await expect(income).toContainText("Otro ingreso");
  await expect(income).toContainText("+ $ 15.000");

  await page.getByRole("link", { name: "Movimiento", exact: true }).click();
  await page.getByRole("button", { name: "Retiro de la dueña" }).click();
  await page.getByLabel("Monto del movimiento").fill("200000");
  await page.getByLabel("Descripción").fill(`Mercado ${run}`);
  await page
    .getByLabel("Adjuntar foto del soporte (opcional)")
    .setInputFiles(RECEIPT);
  await expect(
    page.getByRole("button", {
      name: "Foto del soporte adjunta · tocar para quitar",
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Registrar movimiento/ }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Retiro de la dueña registrado · $ 200.000",
  );

  const withdrawal = expenseList(page)
    .getByRole("listitem")
    .filter({ hasText: `Mercado ${run}` });
  await withdrawal.getByRole("link").click();
  await expect(
    page.getByRole("img", { name: "Foto del soporte" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Anular movimiento" }).click();
  await page.getByRole("button", { name: "Sí, anular" }).click();
  await expect(page.getByRole("alert")).toHaveText("Falta el motivo.");
  await page.getByLabel("Motivo").fill("Monto equivocado");
  await page.getByRole("button", { name: "Sí, anular" }).click();
  await expect(page.getByRole("status")).toHaveText("Movimiento anulado");
  await expect(page.getByRole("note")).toContainText(
    "Anulado · Monto equivocado",
  );
  await expect(
    page.getByRole("button", { name: "Anular movimiento" }),
  ).toHaveCount(0);

  await page.reload();
  await page.getByRole("button", { name: "Volver" }).click();
  await expect(withdrawal).toContainText("Anulado");
  await expect(income).toContainText("Otro ingreso");
});

test("a Seller cannot record the Administrator's Cash Movements", async ({
  page,
}) => {
  await enroll(page);
  const seller = {
    name: `Sofi ${run}`,
    role: "Vendedor",
    pin: "2580",
  } as const;
  await createUser(page, seller);
  await page.getByRole("button", { name: "Cambiar usuario" }).click();
  await page.getByRole("button", { name: seller.name, exact: true }).click();
  await typePin(page, seller.pin);
  await expect(page.getByText(`${seller.name} · Vendedor`)).toBeVisible();

  await expect(
    page.getByRole("link", { name: "Movimiento", exact: true }),
  ).toHaveCount(0);
  await page.goto("/movimientos/nuevo");
  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
});
