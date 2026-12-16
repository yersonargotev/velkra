/**
 * The Daily Close (#26) on the Register Device, offline. Confirming a close
 * covers every record in the Store, so this test has a Store of its own.
 */
import { type BrowserContext, expect, type Page, test } from "@playwright/test";

import {
  enroll,
  installed,
  newPhone,
  type OwnStore,
  recordExpense,
  storeOfItsOwn,
} from "./support";

const stores: OwnStore[] = [];
const phones: BrowserContext[] = [];
// The phone keeps syncing through its route to this test's API, so it
// closes before the servers stop.
test.afterEach(async () => {
  await Promise.all(phones.splice(0).map((phone) => phone.close()));
  for (const store of stores.splice(0)) store.stop();
});

/** Presses and holds the close's confirm button for `ms`. */
async function hold(page: Page, ms: number) {
  const button = page.getByRole("button", {
    name: "Mantén presionado para cerrar",
  });
  await button.hover();
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

test("the Register Device counts the cash offline, explains a shortfall, and confirms the Daily Close, which opens the next period", async ({
  browser,
}) => {
  const store = await storeOfItsOwn();
  stores.push(store);
  const page = await newPhone(browser);
  phones.push(page.context());
  await store.serve(page);
  await enroll(page, store.bootstrapCode());

  // Designating the Register Device lists the Store's Devices, online.
  await page.getByRole("link", { name: "Teléfonos" }).click();
  await page
    .getByRole("button", { name: /^Usar teléfono .+ como caja$/ })
    .click();
  await expect(page.getByRole("status")).toContainText(
    "es ahora el teléfono de caja",
  );
  await page.getByRole("button", { name: "Volver" }).click();

  await installed(page);
  await page.context().setOffline(true);
  await page.reload();

  await page.getByRole("link", { name: "Productos" }).click();
  await page.getByRole("button", { name: "Nuevo producto" }).click();
  await page.getByLabel("Nombre").fill("Licuadora");
  await page.getByLabel("Precio de referencia").fill("200000");
  await page.getByRole("button", { name: "Guardar producto" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Producto creado · Licuadora",
  );
  await page.getByRole("button", { name: "Volver" }).click();
  await page.getByRole("link", { name: "Nueva venta" }).click();
  await page.getByLabel("Buscar producto").fill("Licuadora");
  await page
    .getByRole("region", { name: "Resultados" })
    .getByRole("button", { name: /Licuadora/ })
    .click();
  await page.getByRole("button", { name: "Cobrar" }).click();
  await page.getByRole("button", { name: /Confirmar venta/ }).click();
  await expect(page.getByRole("status")).toContainText(
    "Venta registrada · $ 200.000",
  );
  await page.getByRole("button", { name: "Ir al inicio" }).click();
  await recordExpense(page, {
    amount: "12000",
    category: "Transporte",
    description: "Taxi al banco",
  });

  await page.getByRole("link", { name: "Cierre", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Cierre del día" }),
  ).toBeVisible();
  await expect(page.getByText("Primer cierre")).toBeVisible();
  const cash = page.getByRole("region", { name: "Efectivo en caja" });
  await expect(cash).toContainText(/Esperado\s*\$\s188\.000/);

  await hold(page, 100);
  await expect(page.getByRole("alert")).toHaveText(
    "Primero cuenta el efectivo.",
  );
  await page.getByLabel("Efectivo contado").fill("180000");
  await expect(cash).toContainText(/Faltan\s*\$\s8\.000/);
  await page
    .getByLabel("Explicación de la diferencia")
    .fill("Un billete mal contado");
  await hold(page, 1_500);
  await expect(page.getByRole("status")).toContainText(
    "Cierre confirmado a las",
  );
  await expect(page.getByRole("status")).toContainText(
    "Apertura del próximo periodo: $ 180.000.",
  );

  await page.getByRole("button", { name: "Volver al inicio" }).click();
  await expect(
    page.getByRole("region", { name: "Desde el último cierre" }),
  ).toContainText("Aún no hay movimientos.");

  // The confirmed close and the new period survive a reload, offline.
  await page.reload();
  await page.getByRole("link", { name: "Cierre", exact: true }).click();
  await expect(page.getByText(/^Desde el cierre del /)).toBeVisible();
  await expect(cash).toContainText(/Apertura\s*\$\s180\.000/);
  await expect(
    page.getByText("Nada registrado desde el último cierre."),
  ).toBeVisible();
});
