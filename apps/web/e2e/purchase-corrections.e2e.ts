import { expect, test } from "@playwright/test";

import { enroll } from "./support";

/** Names unique to this test run, since every test shares one Store. */
const run = Math.random().toString(36).slice(2, 7);

test("the Administrator returns products to the Supplier, records the money handed back as Other Income, voids the Purchase, and records it again", async ({
  page,
}) => {
  // Each record may wait while the Device takes in a sync from the busy shared Store.
  test.setTimeout(90_000);
  await enroll(page);
  const supplier = `Muebles devolución ${run}`;
  const sofa = `Sofá devuelto ${run}`;

  await page.getByRole("link", { name: "Compras" }).click();
  await page.getByRole("button", { name: "Proveedores" }).click();
  await page.getByLabel("Nombre").fill(supplier);
  await page.getByLabel("Teléfono").fill("310 555 1234");
  await page.getByRole("button", { name: "Crear proveedor" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Proveedor creado · ${supplier}`,
    { timeout: 20_000 },
  );
  await page.getByRole("button", { name: "Volver" }).click();

  // Three sofas at $ 500.000, $ 1.200.000 of it paid outside the Register.
  await page.getByRole("button", { name: "Recibir compra" }).click();
  await page.getByLabel("Proveedor").selectOption({ label: supplier });
  await page.getByLabel("Buscar producto recibido").fill(sofa);
  await page
    .getByRole("region", { name: "Resultados" })
    .getByRole("button", { name: new RegExp(`^Crear «${sofa}»`) })
    .click();
  await page.getByLabel(`Cantidad de ${sofa}`).fill("3");
  await page.getByLabel(`Costo unitario de ${sofa}`).fill("500000");
  await page.getByRole("button", { name: "Confirmar recepción" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Compra recibida · Stock actualizado",
    { timeout: 20_000 },
  );
  const purchaseUrl = page.url();
  await page.getByRole("button", { name: "Pagar" }).click();
  await page.getByLabel("Monto del pago").fill("1200000");
  await page.getByRole("button", { name: "Fuera de caja" }).click();
  await page.getByLabel("Quién pagó").fill("La dueña");
  await page
    .getByRole("button", { name: "Registrar pago · $ 1.200.000" })
    .click();
  await expect(page.getByRole("status")).toHaveText(
    "Pago registrado · $ 1.200.000",
    { timeout: 20_000 },
  );

  // Two go back: $ 300.000 comes off the Payable, $ 700.000 comes back in money.
  await page.getByRole("button", { name: "Devolver al proveedor" }).click();
  await page.getByLabel(`Unidades a devolver de ${sofa}`).fill("2");
  await expect(
    page.getByText(/Se descuentan \$\s300\.000 de lo que se debe/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Registrar devolución" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Devolución registrada · $ 1.000.000 · El proveedor devuelve $ 700.000",
    { timeout: 20_000 },
  );
  const payable = page.getByRole("region", { name: "Por pagar" });
  await expect(payable).toContainText("Devuelto $ 300.000");
  await expect(payable).toContainText("Pagada");
  const returns = page.getByRole("region", {
    name: "Devoluciones al proveedor",
  });
  await expect(returns).toContainText(`${sofa} × 2`);

  await returns.getByRole("button", { name: "Registrar otro ingreso" }).click();
  await expect(
    page.getByRole("button", { name: "Otro ingreso" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Monto del movimiento")).toHaveValue("700.000");
  await page
    .getByRole("button", { name: "Registrar movimiento · $ 700.000" })
    .click();
  await expect(page.getByRole("status")).toHaveText(
    "Otro ingreso registrado · $ 700.000",
    { timeout: 20_000 },
  );

  // The void keeps the Purchase and holds $ 500.000 as the Supplier's advance.
  await page.goto(purchaseUrl);
  await page.getByRole("button", { name: "Anular compra" }).click();
  await page.getByRole("button", { name: "Sí, anular" }).click();
  await expect(page.getByRole("alert")).toHaveText("Falta el motivo.");
  await page.getByLabel("Motivo de la anulación").fill("Costo equivocado");
  await page.getByRole("button", { name: "Sí, anular" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Compra anulada · $ 500.000 quedan como anticipo de ${supplier}`,
    { timeout: 20_000 },
  );
  await expect(
    page.getByRole("region", { name: "Compra anulada" }),
  ).toContainText("Costo equivocado");

  await page.goto("/productos");
  await expect(
    page
      .getByRole("region", { name: "Catálogo" })
      .getByRole("button", { name: new RegExp(sofa) }),
  ).toContainText("0 en Stock");

  // Recorded again from the voided one, with the unit not sent back.
  await page.goto(purchaseUrl);
  await page.getByRole("button", { name: "Registrar de nuevo" }).click();
  await expect(
    page.getByRole("combobox", { name: "Proveedor" }).locator("option:checked"),
  ).toHaveText(supplier);
  await expect(page.getByLabel(`Cantidad de ${sofa}`)).toHaveValue("1");
  await expect(page.getByLabel(`Costo unitario de ${sofa}`)).toHaveValue(
    "500.000",
  );
});
