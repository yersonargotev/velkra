import { expect, type Page, test } from "@playwright/test";

import { enroll } from "./support";

// A phone set to another time zone proves times display in America/Bogota.
test.use({ timezoneId: "Asia/Tokyo" });

async function openOffline(page: Page) {
  await enroll(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.context().setOffline(true);
  await page.reload();
}

test("a User records an Expense offline and sees it in the list after a reload", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-15T20:41:00Z"));
  await openOffline(page);

  await page.getByRole("link", { name: "Gasto" }).click();
  await expect(page.getByRole("heading", { name: "Gasto" })).toBeVisible();
  await page.getByLabel("Monto del gasto").fill("12000");
  await expect(page.getByLabel("Monto del gasto")).toHaveValue("12.000");
  await page.getByRole("button", { name: "Transporte" }).click();
  await page.getByLabel("Descripción").fill("Taxi al banco");
  await page.getByRole("button", { name: /Registrar gasto/ }).click();

  await expect(page.getByRole("status")).toHaveText(
    /Gasto registrado · \$\s12\.000/,
  );
  const expenses = page.getByRole("region", { name: "Desde el último cierre" });
  const row = expenses
    .getByRole("listitem")
    .filter({ hasText: "Taxi al banco" });
  await expect(row).toContainText("Gasto · Transporte");
  await expect(row).toContainText(/3:41\sp\.\sm\. · Taxi al banco/);
  await expect(row).toContainText(/− \$\s12\.000/);

  await page.reload();
  await expect(
    page
      .getByRole("region", { name: "Desde el último cierre" })
      .getByRole("listitem")
      .filter({ hasText: "Taxi al banco" }),
  ).toBeVisible();
});

test("an Expense without a description is refused with a reason", async ({
  page,
}) => {
  await enroll(page);
  await page.goto("/gasto");

  await page.getByLabel("Monto del gasto").fill("5000");
  // The first category is chosen once the categories load from the Device.
  await expect(
    page
      .getByRole("group", { name: "Categoría" })
      .getByRole("button", { pressed: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Registrar gasto/ }).click();

  await expect(page.getByRole("alert")).toHaveText("Falta la descripción.");
  await expect(page.getByRole("heading", { name: "Gasto" })).toBeVisible();
});
