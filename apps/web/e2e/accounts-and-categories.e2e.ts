import { expect, type Page, test } from "@playwright/test";

import { createUser, enroll, expenseList, installed, typePin } from "./support";

/** Names unique to this test run, since every test shares one Store. */
const run = Math.random().toString(36).slice(2, 7);

function openAccounts(page: Page) {
  return page.getByRole("link", { name: "Cuentas" }).click();
}

function section(page: Page, name: string) {
  return page.getByRole("region", { name });
}

test("the Administrator manages a Transfer Account and an Expense Category offline, and an Expense is paid from that account", async ({
  page,
}) => {
  await enroll(page);
  await installed(page);
  await page.context().setOffline(true);
  await page.reload();
  const nequi = `Nequi ${run}`;
  const nequiRenamed = `Nequi tienda ${run}`;
  const stationery = `Papelería ${run}`;

  await openAccounts(page);
  await expect(
    page.getByRole("heading", { name: "Cuentas y categorías" }),
  ).toBeVisible();
  const accounts = section(page, "Cuentas de transferencia");
  await accounts.getByLabel("Nueva cuenta").fill(nequi);
  await accounts.getByRole("button", { name: "Agregar cuenta" }).click();
  await expect(page.getByRole("status")).toHaveText(`Cuenta creada · ${nequi}`);

  await accounts.getByRole("button", { name: `Renombrar ${nequi}` }).click();
  await accounts.getByLabel("Nombre nuevo").fill(nequiRenamed);
  await accounts.getByRole("button", { name: "Guardar nombre" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Cuenta renombrada · ${nequiRenamed}`,
  );

  const account = accounts
    .getByRole("listitem")
    .filter({ hasText: nequiRenamed });
  await account.getByText("Historial").click();
  const history = account.getByRole("list", {
    name: `Historial de ${nequiRenamed}`,
  });
  await expect(history.getByRole("listitem")).toHaveText([
    new RegExp(`^Creada como «${nequi}» · Administradora · `),
    new RegExp(
      `^Renombrada de «${nequi}» a «${nequiRenamed}» · Administradora · `,
    ),
  ]);

  const categories = section(page, "Categorías de gasto");
  await categories.getByLabel("Nueva categoría").fill(stationery);
  await categories.getByRole("button", { name: "Agregar categoría" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Categoría creada · ${stationery}`,
  );
  await page.getByRole("button", { name: "Volver" }).click();

  await page.getByRole("link", { name: "Gasto" }).click();
  await page.getByLabel("Monto del gasto").fill("9000");
  await page.getByRole("button", { name: stationery }).click();
  await page.getByRole("button", { name: nequiRenamed }).click();
  await expect(page.getByRole("button", { name: "Efectivo" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.getByLabel("Descripción").fill(`Resma ${run}`);
  await page.getByRole("button", { name: /Registrar gasto/ }).click();
  const row = expenseList(page)
    .getByRole("listitem")
    .filter({ hasText: `Resma ${run}` });
  await expect(row).toContainText(`Gasto · ${stationery}`);
  await expect(row).toContainText(`${nequiRenamed} · Resma ${run}`);

  await openAccounts(page);
  await categories
    .getByRole("button", { name: `Desactivar ${stationery}` })
    .click();
  await categories.getByRole("button", { name: "Sí, desactivar" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Categoría desactivada · ${stationery}`,
  );
  await expect(
    categories.getByRole("listitem").filter({ hasText: stationery }),
  ).toContainText("Inactiva");

  await page.reload();
  await page.getByRole("button", { name: "Volver" }).click();
  await expect(row).toContainText(`Gasto · ${stationery}`);
  await page.getByRole("link", { name: "Gasto" }).click();
  await expect(page.getByRole("button", { name: nequiRenamed })).toBeVisible();
  await expect(page.getByRole("button", { name: stationery })).toHaveCount(0);
});

test("a Seller cannot open Transfer Accounts or Expense Categories", async ({
  page,
}) => {
  await enroll(page);
  const seller = {
    name: `Dani ${run}`,
    role: "Vendedor",
    pin: "3690",
  } as const;
  await createUser(page, seller);
  await page.getByRole("button", { name: "Cambiar usuario" }).click();
  await page.getByRole("button", { name: seller.name, exact: true }).click();
  await typePin(page, seller.pin);
  await expect(page.getByText(`${seller.name} · Vendedor`)).toBeVisible();

  await expect(page.getByRole("link", { name: "Cuentas" })).toHaveCount(0);
  await page.goto("/cuentas");
  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
});
