import { expect, type Page, test } from "@playwright/test";

import { enroll, installed } from "./support";

// A phone set to another time zone proves times display in America/Bogota.
test.use({ timezoneId: "Asia/Tokyo" });

async function openOffline(page: Page) {
  await enroll(page);
  await installed(page);
  await page.context().setOffline(true);
  await page.reload();
}

function customerList(page: Page) {
  return page.getByRole("region", { name: "Clientes de la tienda" });
}

test("a User records a Customer with Data Consent offline, edits them, and the Administrator anonymizes them", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-15T20:41:00Z"));
  await openOffline(page);

  await page.getByRole("link", { name: "Clientes" }).click();
  await page.getByRole("button", { name: "Nuevo cliente" }).click();
  await expect(
    page.getByRole("region", { name: "Aviso de privacidad" }),
  ).toBeVisible();
  await page.getByLabel("Nombre").fill("Laura Gómez");
  await page.getByLabel("Teléfono").fill("300 123 4567");
  await page.getByRole("button", { name: "Registrar cliente" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Falta la autorización de datos del cliente.",
  );

  await page
    .getByLabel(
      "El cliente leyó el aviso y autoriza el tratamiento de sus datos",
    )
    .check();
  await page.getByRole("button", { name: "Registrar cliente" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Cliente registrado · Laura Gómez",
  );

  await customerList(page)
    .getByRole("button", { name: /Laura Gómez/ })
    .click();
  await expect(
    page.getByRole("region", { name: "Autorización de datos" }),
  ).toContainText(/3:41\sp\.\sm\./);
  await page.getByRole("button", { name: "Editar datos" }).click();
  await page.getByLabel("Dirección (opcional)").fill("Calle 10 # 4-32");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByRole("status")).toHaveText("Cambios guardados");
  const history = page.getByRole("region", { name: "Historial de cambios" });
  await expect(history.getByRole("listitem")).toHaveCount(2);
  await expect(history.getByRole("listitem").first()).toContainText(
    "Calle 10 # 4-32",
  );

  await page.getByRole("button", { name: "Anonimizar cliente" }).click();
  await page.getByRole("button", { name: "Sí, anonimizar" }).click();
  await expect(page.getByRole("status")).toHaveText("Cliente anonimizado");

  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Cliente anonimizado" }),
  ).toBeVisible();
  await expect(history.getByRole("listitem")).toHaveCount(3);
  await expect(page.getByText("Laura Gómez")).toHaveCount(0);
  await expect(page.getByText("Calle 10 # 4-32")).toHaveCount(0);
});
