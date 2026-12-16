import { expect, test } from "@playwright/test";

import { ADMINISTRATOR, enroll, installed } from "./support";

/** Names unique to this test run, since every test shares one Store. */
const run = Math.random().toString(36).slice(2, 7);

test("a Sale Line delivered later names its Customer, waits in Entregas, and records who delivered it, offline", async ({
  page,
}) => {
  await enroll(page);
  await installed(page);
  await page.context().setOffline(true);
  await page.reload();
  const mattress = `Colchón ${run}`;
  const customer = `Laura ${run}`;

  await page.getByRole("link", { name: "Productos" }).click();
  await page.getByRole("button", { name: "Nuevo producto" }).click();
  await page.getByLabel("Nombre").fill(mattress);
  await page.getByLabel("Precio de referencia").fill("900000");
  await page.getByRole("button", { name: "Guardar producto" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Producto creado · ${mattress}`,
  );
  await page.getByRole("button", { name: "Volver" }).click();

  await page.getByRole("link", { name: "Nueva venta" }).click();
  await page.getByLabel("Buscar producto").fill(mattress);
  await page
    .getByRole("region", { name: "Resultados" })
    .getByRole("button", { name: new RegExp(mattress) })
    .click();
  await page.getByLabel(`Se entrega después: ${mattress}`).check();
  await expect(page.getByText("Pendiente", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Cobrar" }).click();
  await expect(
    page.getByText(`Se entrega después: ${mattress}.`),
  ).toBeVisible();
  await page.getByRole("button", { name: /Confirmar venta/ }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Elige el cliente que recibe la entrega.",
  );

  await page.getByRole("button", { name: "Nuevo cliente" }).click();
  await page.getByLabel("Nombre").fill(customer);
  await page.getByLabel("Teléfono").fill("300 123 4567");
  await page
    .getByLabel(
      "El cliente leyó el aviso y autoriza el tratamiento de sus datos",
    )
    .check();
  await page.getByRole("button", { name: "Registrar cliente" }).click();
  await expect(page.getByLabel("Cliente", { exact: true })).toHaveValue(/.+/);
  await page.getByRole("button", { name: /Confirmar venta/ }).click();
  await expect(page.getByRole("status")).toContainText(
    "Venta registrada · $ 900.000",
  );
  await expect(
    page.getByText(`Pendiente de entrega: ${mattress}.`),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: /^Recibo de venta / }),
  ).toContainText("* Pendiente de entrega");
  await page.getByRole("button", { name: "Ir al inicio" }).click();

  await page.reload();
  await page.getByRole("link", { name: /^Entregas/ }).click();
  const waiting = page.getByRole("listitem", {
    name: `Entrega de ${mattress}`,
  });
  await expect(waiting).toContainText(customer);
  await expect(waiting).toContainText("Vendido hoy");
  await waiting.getByRole("button", { name: "Registrar entrega" }).click();
  await waiting.getByRole("button", { name: "Confirmar entrega" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Entrega registrada · ${mattress}`,
  );

  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Entregas pendientes" }),
  ).toBeVisible();
  await expect(
    page.getByRole("listitem", { name: `Entrega de ${mattress}` }),
  ).toHaveCount(0);
  await expect(
    page
      .getByRole("region", { name: "Entregadas" })
      .getByRole("listitem")
      .filter({ hasText: mattress }),
  ).toContainText(`Entregado por ${ADMINISTRATOR.name}`);
});
