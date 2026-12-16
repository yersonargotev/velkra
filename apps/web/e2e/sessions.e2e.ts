import { expect, type Page, test } from "@playwright/test";

import {
  enroll,
  installed,
  issueEnrollmentCode,
  newPhone,
  recordExpense,
  typePin,
  uniquePrefix,
  unlockAs,
} from "./support";

/** Names unique to this test run, since every test shares one Store. */
const run = Math.random().toString(36).slice(2, 7);

function chooseUser(page: Page) {
  return page.getByRole("heading", { name: "¿Quién usa el teléfono?" });
}

/** Creates a User on the Users screen, as the Administrator does, and returns Home. */
async function createUser(
  page: Page,
  user: { name: string; role: "Vendedor" | "Administrador"; pin: string },
) {
  await page.getByRole("link", { name: "Usuarios" }).click();
  await page.getByLabel("Nombre").fill(user.name);
  await page.getByRole("button", { name: user.role }).click();
  await page.getByLabel("PIN de 4 dígitos").fill(user.pin);
  await page.getByRole("button", { name: "Crear usuario" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Usuario creado · ${user.name}`,
  );
  await page.getByRole("button", { name: "Volver" }).click();
}

test("a Seller the Administrator creates unlocks offline with his PIN, and sees no Administrator screens", async ({
  page,
}) => {
  await enroll(page);
  const seller = {
    name: `Beto ${run}`,
    role: "Vendedor",
    pin: "2580",
  } as const;
  await createUser(page, seller);
  await installed(page);
  await page.context().setOffline(true);
  await page.reload();

  await page.getByRole("button", { name: "Cambiar usuario" }).click();
  await page.getByRole("button", { name: seller.name, exact: true }).click();
  await typePin(page, "1111");
  await expect(page.getByRole("alert")).toHaveText(
    "PIN incorrecto. Intenta de nuevo.",
  );
  await typePin(page, seller.pin);

  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
  await expect(page.getByText(`${seller.name} · Vendedor`)).toBeVisible();
  await expect(page.getByRole("link", { name: "Usuarios" })).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Vincular teléfono" }),
  ).toHaveCount(0);
  await recordExpense(page, {
    amount: "3000",
    category: "Otro",
    description: `Bolsas ${run}`,
  });

  await page.goto("/usuarios");
  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
});

test("a session locks after 10 idle minutes", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-15T15:00:00Z"));
  await enroll(page);
  await page.clock.setFixedTime(new Date("2026-12-15T15:09:00Z"));
  await page.getByRole("link", { name: "Gasto" }).click();

  // Nine idle minutes after that tap, the session stays open.
  await page.clock.setFixedTime(new Date("2026-12-15T15:18:00Z"));
  await page.waitForTimeout(6_000);
  await expect(page.getByRole("heading", { name: "Gasto" })).toBeVisible();

  await page.clock.setFixedTime(new Date("2026-12-15T15:19:00Z"));
  await expect(chooseUser(page)).toBeVisible({ timeout: 10_000 });
});

test("a User created on one phone unlocks on another only once it syncs", async ({
  browser,
  page,
}) => {
  // Waiting for a sync may outlast the default 30 s.
  test.setTimeout(90_000);
  await enroll(page);
  const code = await issueEnrollmentCode(page, uniquePrefix());
  const other = await newPhone(browser);
  await enroll(other, code);
  await installed(other);
  await other.context().setOffline(true);

  const seller = {
    name: `Caro ${run}`,
    role: "Vendedor",
    pin: "4680",
  } as const;
  await createUser(page, seller);
  await other.getByRole("button", { name: "Cambiar usuario" }).click();
  await expect(chooseUser(other)).toBeVisible();
  await expect(
    other.getByRole("button", { name: seller.name, exact: true }),
  ).toHaveCount(0);

  await other.context().setOffline(false);
  await expect(
    other.getByRole("button", { name: seller.name, exact: true }),
  ).toBeVisible({ timeout: 45_000 });
  await unlockAs(other, seller);
  await expect(other.getByText(`${seller.name} · Vendedor`)).toBeVisible();
});
