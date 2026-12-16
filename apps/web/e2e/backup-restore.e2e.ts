/**
 * The restore drill (#22), as README.md#backup-and-restore tells the
 * developer: back up the Store's database, restore it into a separate
 * database, check its Business Events, point an API at it, and enroll a
 * replacement phone, which recovers the Store as it was at the backup.
 */
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { createServer } from "node:net";
import { join } from "node:path";

import { type BrowserContext, expect, type Page, test } from "@playwright/test";

import { apiUrl, appUrl, syncUrl } from "./ports";
import {
  bootstrapCode,
  enroll,
  expenseList,
  newPhone,
  recordExpense,
  runDir,
  syncRegion,
  uniquePrefix,
  unlockAs,
} from "./support";

/** Names unique to this test run, since every test shares one Store. */
const run = Math.random().toString(36).slice(2, 7);

const repoRoot = join(import.meta.dirname, "../../..");
const started: ChildProcess[] = [];
const phones: BrowserContext[] = [];
// The replacement phone keeps syncing every 30 seconds through its route to
// this test's API, so it closes before the servers stop, and before the
// worker's next test, which shares the browser.
test.afterEach(async () => {
  await Promise.all(phones.splice(0).map((phone) => phone.close()));
  for (const child of started.splice(0)) child.kill();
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

async function freePort() {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  if (!address || typeof address === "string") throw new Error("No port.");
  return address.port;
}

/** Starts a process and waits until `url` answers. */
async function serve(
  command: string[],
  url: string,
  options: { cwd: string; env?: Record<string, string> },
) {
  const [executable = "", ...args] = command;
  started.push(
    spawn(executable, args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      stdio: "ignore",
    }),
  );
  await expect(async () => {
    await fetch(url);
  }).toPass({ timeout: 15_000 });
  return url;
}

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
  await expect(syncRegion(page)).toContainText("Sincronizado", {
    timeout: 15_000,
  });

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
  await expect(syncRegion(page)).toContainText("Sincronizado", {
    timeout: 15_000,
  });

  // The restore: a new, empty database, the backup written into it, and its
  // Business Events checked against the backup.
  const restoredPort = await freePort();
  const restoredSyncUrl = await serve(
    [
      "bun",
      "packages/db/scripts/tursodb.ts",
      join(runDir, `restored-${run}.db`),
      "--sync-server",
      `127.0.0.1:${restoredPort}`,
    ],
    `http://127.0.0.1:${restoredPort}`,
    { cwd: repoRoot },
  );
  backupCommand("restore", restoredSyncUrl, backup);
  expect(backupCommand("compare", restoredSyncUrl, backup)).toContain(
    "holds exactly the backup's tables and Business Events",
  );

  // The API switched to the restored database. The run's API serves the other
  // tests meanwhile, so a second API on its own access database stands in for
  // the restarted one, and the replacement phone's calls go to it.
  const apiPort = await freePort();
  const accessDatabase = join(runDir, `restored-access-${run}.db`);
  const restoredApiUrl = await serve(
    ["bun", "run", "src/index.ts"],
    `http://localhost:${apiPort}`,
    {
      cwd: join(repoRoot, "apps/server"),
      env: {
        PORT: String(apiPort),
        CORS_ORIGIN: appUrl,
        ACCESS_DATABASE_URL: `file:${accessDatabase}`,
        SYNC_URL: restoredSyncUrl,
      },
    },
  );
  const replacement = await newPhone(browser);
  phones.push(replacement.context());
  await replacement.context().route(`${apiUrl}/**`, async (route) => {
    const response = await route.fetch({
      url: route.request().url().replace(apiUrl, restoredApiUrl),
    });
    await route.fulfill({ response });
  });

  await replacement.goto("/");
  await replacement
    .getByLabel("Código de vinculación")
    .fill(bootstrapCode(uniquePrefix(), accessDatabase));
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
  await expect(syncRegion(replacement)).toContainText("Sincronizado", {
    timeout: 15_000,
  });
  const afterwards = backupCommand(
    "pull",
    restoredSyncUrl,
    join(runDir, `after-${run}.db`),
  );
  expect(eventCount(afterwards)).toBe(eventCount(backedUp) + 1);
});
