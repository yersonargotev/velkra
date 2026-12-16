/**
 * The parts of the two-device offline proof (#23) a browser can simulate:
 * phone-sized browser contexts as Devices, a real Turso Sync server (the
 * engine Turso Cloud runs), and the network switched off and on. Real Android
 * phones, Turso Cloud tokens, and backups stay with the human proof.
 */
import { type Browser, expect, type Page, test } from "@playwright/test";

import {
  bootstrapCode,
  enroll,
  expenseList,
  installed,
  issueEnrollmentCode,
  recordExpense,
  syncRegion,
  uniquePrefix,
} from "./support";

/** Descriptions unique to this test run, since every test shares one Store. */
const run = Math.random().toString(36).slice(2, 7);

async function newPhone(browser: Browser) {
  const context = await browser.newContext({
    ...test.info().project.use,
    baseURL: "http://localhost:4173",
  });
  return context.newPage();
}

/** Two enrolled phones: the first with a bootstrap code, the second with a code it issues. */
async function twoPhones(browser: Browser, page: Page) {
  await enroll(page);
  const code = await issueEnrollmentCode(page, uniquePrefix());
  const other = await newPhone(browser);
  await enroll(other, code);
  return [page, other] as const;
}

function row(page: Page, description: string) {
  return expenseList(page)
    .getByRole("listitem")
    .filter({ hasText: description });
}

test("two phones record Expenses offline and converge after reconnecting, with nothing lost", async ({
  browser,
  page,
}) => {
  // Waiting out one 30-second sync cycle outlasts the default 30 s.
  test.setTimeout(90_000);
  const [phoneA, phoneB] = await twoPhones(browser, page);
  await Promise.all([installed(phoneA), installed(phoneB)]);
  await phoneA.context().setOffline(true);
  await phoneB.context().setOffline(true);

  await recordExpense(phoneA, {
    amount: "12000",
    category: "Aseo",
    description: `Escoba ${run}`,
  });
  await recordExpense(phoneA, {
    amount: "3000",
    category: "Otro",
    description: `Bolsas ${run}`,
  });
  await recordExpense(phoneB, {
    amount: "85000",
    category: "Servicios",
    description: `Luz ${run}`,
  });
  await expect(syncRegion(phoneA)).toContainText("2 sin sincronizar");
  await expect(syncRegion(phoneA)).toContainText("Sin internet");
  await expect(syncRegion(phoneB)).toContainText("1 sin sincronizar");
  await expect(row(phoneA, `Luz ${run}`)).toHaveCount(0);

  // B reconnects and syncs first, so it holds only its own record.
  await phoneB.context().setOffline(false);
  await expect(syncRegion(phoneB)).toContainText("Sincronizado");
  await expect(row(phoneB, `Escoba ${run}`)).toHaveCount(0);

  // A pushes and pulls B's record at once; B receives A's on its next
  // periodic sync, within 30 seconds.
  await phoneA.context().setOffline(false);
  const everyExpense = [`Escoba ${run}`, `Bolsas ${run}`, `Luz ${run}`];
  await Promise.all(
    [phoneA, phoneB].flatMap((phone) =>
      everyExpense
        .map((description) =>
          expect(row(phone, description)).toHaveCount(1, { timeout: 45_000 }),
        )
        .concat(
          expect(syncRegion(phone)).toContainText("Sincronizado", {
            timeout: 45_000,
          }),
        ),
    ),
  );

  await phoneB.reload();
  await expect(row(phoneB, `Escoba ${run}`)).toHaveCount(1);
});

test("a phone enrolled later receives every record on its first pull, and opens offline afterwards", async ({
  browser,
  page,
}) => {
  await enroll(page);
  await recordExpense(page, {
    amount: "40000",
    category: "Arriendo",
    description: `Bodega ${run}`,
  });
  await expect(syncRegion(page)).toContainText("Sincronizado", {
    timeout: 15_000,
  });
  const code = await issueEnrollmentCode(page, uniquePrefix());

  const later = await newPhone(browser);
  await enroll(later, code);

  await expect(row(later, `Bodega ${run}`)).toHaveCount(1);
  await installed(later);
  await later.context().setOffline(true);
  await later.reload();
  await expect(row(later, `Bodega ${run}`)).toHaveCount(1);
  await expect(syncRegion(later)).toContainText("Sin internet");
});

test("a second tab waits for the first instead of failing, then takes over when it closes", async ({
  page,
  context,
}) => {
  await enroll(page);
  const secondTab = await context.newPage();
  await secondTab.goto("/");

  await expect(
    secondTab.getByRole("alertdialog", {
      name: "Velkra está abierta en otra pestaña",
    }),
  ).toBeVisible();

  await page.close();
  await expect(secondTab.getByRole("alertdialog")).toHaveCount(0);
  await recordExpense(secondTab, {
    amount: "2000",
    category: "Otro",
    description: `Tinto ${run}`,
  });
  await expect(row(secondTab, `Tinto ${run}`)).toHaveCount(1);
});

test("the app warns when the browser refuses to keep its data", async ({
  page,
}) => {
  await enroll(page, bootstrapCode());

  // Playwright's Chromium refuses persistent storage to an uninstalled site.
  expect(await page.evaluate(() => navigator.storage.persisted())).toBe(false);
  await expect(syncRegion(page).getByRole("note")).toContainText(
    "Este navegador puede borrar los registros",
  );
});
