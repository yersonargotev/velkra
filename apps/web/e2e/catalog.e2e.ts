import { expect, type Page, test } from "@playwright/test";

import {
  ADMINISTRATOR,
  createUser,
  enroll,
  installed,
  unlockAs,
} from "./support";

// A phone set to another time zone proves times display in America/Bogota.
test.use({ timezoneId: "Asia/Tokyo" });

/** Names unique to this test run, since every test shares one Store. */
const run = Math.random().toString(36).slice(2, 7);

async function openOffline(page: Page) {
  await enroll(page);
  await installed(page);
  await page.context().setOffline(true);
  await page.reload();
}

function catalog(page: Page) {
  return page.getByRole("region", { name: "Catálogo" });
}

test("the Administrator creates a Category and Products offline, edits and duplicates one, and prices them from the Review List", async ({
  page,
}) => {
  await openOffline(page);
  const fridges = `Neveras ${run}`;
  const fridge = `Nevera Haceb ${run}`;

  await page.getByRole("link", { name: "Productos" }).click();
  await page.getByRole("button", { name: "Categorías" }).click();
  await page.getByLabel("Nombre").fill(fridges);
  await page.getByLabel(/Atributos sugeridos/).fill("Capacidad, Tipo");
  await page.getByLabel("Serializados por defecto").check();
  await page.getByRole("button", { name: "Crear categoría" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Categoría creada · ${fridges}`,
  );
  const category = page
    .getByRole("region", { name: "Categorías de productos" })
    .getByRole("listitem")
    .filter({ hasText: fridges });
  await expect(category).toContainText("Serializados por defecto");
  await expect(category).toContainText("Atributos: Capacidad, Tipo");
  await page.getByRole("button", { name: "Volver" }).click();

  await page.getByRole("button", { name: "Nuevo producto" }).click();
  await page.getByRole("button", { name: "Guardar producto" }).click();
  await expect(page.getByRole("alert")).toHaveText("Falta el nombre.");
  await page.getByRole("button", { name: fridges }).click();
  await page.getByLabel("Nombre").fill(fridge);
  await page.getByLabel(/Marca/).fill("Haceb");
  await page.getByLabel(/Color/).fill("Blanca");
  await page.getByLabel(/Capacidad/).fill("260 L");
  await expect(page.getByRole("switch", { name: "Serializado" })).toBeChecked();
  await page.getByRole("button", { name: "Guardar producto" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Producto creado · ${fridge}`,
  );
  const listed = catalog(page).getByRole("button", {
    name: new RegExp(fridge),
  });
  await expect(listed).toContainText("Sin contar");
  await expect(listed).toContainText("Sin precio");

  await listed.click();
  await page.getByRole("button", { name: "Editar datos" }).click();
  await page.getByLabel(/Color/).fill("Gris");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByRole("status")).toHaveText("Cambios guardados");
  const history = page.getByRole("region", { name: "Historial de cambios" });
  await expect(history.getByRole("listitem")).toHaveCount(2);
  await expect(history.getByRole("listitem").first()).toContainText("Gris");

  await page.getByRole("button", { name: "Duplicar" }).click();
  await expect(
    page.getByRole("heading", { name: "Duplicar producto" }),
  ).toBeVisible();
  await expect(page.getByLabel(/Capacidad/)).toHaveValue("260 L");
  await page.getByLabel(/Color/).fill("Negra");
  await page.getByRole("button", { name: "Guardar producto" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Producto creado · ${fridge}`,
  );
  await expect(
    catalog(page).getByRole("button", { name: new RegExp(fridge) }),
  ).toHaveCount(2);

  await page.getByRole("button", { name: "Volver" }).click();
  await page.getByRole("link", { name: /Revisión/ }).click();
  const unpriced = page
    .getByRole("region", { name: "Por revisar" })
    .getByRole("listitem")
    .filter({ hasText: `Producto · ${fridge}` });
  await expect(unpriced).toHaveCount(2);
  await expect(unpriced.first()).toContainText(
    "Producto sin precio de referencia",
  );
  await unpriced
    .filter({ hasText: "Negra" })
    .getByLabel(`Precio de referencia de ${fridge}`)
    .fill("1450000");
  await unpriced
    .filter({ hasText: "Negra" })
    .getByRole("button", { name: "Fijar precio" })
    .click();
  await expect(page.getByRole("status")).toHaveText(
    `Precio fijado · ${fridge} · $ 1.450.000`,
  );
  await expect(unpriced).toHaveCount(1);

  await page.reload();
  await expect(unpriced).toHaveCount(1);
  await page.getByRole("button", { name: "Volver" }).click();
  await page.getByRole("link", { name: "Productos" }).click();
  const prices = catalog(page).getByRole("button", {
    name: new RegExp(fridge),
  });
  await expect(prices.filter({ hasText: "Negra" })).toContainText(
    "$ 1.450.000",
  );
  await expect(prices.filter({ hasText: "Gris" })).toContainText("Sin precio");
});

test("a Seller creates a Product without a price, and only the Administrator prices it", async ({
  page,
}) => {
  await enroll(page);
  const seller = {
    name: `Beto ${run}`,
    role: "Vendedor",
    pin: "2580",
  } as const;
  await createUser(page, seller);
  await page.getByRole("button", { name: "Cambiar usuario" }).click();
  await unlockAs(page, seller);
  const sofa = `Sofá ${run}`;

  await page.getByRole("link", { name: "Productos" }).click();
  await expect(page.getByRole("button", { name: "Categorías" })).toHaveCount(0);
  await page.getByRole("button", { name: "Nuevo producto" }).click();
  await expect(page.getByLabel("Precio de referencia")).toHaveCount(0);
  await expect(page.getByRole("switch", { name: "Serializado" })).toHaveCount(
    0,
  );
  await page.getByLabel("Nombre").fill(sofa);
  await page.getByRole("button", { name: "Guardar producto" }).click();
  await catalog(page)
    .getByRole("button", { name: new RegExp(sofa) })
    .click();
  await expect(
    page.getByText("Un Administrador fija el precio de referencia"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Fijar precio" })).toHaveCount(
    0,
  );

  await page.getByRole("button", { name: "Volver" }).click();
  await page.getByRole("button", { name: "Volver" }).click();
  await page.getByRole("button", { name: "Cambiar usuario" }).click();
  await unlockAs(page, ADMINISTRATOR);
  await page.getByRole("link", { name: "Productos" }).click();
  await catalog(page)
    .getByRole("button", { name: new RegExp(sofa) })
    .click();
  await page.getByLabel(`Precio de referencia de ${sofa}`).fill("2100000");
  await page.getByRole("button", { name: "Fijar precio" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Precio fijado · $ 2.100.000",
  );
  await expect(
    page
      .getByRole("region", { name: "Historial de cambios" })
      .getByRole("listitem")
      .first(),
  ).toContainText(/Precio fijado por Administradora.* · \$\s2\.100\.000/);
});
