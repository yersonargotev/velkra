import { expect, type Page, test } from "@playwright/test";

import { createUser, enroll, unlockAs } from "./support";

/** Names unique to this test run, since every test shares one Store. */
const run = Math.random().toString(36).slice(2, 7);

async function createProduct(page: Page, name: string) {
  await page.getByRole("link", { name: "Productos" }).click();
  await page.getByRole("button", { name: "Nuevo producto" }).click();
  await page.getByLabel("Nombre").fill(name);
  await page.getByRole("button", { name: "Guardar producto" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Producto creado · ${name}`,
    { timeout: 20_000 },
  );
  await page.getByRole("button", { name: "Volver" }).click();
}

function product(page: Page, name: string) {
  return page
    .getByRole("region", { name: "Catálogo" })
    .getByRole("button", { name: new RegExp(name) });
}

async function addLine(page: Page, query: string, button: RegExp | string) {
  await page.getByLabel("Buscar producto recibido").fill(query);
  await page
    .getByRole("region", { name: "Resultados" })
    .getByRole("button", { name: button })
    .click();
}

test("the Administrator records a Supplier and receives a Purchase that raises Stock and creates a Payable, hidden from Sellers", async ({
  page,
}) => {
  // Each record may wait while the Device takes in a sync from the busy shared Store.
  test.setTimeout(90_000);
  await enroll(page);
  const supplier = `Distribuidora ${run}`;
  const fridge = `Nevera ${run}`;
  const washer = `Lavadora ${run}`;
  const oven = `Microondas ${run}`;

  // Two Products: the Nevera counted at 3, the Lavadora left Uncounted.
  await createProduct(page, fridge);
  await createProduct(page, washer);
  await page.getByRole("link", { name: "Contar", exact: true }).click();
  await page.getByLabel("Buscar producto").fill(fridge);
  await page
    .getByRole("region", { name: "Resultados" })
    .getByRole("button", { name: new RegExp(fridge) })
    .click();
  await page.getByLabel(`Contado de ${fridge}`).fill("3");
  await page.getByRole("button", { name: "Registrar conteo" }).click();

  await page.getByRole("link", { name: "Compras" }).click();
  await page.getByRole("button", { name: "Proveedores" }).click();
  await page.getByLabel("Nombre").fill(supplier);
  await page.getByLabel("Teléfono").fill("310 555 1234");
  await page.getByLabel("NIT").fill("900123456-7");
  await page.getByRole("button", { name: "Crear proveedor" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Proveedor creado · ${supplier}`,
    { timeout: 20_000 },
  );
  await page.getByRole("button", { name: "Volver" }).click();

  await page.getByRole("button", { name: "Recibir compra" }).click();
  await page.getByLabel("Proveedor").selectOption({ label: supplier });
  await addLine(page, fridge, new RegExp(`^${fridge}`));
  await page.getByLabel(`Cantidad de ${fridge}`).fill("2");
  await page.getByLabel(`Costo unitario de ${fridge}`).fill("1100000");
  await addLine(page, washer, new RegExp(`^${washer}`));
  await page.getByLabel(`Costo unitario de ${washer}`).fill("900000");
  await expect(page.getByText("Sigue sin contar")).toBeVisible();
  await addLine(
    page,
    oven,
    `Crear «${oven}» Producto nuevo que llega en esta compra`,
  );
  await page.getByLabel(`Cantidad de ${oven}`).fill("4");
  await page.getByLabel(`Costo unitario de ${oven}`).fill("250000");
  await page.getByLabel(`Nuevo precio de referencia de ${oven}`).fill("390000");
  await page.getByLabel("Fecha límite de pago").fill("2027-01-15");
  await page.getByRole("button", { name: "Confirmar recepción" }).click();

  await expect(page.getByRole("status")).toHaveText(
    "Compra recibida · Stock actualizado",
    { timeout: 20_000 },
  );
  const payable = page.getByRole("region", { name: "Por pagar" });
  await expect(payable).toContainText("4.100.000");
  await expect(payable).toContainText("Vence 15/01/2027");
  await expect(
    page.getByText("Nuevo, empieza con Stock conocido"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: `Contar ${washer}` }),
  ).toBeVisible();

  await page.goto("/productos");
  await expect(product(page, fridge)).toContainText("5 en Stock");
  await expect(product(page, oven)).toContainText("4 en Stock");
  await expect(product(page, washer)).toContainText("Sin contar");

  // Sellers never see costs: no Compras tile, and the screens send them Home.
  await page.goto("/");
  const seller = { name: `Leo ${run}`, role: "Vendedor", pin: "4826" } as const;
  await createUser(page, seller);
  await page.getByRole("button", { name: "Cambiar usuario" }).click();
  await unlockAs(page, seller);
  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Compras" })).toHaveCount(0);
  await page.goto("/compras");
  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
});

test("a Seller receives goods without seeing costs, and the Administrator completes them from the Review List", async ({
  page,
}) => {
  // Each record may wait while the Device takes in a sync from the busy shared Store.
  test.setTimeout(90_000);
  await enroll(page);
  const supplier = `Surtidora ${run}`;
  const fridge = `Nevera pendiente ${run}`;
  await createProduct(page, fridge);
  await page.getByRole("link", { name: "Compras" }).click();
  await page.getByRole("button", { name: "Proveedores" }).click();
  await page.getByLabel("Nombre").fill(supplier);
  await page.getByLabel("Teléfono").fill("310 555 9876");
  await page.getByRole("button", { name: "Crear proveedor" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Proveedor creado · ${supplier}`,
    { timeout: 20_000 },
  );

  // The Seller records products and quantities only.
  await page.goto("/");
  const seller = {
    name: `Sara ${run}`,
    role: "Vendedor",
    pin: "4837",
  } as const;
  await createUser(page, seller);
  await page.getByRole("button", { name: "Cambiar usuario" }).click();
  await unlockAs(page, seller);
  await page.getByRole("link", { name: "Recibir compra" }).click();
  await page.getByLabel("Proveedor").selectOption({ label: supplier });
  await addLine(page, fridge, new RegExp(`^${fridge}`));
  await page.getByLabel(`Cantidad de ${fridge}`).fill("3");
  await expect(page.getByLabel(`Costo unitario de ${fridge}`)).toHaveCount(0);
  await expect(page.getByText(/No ves costos/)).toBeVisible();
  await page.getByRole("button", { name: "Confirmar recepción" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Compra recibida · Stock actualizado",
    { timeout: 20_000 },
  );
  await expect(
    page.getByText(
      "Pendiente de costos: un Administrador la completa desde Revisión.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Por pagar" })).toHaveCount(0);
  await expect(page.getByText(/Costo unitario/)).toHaveCount(0);

  // The Administrator completes it from the Review List.
  await page.goto("/");
  await page.getByRole("button", { name: "Cambiar usuario" }).click();
  await unlockAs(page);
  await page.getByRole("link", { name: /Revisión/ }).click();
  const item = page
    .getByRole("listitem")
    .filter({ hasText: "Compra pendiente de costos" })
    .filter({ hasText: supplier });
  await expect(item).toContainText(`Compra · ${supplier} · 3 unidades`);
  await item.getByRole("button", { name: "Completar costos" }).click();
  await page.getByLabel(`Costo unitario de ${fridge}`).fill("1100000");
  await page.getByLabel("Fecha límite de pago").fill("2027-01-15");
  await page.getByRole("button", { name: "Completar compra" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Compra completada · Por pagar $ 3.300.000",
    { timeout: 20_000 },
  );
  const payable = page.getByRole("region", { name: "Por pagar" });
  await expect(payable).toContainText("3.300.000");
  await expect(payable).toContainText("Vence 15/01/2027");

  await page.goto("/revision");
  await expect(item).toHaveCount(0);
});
