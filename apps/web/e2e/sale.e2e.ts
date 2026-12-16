import { expect, type Page, test } from "@playwright/test";

import {
  ADMINISTRATOR,
  createUser,
  enroll,
  installed,
  typePin,
  unlockAs,
} from "./support";

/** Names unique to this test run, since every test shares one Store. */
const run = Math.random().toString(36).slice(2, 7);

async function createProduct(page: Page, name: string, price?: string) {
  await page.getByRole("link", { name: "Productos" }).click();
  await page.getByRole("button", { name: "Nuevo producto" }).click();
  await page.getByLabel("Nombre").fill(name);
  if (price) await page.getByLabel("Precio de referencia").fill(price);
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

function product(page: Page, name: string) {
  return page
    .getByRole("region", { name: "Catálogo" })
    .getByRole("button", { name: new RegExp(name) });
}

test("a Seller records a Sale offline with a Discount the Administrator authorizes in person, exact split payment, and Stock goes down", async ({
  page,
}) => {
  await enroll(page);
  await installed(page);
  await page.context().setOffline(true);
  await page.reload();
  const fridge = `Nevera ${run}`;
  const blender = `Licuadora ${run}`;
  const sofa = `Sofá ${run}`;
  const nequi = `Nequi ${run}`;
  const seller = {
    name: `Dana ${run}`,
    role: "Vendedor",
    pin: "4682",
  } as const;

  await createProduct(page, fridge, "1500000");
  await createProduct(page, blender, "200000");
  await createProduct(page, sofa);
  await page.getByRole("link", { name: "Contar", exact: true }).click();
  await page.getByLabel("Buscar producto").fill(fridge);
  await page
    .getByRole("region", { name: "Resultados" })
    .getByRole("button", { name: new RegExp(fridge) })
    .click();
  await page.getByLabel(`Contado de ${fridge}`).fill("1");
  await page.getByRole("button", { name: "Registrar conteo" }).click();
  await page.getByRole("link", { name: "Cuentas" }).click();
  await page
    .getByRole("region", { name: "Cuentas de transferencia" })
    .getByLabel("Nueva cuenta")
    .fill(nequi);
  await page.getByRole("button", { name: "Agregar cuenta" }).click();
  await page.getByRole("button", { name: "Volver" }).click();
  await page.getByRole("link", { name: /Revisión/ }).click();
  await page.getByLabel("Porcentaje del tope de descuento").fill("5");
  await page.getByRole("button", { name: "Fijar tope de descuento" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Tope de descuento guardado · 5 %",
  );
  await page.getByRole("button", { name: "Volver" }).click();
  await createUser(page, seller);
  await page.getByRole("button", { name: "Cambiar usuario" }).click();
  await unlockAs(page, seller);

  await page.getByRole("link", { name: "Nueva venta" }).click();
  await expect(page.getByText("Paso 1 de 3 · Productos")).toBeVisible();
  await page.getByLabel("Buscar producto").fill(sofa);
  await expect(
    page.getByText("Sin precio de referencia: no se puede vender"),
  ).toBeVisible();
  await addToSale(page, fridge);
  await addToSale(page, blender);
  await page.getByRole("button", { name: `Más ${blender}` }).click();
  await expect(page.getByLabel(`Cantidad de ${blender}`)).toHaveText("2");
  await page.getByRole("button", { name: `Quitar ${blender}` }).click();
  await page.getByLabel(`Precio acordado de ${fridge}`).fill("1350000");
  await expect(
    page.getByText("Descuento 10 % · pide Autorización"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cobrar" }).click();

  const sheet = page.getByRole("dialog", {
    name: "Este descuento supera el tope del 5 %",
  });
  await expect(sheet).toContainText(fridge);
  await sheet.getByRole("button", { name: "1", exact: true }).click();
  await expect(sheet.getByRole("alert")).toHaveText(
    "Primero escribe el motivo.",
  );
  await sheet.getByRole("button", { name: "Cliente frecuente" }).click();
  // A Seller's PIN authorizes nothing.
  await typePin(page, seller.pin);
  await expect(sheet.getByRole("alert")).toHaveText(
    "PIN incorrecto. Intenta de nuevo.",
  );
  await typePin(page, ADMINISTRATOR.pin);

  await expect(page.getByText("Total a cobrar")).toBeVisible();
  await expect(
    page.getByText(
      `Descuento autorizado por ${ADMINISTRATOR.name} · Cliente frecuente`,
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Dividir el pago" }).click();
  await page.getByLabel(`Monto en ${nequi}`).fill("1000000");
  await expect(page.getByLabel("Monto en Efectivo")).toHaveValue("350.000");
  await expect(page.getByText("Completo")).toBeVisible();
  await page.getByRole("button", { name: "$ 400.000" }).click();
  await expect(page.getByText("Vuelto", { exact: true })).toBeVisible();
  await expect(page.getByText("$ 50.000", { exact: true })).toBeVisible();
  await page.getByLabel(`Monto en ${nequi}`).fill("1400000");
  await expect(page.getByLabel("Monto en Efectivo")).toHaveValue("");
  await expect(page.getByText("Sobran $ 50.000")).toBeVisible();
  await page.getByRole("button", { name: /Confirmar venta/ }).click();
  await expect(page.getByRole("alert")).toHaveText("Sobran $ 50.000.");
  await page.getByLabel(`Monto en ${nequi}`).fill("1000000");
  await page.getByRole("button", { name: /Confirmar venta/ }).click();

  await expect(page.getByRole("status")).toContainText(
    "Venta registrada · $ 1.350.000",
  );
  await expect(page.getByText(`Efectivo + ${nequi}`)).toBeVisible();
  await expect(page.getByText("Entregar vuelto")).toBeVisible();
  const receipt = page.getByRole("region", {
    name: /^Recibo de venta [A-Z]{1,3}-000001$/,
  });
  await expect(receipt).toContainText("Comprobante interno");
  await expect(receipt).toContainText(
    "No es factura de venta ni documento equivalente DIAN",
  );
  await page.getByLabel("Documento fiscal (opcional)").fill("FE-1043");
  await page.getByRole("button", { name: "Anotar" }).click();
  await expect(receipt).toContainText("Documento fiscal: FE-1043");
  const pdf = page.waitForEvent("download");
  await receipt.getByRole("button", { name: "PDF" }).click();
  expect((await pdf).suggestedFilename()).toMatch(
    /^Recibo [A-Z]{1,3}-000001\.pdf$/,
  );
  await page.getByRole("button", { name: "Nueva venta" }).click();
  await expect(
    page.getByText("Busca los productos que se llevan."),
  ).toBeVisible();
  await addToSale(page, blender);
  await page.getByRole("button", { name: "Descartar venta" }).click();
  await page.getByRole("button", { name: "Descartar", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Venta descartada. No se registró nada.",
  );

  await page.reload();
  await page.getByRole("link", { name: "Productos" }).click();
  await expect(product(page, fridge)).toContainText("0 en Stock");
  await expect(product(page, blender)).toContainText("Sin contar");
  await page.getByRole("button", { name: "Volver" }).click();

  await page.getByRole("link", { name: "Nueva venta" }).click();
  await addToSale(page, fridge);
  await page.getByRole("button", { name: "Cobrar" }).click();
  await page.getByRole("button", { name: /Confirmar venta/ }).click();
  await expect(page.getByRole("status")).toContainText(
    "Venta registrada · $ 1.500.000",
  );
  await expect(
    page.getByRole("region", { name: /^Recibo de venta [A-Z]{1,3}-000002$/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Ir al inicio" }).click();
  await page.getByRole("button", { name: "Cambiar usuario" }).click();
  await unlockAs(page, ADMINISTRATOR);
  await page.getByRole("link", { name: /Revisión/ }).click();
  await expect(
    page
      .getByRole("region", { name: "Por revisar" })
      .getByRole("listitem")
      .filter({ hasText: "Stock negativo" })
      .filter({ hasText: fridge }),
  ).toContainText("Stock -1");
  await page.getByRole("button", { name: "Volver" }).click();
  await page.getByRole("link", { name: "Actividad" }).click();
  await expect(
    page
      .getByRole("listitem")
      .filter({ hasText: "Venta registrada" })
      .filter({ hasText: "Autorizó:" }),
  ).toContainText(`${seller.name} · Teléfono`);
  await expect(
    page.getByText(
      `Autorizó: ${ADMINISTRATOR.name} · Motivo: Cliente frecuente`,
    ),
  ).toBeVisible();
});

test("a Sale Line delivered later names its Customer, waits in Entregas, and records who delivered it, offline", async ({
  page,
}) => {
  await enroll(page);
  await installed(page);
  await page.context().setOffline(true);
  await page.reload();
  const mattress = `Colchón ${run}`;
  const customer = `Laura ${run}`;

  await createProduct(page, mattress, "900000");

  await page.getByRole("link", { name: "Nueva venta" }).click();
  await addToSale(page, mattress);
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
