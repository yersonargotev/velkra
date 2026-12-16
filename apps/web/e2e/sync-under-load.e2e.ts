/**
 * Records made while the Device syncs (#88). Turso's browser engine panics or
 * freezes when a statement runs during a push or pull, after which the Device
 * database never answers again: a record's confirmation never appears.
 */
import { expect, type Page, test } from "@playwright/test";

import {
  enroll,
  expenseList,
  issueEnrollmentCode,
  newPhone,
  recordExpense,
  syncRegion,
  uniquePrefix,
} from "./support";

/** Descriptions unique to this test run, since every test shares one Store. */
const run = Math.random().toString(36).slice(2, 7);
const EXPENSES_PER_PHONE = 8;

function descriptions(phone: string) {
  return Array.from(
    { length: EXPENSES_PER_PHONE },
    (_, i) => `Recibo ${phone}${i} ${run}`,
  );
}

/**
 * Records Expenses back to back, as the failing CI runs did: each record
 * starts a sync, and the screens opened next read the Device database while
 * that sync is in flight. A recorded Expense returns to Home.
 */
async function recordAll(page: Page, phone: string) {
  for (const description of descriptions(phone)) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one record after another, as a User makes them
    await recordExpense(page, {
      amount: "1000",
      category: "Otro",
      description,
    });
    // oxlint-disable-next-line eslint/no-await-in-loop -- as above
    await page.getByRole("link", { name: "Revisión" }).click();
    // oxlint-disable-next-line eslint/no-await-in-loop -- as above
    await page.getByRole("button", { name: "Volver" }).click();
  }
}

test("two phones record Expenses back to back while each syncs the other's, and every record saves and converges", async ({
  browser,
  page,
}) => {
  await enroll(page);
  const code = await issueEnrollmentCode(page, uniquePrefix());
  const other = await newPhone(browser);
  await enroll(other, code);

  await Promise.all([recordAll(page, "A"), recordAll(other, "B")]);

  const every = [...descriptions("A"), ...descriptions("B")];
  for (const phone of [page, other]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one phone, then the other
    await expect(syncRegion(phone)).toContainText("Sincronizado");
    // A phone receives the other's last records at its next sync.
    // oxlint-disable-next-line eslint/no-await-in-loop -- as above
    await expect(async () => {
      await phone.reload();
      for (const description of every)
        // oxlint-disable-next-line eslint/no-await-in-loop -- each row in turn
        await expect(
          expenseList(phone)
            .getByRole("listitem")
            .filter({ hasText: description }),
        ).toHaveCount(1, { timeout: 1_000 });
    }).toPass({ timeout: 45_000 });
  }
});
