import { expect, type Page, test } from "@playwright/test";

import { enroll, installed } from "./support";

/** Names unique to this test run, since every test shares one Store. */
const run = Math.random().toString(36).slice(2, 7);

// A phone set to another time zone proves dates display in America/Bogota.
test.use({ timezoneId: "Asia/Tokyo" });

async function createProduct(page: Page, name: string, price: string) {
  await page.getByRole("link", { name: "Productos" }).click();
  await page.getByRole("button", { name: "Nuevo producto" }).click();
  await page.getByLabel("Nombre").fill(name);
  await page.getByLabel("Precio de referencia").fill(price);
  await page.getByRole("button", { name: "Guardar producto" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Producto creado · ${name}`,
  );
  await page.getByRole("button", { name: "Volver" }).click();
}

async function addToSale(page: Page, name: string) {
  await page.getByLabel("Buscar producto").fill(name);
  await page
    .getByRole("region", { name: "Resultados" })
    .getByRole("button", { name: new RegExp(name) })
    .click();
}

test("the Administrator reverses a Sale Line offline, returning it to Stock by choice, and records its Refund paid, which the Daily Close counts", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-15T14:00:00Z"));
  await enroll(page);
  await installed(page);
  await page.context().setOffline(true);
  await page.reload();
  const fridge = `Nevera V${run}`;
  const blender = `Licuadora V${run}`;

  await createProduct(page, fridge, "1500000");
  await createProduct(page, blender, "200000");
  await page.getByRole("link", { name: "Nueva venta" }).click();
  await addToSale(page, fridge);
  await addToSale(page, blender);
  await page.getByRole("button", { name: "Cobrar" }).click();
  await page.getByRole("button", { name: /Confirmar venta/ }).click();
  await expect(page.getByRole("status")).toContainText(
    "Venta registrada · $ 1.700.000",
  );

  await page.goto("/");
  await page.getByRole("link", { name: "Ventas", exact: true }).click();
  await page
    .getByRole("list", { name: "Ventas" })
    .getByRole("button")
    .filter({ hasText: fridge })
    .click();
  await page.getByRole("button", { name: "Reversar venta" }).click();
  await expect(
    page.getByRole("heading", { name: "Reversar venta" }),
  ).toBeVisible();
  // Only the fridge comes back, sellable.
  await page.getByRole("switch", { name: `Reversar ${blender}` }).click();
  await page.getByRole("switch", { name: `${fridge} vuelve al Stock` }).click();
  await page.getByRole("button", { name: "Reversar 1 producto" }).click();
  await expect(page.getByRole("alert")).toHaveText("Falta el motivo.");
  await page
    .getByLabel("Motivo de la reversión")
    .fill("El cliente la devolvió");
  await page.getByRole("button", { name: "Reversar 1 producto" }).click();

  await expect(page.getByRole("status")).toHaveText(
    "Venta reversada · reembolso pendiente $ 1.500.000",
  );
  await expect(page.getByText("Venta reversada en parte")).toBeVisible();
  await expect(page.getByText("Reversada · Volvió al Stock")).toBeVisible();
  await expect(page.getByText("Motivo: El cliente la devolvió")).toBeVisible();
  await page.reload();
  await expect(
    page.getByText("Reembolso pendiente: $ 1.500.000."),
  ).toBeVisible();

  await page.goto("/cierre");
  await expect(
    page.getByRole("region", { name: "Para tener en cuenta" }),
  ).toContainText(/Reembolsos pendientes\s*\d+ · \$/);
  await page.goto("/revision");
  const item = page
    .getByRole("listitem")
    .filter({ hasText: "Reembolso pendiente" })
    .filter({ hasText: "$ 1.500.000" });
  await item.getByRole("button", { name: "Ver venta" }).click();

  await page
    .getByRole("button", { name: "Registrar reembolso · $ 1.500.000" })
    .click();
  await expect(
    page.getByText("Reembolso pagado · $ 1.500.000 · Efectivo"),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByText("Reembolso pagado · $ 1.500.000 · Efectivo"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Reversar venta" }),
  ).toBeVisible();

  await page.goto("/cierre");
  await expect(page.getByRole("region", { name: "Efectivo" })).toContainText(
    "Reembolsos",
  );
});
