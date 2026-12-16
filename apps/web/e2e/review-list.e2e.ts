/**
 * The Administrator's Review List: Expenses above her threshold and Sellers'
 * voids are flagged, never refused, and she marks each reviewed without
 * changing the record. Sellers never see it.
 */
import { expect, type Page, test } from "@playwright/test";

import {
  ADMINISTRATOR,
  createUser,
  enroll,
  expenseList,
  recordExpense,
  syncRegion,
  unlockAs,
} from "./support";

/** Names unique to this test run, since every test shares one Store. */
const run = Math.random().toString(36).slice(2, 7);

function row(page: Page, description: string) {
  return expenseList(page)
    .getByRole("listitem")
    .filter({ hasText: description });
}

function reviewItem(page: Page, region: string, text: string) {
  return page
    .getByRole("region", { name: region })
    .getByRole("listitem")
    .filter({ hasText: text });
}

async function switchTo(page: Page, user: { name: string; pin: string }) {
  await page.getByRole("button", { name: "Cambiar usuario" }).click();
  await unlockAs(page, user);
  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
}

test("Expenses above the threshold and a Seller's void are flagged; marking reviewed changes no record", async ({
  page,
}) => {
  // Records may each wait up to 20 seconds on the busy shared Store.
  test.setTimeout(90_000);
  await enroll(page);
  const seller = { name: `Eva ${run}`, role: "Vendedor", pin: "2468" } as const;
  await createUser(page, seller);

  await page.getByRole("link", { name: "Revisión" }).click();
  await page.getByLabel("Monto del tope").fill("300000");
  await page.getByRole("button", { name: "Guardar tope" }).click();
  // A record waits while the Device takes in a sync from the busy shared Store.
  await expect(page.getByRole("status")).toHaveText(
    "Tope guardado · $ 300.000",
    { timeout: 20_000 },
  );
  await page.getByRole("button", { name: "Volver" }).click();

  await switchTo(page, seller);
  await expect(page.getByRole("link", { name: "Revisión" })).toHaveCount(0);
  await recordExpense(page, {
    amount: "450000",
    category: "Servicios",
    description: `Nevera ${run}`,
  });
  // A record waits while the Device takes in a sync from the busy shared Store.
  await expect(syncRegion(page)).toContainText("Sincronizado", {
    timeout: 20_000,
  });
  await recordExpense(page, {
    amount: "5000",
    category: "Otro",
    description: `Agua ${run}`,
  });
  await row(page, `Agua ${run}`)
    .getByRole("button", { name: `Anular gasto Agua ${run}` })
    .click();
  await page.getByLabel("Motivo de la anulación").fill("Repetido");
  await page.getByRole("button", { name: "Sí, anular" }).click();
  await expect(row(page, `Agua ${run}`)).toContainText("Anulado · Repetido");
  // A Seller who types the address lands on Home.
  await page.goto("/revision");
  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();

  await switchTo(page, ADMINISTRATOR);
  await expect(
    page.getByRole("link", { name: "Revisión" }),
  ).toHaveAccessibleName(/^Revisión \d+ por revisar$/);
  await page.getByRole("link", { name: "Revisión" }).click();
  await expect(reviewItem(page, "Por revisar", `Nevera ${run}`)).toContainText(
    "Gasto sobre el tope",
  );
  await expect(reviewItem(page, "Por revisar", `Agua ${run}`)).toContainText(
    "Motivo: Repetido",
  );

  await reviewItem(page, "Por revisar", `Nevera ${run}`)
    .getByRole("button", { name: "Marcar revisado" })
    .click();
  await expect(reviewItem(page, "Revisados", `Nevera ${run}`)).toContainText(
    `Revisado por ${ADMINISTRATOR.name}`,
  );
  await expect(reviewItem(page, "Por revisar", `Nevera ${run}`)).toHaveCount(0);

  await page.getByRole("button", { name: "Volver" }).click();
  await expect(row(page, `Nevera ${run}`)).toContainText("$ 450.000");
  await expect(row(page, `Nevera ${run}`)).not.toContainText("Anulado");
});
