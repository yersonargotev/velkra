import { Database } from "bun:sqlite";
import { afterAll, describe, expect, test } from "bun:test";

import { listExpenses, recordExpense } from "@velkra/core/cash";

import { backUp, compare, restore, summarize } from "../scripts/backup";
import { scratchSpace, seller } from "./support";

const scratch = scratchSpace();
afterAll(scratch.cleanUp);
const { device, syncServer, file: scratchFile } = scratch;

const expense = (description: string) =>
  ({
    expenseCategoryId: "starting-transporte",
    amount: 12_000,
    description,
    paidWith: "cash",
  }) as const;

/** A Store whose Device recorded and pushed two Expenses. */
async function storeWithExpenses() {
  const url = await syncServer(scratchFile("store.db"));
  const phone = await device(url, 1);
  await recordExpense(phone.ports, seller, expense("Taxi al banco"));
  await recordExpense(phone.ports, seller, expense("Bus a la bodega"));
  await phone.client.push();
  return { url, phone };
}

describe("a backup of the Store's database", () => {
  test("holds every Business Event the Store's Devices synced", async () => {
    const { url } = await storeWithExpenses();

    const summary = await backUp({ url }, scratchFile("backup.db"));

    expect(summary.integrity).toBe("ok");
    expect(summary.events).toBe(2);
    expect(summary.byType).toEqual({ ExpenseRecorded: 2 });
    expect(summary.tables).toEqual(["__drizzle_migrations", "business_events"]);
  });

  test("is the server's database alone, without the sync client's own tables", async () => {
    const { url } = await storeWithExpenses();
    const file = scratchFile("backup.db");
    await backUp({ url }, file);

    using backupDb = new Database(file, { readonly: true });
    const tables = backupDb
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_schema WHERE type = 'table'",
      )
      .all()
      .map((row) => row.name);
    expect(tables).toContain("business_events");
    expect(
      tables.filter((name) => /turso_cdc|__turso_internal/.test(name)),
    ).toEqual([]);
  });

  test("restored into a separate database, serves the same Business Events and takes new ones", async () => {
    const { url } = await storeWithExpenses();
    const backup = scratchFile("backup.db");
    await backUp({ url }, backup);
    const restoredUrl = await syncServer(scratchFile("restored.db"));

    await restore({ url: restoredUrl }, backup);

    expect((await compare({ url: restoredUrl }, backup)).matches).toBe(true);

    const replacement = await device(restoredUrl, 2);
    expect(
      (await listExpenses(replacement.ports)).map((e) => e.description),
    ).toEqual(["Taxi al banco", "Bus a la bodega"]);
    await recordExpense(replacement.ports, seller, expense("Tinto"));
    await replacement.client.push();
    expect(summarize(await copyOf(restoredUrl)).events).toBe(3);
  });

  test("is never restored over a database that holds a Store", async () => {
    const { url } = await storeWithExpenses();
    const backup = scratchFile("backup.db");
    await backUp({ url }, backup);

    const refusal = await restore({ url }, backup).catch((error: unknown) =>
      String(error),
    );
    expect(refusal).toContain("is not empty");
  });

  test("tells a database that lost Business Events from the backup", async () => {
    const { url, phone } = await storeWithExpenses();
    const backup = scratchFile("backup.db");
    await backUp({ url }, backup);
    const emptyStore = await syncServer(scratchFile("empty.db"));

    const result = await compare({ url: emptyStore }, backup);
    expect(result.matches).toBe(false);
    expect(result.database.events).toBe(0);
    await phone.client.close();
  });
});

/** A fresh backup of the database at `url`, as a file. */
async function copyOf(url: string) {
  const file = scratchFile("check.db");
  await backUp({ url }, file);
  return file;
}
