/**
 * An Administrator revokes a lost Device or removes a departed User; each
 * Device learns it at its next sync, and what was recorded before is kept.
 */
import { expect, type Page, test } from "@playwright/test";

import {
  createUser,
  enroll,
  expenseList,
  installed,
  issueEnrollmentCode,
  newPhone,
  recordExpense,
  uniquePrefix,
  unlockAs,
} from "./support";

/** Names unique to this test run, since every test shares one Store. */
const run = Math.random().toString(36).slice(2, 7);

function row(page: Page, description: string) {
  return expenseList(page)
    .getByRole("listitem")
    .filter({ hasText: description });
}

/** The Review List's items awaiting review that mention `text`, on its screen. */
function pendingReview(page: Page, text: string) {
  return page
    .getByRole("region", { name: "Por revisar" })
    .getByRole("listitem")
    .filter({ hasText: text });
}

test("a revoked phone sends what it recorded offline, then loses access at its next sync; what it recorded after its revocation is flagged", async ({
  browser,
  page,
}) => {
  // Waiting out a 30-second sync cycle outlasts the default 30 s.
  test.setTimeout(120_000);
  await enroll(page);
  const prefix = uniquePrefix();
  const code = await issueEnrollmentCode(page, prefix);
  const lost = await newPhone(browser);
  await enroll(lost, code);
  await installed(lost);
  await lost.context().setOffline(true);
  await recordExpense(lost, {
    amount: "6000",
    category: "Otro",
    description: `Pilas ${run}`,
  });

  await page.getByRole("link", { name: "Teléfonos" }).click();
  const devices = page.getByRole("region", { name: "Teléfonos de la tienda" });
  await expect(devices).toContainText(`Teléfono ${prefix}`);
  await devices
    .getByRole("button", { name: `Desvincular teléfono ${prefix}` })
    .click();
  await page.getByRole("button", { name: "Sí, desvincular" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Teléfono ${prefix} desvinculado`,
  );
  await expect(
    devices.getByRole("listitem").filter({ hasText: `Teléfono ${prefix}` }),
  ).toContainText("Desvinculado");
  // Still offline, the lost phone does not know yet.
  await recordExpense(lost, {
    amount: "9000",
    category: "Otro",
    description: `Linterna ${run}`,
  });

  await lost.context().setOffline(false);
  await expect(
    lost.getByRole("heading", { name: "Este teléfono fue desvinculado" }),
  ).toBeVisible({ timeout: 45_000 });
  await lost.reload();
  await expect(
    lost.getByRole("heading", { name: "Este teléfono fue desvinculado" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Volver" }).click();
  await expect(row(page, `Pilas ${run}`)).toHaveCount(1, { timeout: 45_000 });
  await expect(row(page, `Linterna ${run}`)).toHaveCount(1);

  await page.getByRole("link", { name: "Revisión" }).click();
  await expect(pendingReview(page, `Linterna ${run}`)).toContainText(
    `Registrado en un teléfono desvinculado`,
  );
  await expect(pendingReview(page, `Teléfono ${prefix}`)).toHaveCount(1);
  await expect(pendingReview(page, `Pilas ${run}`)).toHaveCount(0);
});

test("a removed User's offline records reach the Store, and the User loses access at each phone's next sync; what they recorded after their removal is flagged", async ({
  browser,
  page,
}) => {
  test.setTimeout(150_000);
  await enroll(page);
  const code = await issueEnrollmentCode(page, uniquePrefix());
  const other = await newPhone(browser);
  await enroll(other, code);
  const seller = {
    name: `Dani ${run}`,
    role: "Vendedor",
    pin: "3690",
  } as const;
  await createUser(page, seller);
  await other.getByRole("button", { name: "Cambiar usuario" }).click();
  await expect(
    other.getByRole("button", { name: seller.name, exact: true }),
  ).toBeVisible({ timeout: 45_000 });
  await unlockAs(other, seller);
  await installed(other);
  await other.context().setOffline(true);
  await recordExpense(other, {
    amount: "4500",
    category: "Otro",
    description: `Cinta ${run}`,
  });

  await page.getByRole("link", { name: "Usuarios" }).click();
  await page.getByRole("button", { name: `Quitar a ${seller.name}` }).click();
  await page.getByRole("button", { name: "Sí, quitar" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Usuario quitado · ${seller.name}`,
  );
  await expect(
    page
      .getByRole("region", { name: "Usuarios de la tienda" })
      .getByText(seller.name),
  ).toHaveCount(0);
  // Still offline, the other phone keeps the removed User's session open.
  await recordExpense(other, {
    amount: "7000",
    category: "Otro",
    description: `Cuerda ${run}`,
  });

  await other.context().setOffline(false);
  await expect(
    other.getByRole("heading", { name: "¿Quién usa el teléfono?" }),
  ).toBeVisible({ timeout: 45_000 });
  await expect(
    other.getByRole("button", { name: seller.name, exact: true }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Volver" }).click();
  await expect(row(page, `Cinta ${run}`)).toHaveCount(1, { timeout: 45_000 });
  await expect(row(page, `Cuerda ${run}`)).toHaveCount(1);

  await page.getByRole("link", { name: "Revisión" }).click();
  await expect(pendingReview(page, `Cuerda ${run}`)).toContainText(
    `Registrado después de quitar al usuario`,
  );
  await expect(pendingReview(page, `Cuerda ${run}`)).toContainText(seller.name);
  await expect(pendingReview(page, `Cinta ${run}`)).toHaveCount(0);
});
