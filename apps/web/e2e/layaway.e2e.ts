import { expect, type Page, test } from "@playwright/test";

import { enroll, installed, unlockAs } from "./support";

/** Names unique to this test run, since every test shares one Store. */
const run = Math.random().toString(36).slice(2, 7);

// A phone set to another time zone proves dates display in America/Bogota.
test.use({ timezoneId: "Asia/Tokyo" });

async function recordCustomer(page: Page, name: string, document: string) {
  await page.getByRole("button", { name: "Nuevo cliente" }).click();
  await page.getByLabel("Nombre").fill(name);
  await page.getByLabel("Teléfono").fill("300 123 4567");
  if (document)
    await page.getByLabel("Documento de identidad (opcional)").fill(document);
  await page
    .getByLabel(
      "El cliente leyó el aviso y autoriza el tratamiento de sus datos",
    )
    .check();
  await page.getByRole("button", { name: "Registrar cliente" }).click();
}

/** Creates a Product with a Reference Price from Home, back on Home. */
async function recordProduct(page: Page, name: string, price: string) {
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

test("a User opens a Layaway offline for a Customer with an identity document and takes a split Installment with its Installment Receipt", async ({
  page,
}) => {
  // 9:00 on 15 December 2026 in Bogota.
  await page.clock.setFixedTime(new Date("2026-12-15T14:00:00Z"));
  await enroll(page);
  await installed(page);
  await page.context().setOffline(true);
  await page.reload();
  const fridge = `Nevera ${run}`;
  const nequi = `Nequi ${run}`;
  const laura = `Laura ${run}`;

  await page.getByRole("link", { name: "Productos" }).click();
  await page.getByRole("button", { name: "Nuevo producto" }).click();
  await page.getByLabel("Nombre").fill(fridge);
  await page.getByLabel("Precio de referencia").fill("1500000");
  await page.getByRole("button", { name: "Guardar producto" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Producto creado · ${fridge}`,
  );
  await page.getByRole("button", { name: "Volver" }).click();
  await page.getByRole("link", { name: "Cuentas" }).click();
  await page
    .getByRole("region", { name: "Cuentas de transferencia" })
    .getByLabel("Nueva cuenta")
    .fill(nequi);
  await page.getByRole("button", { name: "Agregar cuenta" }).click();
  await page.getByRole("button", { name: "Volver" }).click();

  await page.getByRole("link", { name: "Separados" }).click();
  await page.getByRole("button", { name: "Nuevo separado" }).click();
  await page.getByLabel("Buscar producto").fill(fridge);
  await page
    .getByRole("region", { name: "Resultados" })
    .getByRole("button", { name: new RegExp(fridge) })
    .click();
  await page.getByLabel(`Precio guardado de ${fridge}`).fill("1400000");
  await page
    .getByRole("button", { name: "Abrir separado · $ 1.400.000" })
    .click();
  await expect(page.getByRole("alert")).toHaveText(
    "Elige el cliente del separado.",
  );

  // A Customer without an identity document cannot hold a Layaway.
  await recordCustomer(page, `Pedro ${run}`, "");
  await expect(page.getByRole("alert")).toHaveText(
    "El separado necesita el documento de identidad del cliente: agrégalo en su ficha.",
  );
  await recordCustomer(page, laura, "1020304050");
  await expect(page.getByLabel("Cliente", { exact: true })).toHaveValue(/.+/);
  await page
    .getByRole("button", { name: "Abrir separado · $ 1.400.000" })
    .click();

  await expect(page.getByRole("status")).toHaveText(
    "Separado abierto · precio guardado hasta 15/05/2027",
  );
  const summary = page.getByRole("region", { name: "Resumen del separado" });
  await expect(summary).toContainText("Activo");
  await expect(summary).toContainText("$ 0 de $ 1.400.000");

  await page.getByRole("button", { name: "Registrar abono" }).click();
  await page.getByLabel("Valor del abono").fill("400000");
  await page.getByRole("button", { name: "Dividir el pago" }).click();
  await page.getByLabel(`Monto en ${nequi}`).fill("150000");
  await page
    .getByRole("button", { name: "Registrar abono · $ 400.000" })
    .click();

  await expect(page.getByRole("status")).toContainText(
    "Abono registrado · $ 400.000",
  );
  await expect(page.getByRole("status")).toContainText(
    new RegExp(`Recibo [A-Z]+-000001 · Efectivo \\+ ${nequi}`),
  );
  const receipt = page.getByRole("region", { name: /Recibo de abono/ });
  await expect(receipt).toContainText("No es factura de venta");
  await expect(receipt).toContainText("Total abonado");
  await expect(receipt).toContainText("$ 1.000.000");
  await expect(receipt).toContainText("Precio guardado hasta 15/05/2027");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    receipt.getByRole("button", { name: "PDF" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^Recibo [A-Z]+-000001\.pdf$/);

  await page.getByRole("button", { name: "Ver separado" }).click();
  await page.reload();
  await expect(summary).toContainText("$ 400.000 de $ 1.400.000");
  await expect(page.getByText("Abono $ 400.000")).toBeVisible();

  await page.goto("/separados");
  await expect(
    page.getByRole("button", { name: `Separado de ${laura}` }),
  ).toContainText("Saldo $ 1.000.000");

  await page.goto("/cierre");
  await expect(page.getByRole("region", { name: "Período" })).toContainText(
    "Abonos $ 400.000",
  );
});

test("a User renews an Expired Layaway, changes a product at its Reference Price, and converts it paid in full into a Sale offline", async ({
  page,
}) => {
  // Renewing needs the hold to pass: five months of a fixed clock.
  test.setTimeout(90_000);
  await page.clock.setFixedTime(new Date("2026-12-15T14:00:00Z"));
  await enroll(page);
  await installed(page);
  await page.context().setOffline(true);
  await page.reload();
  const fridge = `Nevera R${run}`;
  const stove = `Estufa R${run}`;
  const laura = `Laura R${run}`;

  await recordProduct(page, fridge, "1500000");
  await recordProduct(page, stove, "700000");
  await page.goto("/separados/nuevo");
  await page.getByLabel("Buscar producto").fill(fridge);
  await page
    .getByRole("region", { name: "Resultados" })
    .getByRole("button", { name: new RegExp(fridge) })
    .click();
  await recordCustomer(page, laura, "1020304050");
  await page
    .getByRole("button", { name: "Abrir separado · $ 1.500.000" })
    .click();
  await expect(page.getByRole("status")).toHaveText(
    "Separado abierto · precio guardado hasta 15/05/2027",
  );

  // 1 June 2027: past the hold.
  await page.clock.setFixedTime(new Date("2027-06-01T14:00:00Z"));
  await page.reload();
  await unlockAs(page);
  const summary = page.getByRole("region", { name: "Resumen del separado" });
  await expect(summary).toContainText("Vencido");
  await page.getByRole("button", { name: "Renovar separado" }).click();
  await page.getByLabel(`Nuevo precio de ${fridge}`).fill("1450000");
  await page
    .getByRole("button", { name: "Renovar separado · $ 1.450.000" })
    .click();
  await expect(page.getByRole("status")).toHaveText(
    "Separado renovado · precio guardado hasta 01/11/2027",
  );
  await expect(summary).toContainText("Activo");
  await expect(page.getByRole("region", { name: "Historial" })).toContainText(
    "Renovado · precio guardado hasta 01/11/2027",
  );

  await page.getByRole("button", { name: `Cambiar ${fridge}` }).click();
  await page.getByLabel("Buscar producto").fill(stove);
  await page
    .getByRole("region", { name: "Resultados" })
    .getByRole("button", { name: new RegExp(stove) })
    .click();
  await page.getByRole("button", { name: "Cambiar producto" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Producto cambiado · saldo $ 700.000",
  );

  await page.getByRole("button", { name: "Registrar abono" }).click();
  await page.getByLabel("Valor del abono").fill("700000");
  await page
    .getByRole("button", { name: "Registrar abono · $ 700.000" })
    .click();
  await page.getByRole("button", { name: "Ver separado" }).click();
  await expect(summary).toContainText("Pagado");

  await page.getByRole("button", { name: "Convertir en venta" }).click();
  await page.getByLabel(`Se entrega después: ${stove}`).check();
  await page
    .getByRole("button", { name: "Convertir en venta · $ 700.000" })
    .click();
  const receipt = page.getByRole("region", { name: /Recibo de venta/ });
  await expect(receipt).toContainText("Abonos del separado");
  await expect(receipt).toContainText("Pendiente de entrega");

  await page.getByRole("button", { name: "Volver" }).click();
  await page.reload();
  await expect(summary).toContainText("Completado");
  await expect(page.getByText(/Convertido en venta · Recibo/)).toBeVisible();

  await page.goto("/cierre");
  await expect(
    page.getByRole("region", { name: "Para tener en cuenta" }),
  ).toContainText(/Separados convertidos en venta\s*\d+ · \$/);
});
