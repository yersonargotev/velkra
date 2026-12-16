import { expect, type Page, test } from "@playwright/test";

import { enroll, installed } from "./support";

/** Names unique to this test run, since every test shares one Store. */
const run = Math.random().toString(36).slice(2, 7);

async function addTo(page: Page, name: string) {
  await page.getByLabel("Buscar producto").fill(name);
  await page
    .getByRole("region", { name: "Resultados" })
    .getByRole("button", { name: new RegExp(name) })
    .click();
}

test("serialized units carry their serial from the count to the Sale, and a sold serial finds its Sale offline", async ({
  page,
}) => {
  await enroll(page);
  await installed(page);
  await page.context().setOffline(true);
  await page.reload();
  const tv = `Televisor ${run}`;
  const counted = `TV-${run}-0091`.toUpperCase();
  const typed = `TV-${run}-0777`.toUpperCase();

  await page.getByRole("link", { name: "Productos" }).click();
  await page.getByRole("button", { name: "Nuevo producto" }).click();
  await page.getByLabel("Nombre").fill(tv);
  await page.getByRole("switch", { name: "Serializado" }).check();
  await page.getByLabel("Precio de referencia").fill("2000000");
  await page.getByRole("button", { name: "Guardar producto" }).click();
  await expect(page.getByRole("status")).toHaveText(`Producto creado · ${tv}`);
  await page.getByRole("button", { name: "Volver" }).click();

  // Counted: one serial written, the other left pending.
  await page.getByRole("link", { name: "Contar", exact: true }).click();
  await addTo(page, tv);
  await page.getByLabel(`Contado de ${tv}`).fill("2");
  await page.getByLabel(`Serial 1 de ${tv}`).fill(counted.toLowerCase());
  await expect(page.getByText("1 serial pendiente")).toBeVisible();
  await page.getByRole("button", { name: "Registrar conteo" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Conteo registrado · 1 ajuste aplicado",
  );

  // A Sale refuses a serialized unit without its serial.
  await page.getByRole("link", { name: "Nueva venta" }).click();
  await addTo(page, tv);
  await page.getByRole("button", { name: `Más ${tv}` }).click();
  await page.getByRole("button", { name: `Usar serial ${counted}` }).click();
  await expect(page.getByLabel(`Serial 1 de ${tv}`)).toHaveValue(counted);
  await page.getByRole("button", { name: "Cobrar" }).click();
  await expect(page.getByRole("alert")).toHaveText(`Falta el serial de ${tv}.`);
  await page.getByLabel(`Serial 2 de ${tv}`).fill(typed);
  await page.getByRole("button", { name: "Cobrar" }).click();
  await page.getByRole("button", { name: /Confirmar venta/ }).click();
  await expect(page.getByRole("status")).toContainText(
    "Venta registrada · $ 4.000.000",
  );
  await page.getByRole("button", { name: "Ir al inicio" }).click();

  // The sold serial leads to its Sale, after a reload too.
  await page.reload();
  await page.getByRole("link", { name: "Productos" }).click();
  await page
    .getByRole("searchbox", { name: "Buscar productos" })
    .fill(typed.slice(-8));
  await expect(
    page.getByRole("region", { name: "Catálogo" }).getByRole("button"),
  ).toHaveText(new RegExp(tv));
  await page
    .getByRole("region", { name: "Seriales vendidos" })
    .getByRole("button", { name: new RegExp(`Serial ${typed}`) })
    .click();
  await expect(
    page.getByRole("heading", { name: "Venta", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("list", { name: `Seriales de ${tv}` }),
  ).toContainText(`Serial ${counted}`);
  await expect(
    page.getByRole("list", { name: `Seriales de ${tv}` }),
  ).toContainText(`Serial ${typed}`);
  const receipt = page.getByRole("region", {
    name: /Recibo de venta [A-Z]+-\d{6}/,
  });
  await expect(receipt).toContainText(`Serial ${typed}`);
  await expect(receipt.getByRole("button", { name: "Imprimir" })).toBeVisible();
});
