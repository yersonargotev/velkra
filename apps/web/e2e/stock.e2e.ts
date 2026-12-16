import { expect, type Page, test } from "@playwright/test";

import { ADMINISTRATOR, createUser, enroll, unlockAs } from "./support";

/** Names unique to this test run, since every test shares one Store. */
const run = Math.random().toString(36).slice(2, 7);

async function createProduct(page: Page, name: string) {
  await page.getByRole("link", { name: "Productos" }).click();
  await page.getByRole("button", { name: "Nuevo producto" }).click();
  await page.getByLabel("Nombre").fill(name);
  await page.getByRole("button", { name: "Guardar producto" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Producto creado · ${name}`,
  );
  await page.getByRole("button", { name: "Volver" }).click();
}

async function count(page: Page, name: string, counted: string) {
  await page.getByRole("link", { name: "Contar", exact: true }).click();
  await page.getByLabel("Buscar producto").fill(name);
  await page
    .getByRole("region", { name: "Resultados" })
    .getByRole("button", { name: new RegExp(name) })
    .click();
  await page.getByLabel(`Contado de ${name}`).fill(counted);
}

function product(page: Page, name: string) {
  return page
    .getByRole("region", { name: "Catálogo" })
    .getByRole("button", { name: new RegExp(name) });
}

test("a Seller counts blind, the Administrator confirms it, and her own counts and adjustments apply at once", async ({
  page,
}) => {
  await enroll(page);
  const fridge = `Nevera ${run}`;
  const seller = {
    name: `Caro ${run}`,
    role: "Vendedor",
    pin: "3691",
  } as const;
  await createProduct(page, fridge);
  await expect(
    page.getByRole("region", { name: "Conteo de Stock" }),
  ).toContainText("sin contar");

  await count(page, fridge, "3");
  await expect(page.getByText("Fija el Stock")).toBeVisible();
  await page.getByRole("button", { name: "Registrar conteo" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Conteo registrado · 1 ajuste aplicado",
  );
  await page.getByRole("link", { name: "Productos" }).click();
  await expect(product(page, fridge)).toContainText("3 en Stock");
  await page.getByRole("button", { name: "Volver" }).click();

  await createUser(page, seller);
  await page.getByRole("button", { name: "Cambiar usuario" }).click();
  await unlockAs(page, seller);
  await count(page, fridge, "2");
  await expect(
    page.getByText("A ciegas: no ves el Stock registrado"),
  ).toBeVisible();
  await expect(page.getByText("Registrado: 3")).toHaveCount(0);
  await page.getByRole("button", { name: "Enviar a revisión" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Conteo enviado a revisión",
  );

  await page.getByRole("button", { name: "Cambiar usuario" }).click();
  await unlockAs(page, ADMINISTRATOR);
  await page.getByRole("link", { name: /Revisión/ }).click();
  const proposal = page
    .getByRole("region", { name: "Por revisar" })
    .getByRole("listitem")
    .filter({ hasText: "Conteo por confirmar" })
    .filter({ hasText: fridge });
  await expect(proposal).toContainText("Registrado 3 · contado 2");
  await expect(proposal).toContainText("Ajuste -1");
  await proposal.getByRole("button", { name: "Confirmar 1 ajuste" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Conteo confirmado · 1 ajuste aplicado",
  );
  await expect(proposal).toHaveCount(0);
  await page.getByRole("button", { name: "Volver" }).click();

  await page.getByRole("link", { name: "Productos" }).click();
  await product(page, fridge).click();
  await expect(
    page.getByRole("region", { name: "Stock y precio" }),
  ).toContainText("2 en Stock");
  await page.getByLabel("Unidades").fill("3");
  await page.getByLabel("Motivo del ajuste").fill("Faltan en bodega");
  await page.getByRole("button", { name: "Guardar ajuste" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Ajuste guardado · Stock -1",
  );
  await expect(
    page.getByText("Stock negativo: salió más de lo registrado"),
  ).toBeVisible();

  await page.getByRole("button", { name: "Volver" }).click();
  await page.getByRole("button", { name: "Volver" }).click();
  await page.getByRole("link", { name: /Revisión/ }).click();
  const negative = page
    .getByRole("region", { name: "Por revisar" })
    .getByRole("listitem")
    .filter({ hasText: "Stock negativo" })
    .filter({ hasText: fridge });
  await expect(negative).toContainText("Stock -1 · cuéntalo o ajústalo");
});
