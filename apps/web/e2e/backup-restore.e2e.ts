/**
 * The restore drill (#22), as README.md#backup-and-restore tells the
 * developer: back up the Store's database, restore it into a separate
 * database, check its Business Events, point an API at it, and enroll a
 * replacement phone, which recovers the Store as it was at the backup.
 */
import { execFileSync } from "node:child_process";
import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";

import { syncUrl } from "./ports";
import {
  enroll,
  expenseList,
  type OwnStore,
  recordExpense,
  repoRoot,
  runDir,
  storeOfItsOwn,
  syncRegion,
  unlockAs,
} from "./support";

/** Names unique to this test run, since every test shares one Store. */
const run = Math.random().toString(36).slice(2, 7);

const stores: OwnStore[] = [];
// The replacement phone keeps syncing every 30 seconds through its Store,
// so it closes before the worker's next test, which shares the browser.
test.afterEach(async () => {
  await Promise.all(stores.splice(0).map((store) => store.stop()));
});

function row(page: Page, description: string) {
  return expenseList(page)
    .getByRole("listitem")
    .filter({ hasText: description });
}

/** `bun run db:backup …`, which fails the test when it exits non-zero. */
function backupCommand(...args: string[]) {
  return execFileSync("bun", ["packages/db/scripts/backup.ts", ...args], {
    cwd: repoRoot,
    encoding: "utf8",
  });
}

/** The Business Event count a `db:backup` summary prints. */
const eventCount = (summary: string) =>
  Number(/Business Events: (\d+)/.exec(summary)?.[1]);

test("a replacement phone recovers the Store from a backup restored into a separate database", async ({
  browser,
  page,
}) => {
  test.setTimeout(120_000);
  await enroll(page);
  await recordExpense(page, {
    amount: "55000",
    category: "Servicios",
    description: `Agua ${run}`,
  });
  await expect(syncRegion(page)).toContainText("Sincronizado");

  // The daily backup.
  const backup = join(runDir, `backup-${run}.db`);
  const backedUp = backupCommand("pull", syncUrl, backup);
  expect(backedUp).toContain("integrity: ok");

  // Recorded after the backup, so lost with the database it came from.
  await recordExpense(page, {
    amount: "4000",
    category: "Otro",
    description: `Hielo ${run}`,
  });
  await expect(syncRegion(page)).toContainText("Sincronizado");

  // The restore: a new, empty database, the backup written into it, and its
  // Business Events checked against the backup. The API switched to it: the
  // run's API serves the other tests meanwhile, so the restored Store's own
  // API stands in for the restarted one, and the replacement phone calls it.
  const restored = await storeOfItsOwn();
  stores.push(restored);
  backupCommand("restore", restored.syncUrl, backup);
  expect(backupCommand("compare", restored.syncUrl, backup)).toContain(
    "holds exactly the backup's tables and Business Events",
  );
  const replacement = await restored.phone(browser);

  await replacement.goto("/");
  await replacement
    .getByLabel("Código de vinculación")
    .fill(restored.bootstrapCode());
  await replacement.getByRole("button", { name: "Vincular" }).click();
  // Users came back with the backup: the Administrator unlocks with her PIN,
  // where an empty Store would ask to create one.
  await expect(
    replacement.getByRole("heading", { name: "¿Quién usa el teléfono?" }),
  ).toBeVisible({ timeout: 20_000 });
  await unlockAs(replacement);
  await expect(syncRegion(replacement)).toContainText("Sincronizado", {
    timeout: 20_000,
  });
  await expect(row(replacement, `Agua ${run}`)).toHaveCount(1);
  await expect(row(replacement, `Hielo ${run}`)).toHaveCount(0);

  // The restored Store takes new records.
  await recordExpense(replacement, {
    amount: "3000",
    category: "Otro",
    description: `Pan ${run}`,
  });
  await expect(syncRegion(replacement)).toContainText("Sincronizado");
  const afterwards = backupCommand(
    "pull",
    restored.syncUrl,
    join(runDir, `after-${run}.db`),
  );
  expect(eventCount(afterwards)).toBe(eventCount(backedUp) + 1);
});
