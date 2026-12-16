import { expect, test } from "@playwright/test";

import { enroll } from "./support";

/** Names unique to this test run, since every test shares one Store. */
const run = Math.random().toString(36).slice(2, 7);

test("the Administrator pays a Payable from the Register and outside it, and an overpayment becomes a Supplier Advance", async ({
  page,
}) => {
  // Each record may wait while the Device takes in a sync from the busy shared Store.
  test.setTimeout(90_000);
  await enroll(page);
  const supplier = `Muebles ${run}`;
  const sofa = `Sofá ${run}`;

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

  await page.getByRole("button", { name: "Recibir compra" }).click();
  await page.getByLabel("Proveedor").selectOption({ label: supplier });
  await page.getByLabel("Buscar producto recibido").fill(sofa);
  await page
    .getByRole("region", { name: "Resultados" })
    .getByRole("button", { name: new RegExp(`^Crear «${sofa}»`) })
    .click();
  await page.getByLabel(`Costo unitario de ${sofa}`).fill("500000");
  await page.getByLabel("Fecha límite de pago").fill("2020-01-15");
  await page.getByRole("button", { name: "Confirmar recepción" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Compra recibida · Stock actualizado",
    { timeout: 20_000 },
  );

  // Part of it in cash from the Register.
  await page.getByRole("button", { name: "Pagar" }).click();
  await page.getByLabel("Monto del pago").fill("200000");
  await page
    .getByRole("button", { name: "Registrar pago · $ 200.000" })
    .click();
  await expect(page.getByRole("status")).toHaveText(
    "Pago registrado · $ 200.000",
    { timeout: 20_000 },
  );
  const payable = page.getByRole("region", { name: "Por pagar" });
  await expect(payable).toContainText("300.000");
  await expect(payable).toContainText("Efectivo");

  // The Payables view marks it overdue.
  await page.goto("/por-pagar");
  const row = page.getByRole("article", { name: `${supplier} · $ 300.000` });
  await expect(row).toContainText(/Vencida hace \d+ días/);

  // The rest and more, outside the Register: the excess is an advance.
  await row.getByRole("button", { name: "Pagar" }).click();
  await page.getByLabel("Monto del pago").fill("350000");
  await expect(
    page.getByText(`$ 50.000 quedan como anticipo de ${supplier}`),
  ).toBeVisible();
  await page.getByRole("button", { name: "Fuera de caja" }).click();
  await page.getByLabel("Quién pagó").fill("La dueña");
  await page
    .getByRole("button", { name: "Registrar pago · $ 350.000" })
    .click();
  await expect(page.getByRole("status")).toHaveText(
    "Pago registrado · $ 300.000 y anticipo de $ 50.000",
    { timeout: 20_000 },
  );
  await expect(payable).toContainText("Pagada");
  await expect(payable).toContainText("Fuera de caja · La dueña");

  await page.goto("/por-pagar");
  await expect(
    page.getByRole("region", { name: "Por proveedor" }),
  ).toContainText(supplier);
  await expect(
    page.getByRole("region", { name: "Por proveedor" }),
  ).toContainText("Anticipo $ 50.000");

  // Only the Register payment reaches the Daily Close.
  await page.goto("/cierre");
  await expect(
    page.getByRole("region", { name: "Efectivo", exact: true }),
  ).toContainText(/Pagos a proveedores\s*−\s*\$\s*200\.000/);
});
