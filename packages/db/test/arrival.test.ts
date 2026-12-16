import { afterAll, describe, expect, test } from "bun:test";

import { recordExpense } from "@velkra/core/cash";

import { scratchSpace, seller } from "./support";

const scratch = scratchSpace();
afterAll(scratch.cleanUp);

/**
 * Whether a true server arrival time is attainable (#23). Turso Sync has no
 * server hook, but its server applies each push as SQL statements, so a
 * trigger on the Store's database fires there, at the server's clock. The
 * trigger reaches every Device with the schema, so it must do nothing on a
 * Device, whose database alone holds Turso Sync's change log, `turso_cdc`.
 */
const ARRIVALS_TABLE =
  "CREATE TABLE event_arrivals (event_id TEXT PRIMARY KEY, arrived_at INTEGER NOT NULL)";
const STAMP_ARRIVAL = `CREATE TRIGGER stamp_arrival AFTER INSERT ON business_events
  WHEN NOT EXISTS (SELECT 1 FROM sqlite_schema WHERE name = 'turso_cdc')
  BEGIN
    INSERT OR IGNORE INTO event_arrivals
    VALUES (NEW.id, CAST(unixepoch('subsec') * 1000 AS INTEGER));
  END`;

/** Runs a statement on the Store's database itself, as `turso db shell` does. */
async function onStore(url: string, sql: string) {
  const response = await fetch(`${url}/v2/pipeline`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ requests: [{ type: "execute", stmt: { sql } }] }),
  });
  const body = (await response.json()) as { results: { type: string }[] };
  if (body.results[0]?.type !== "ok")
    throw new Error(`The Store refused ${sql}: ${JSON.stringify(body)}`);
}

type Device = Awaited<ReturnType<typeof scratch.device>>;

/** When each Business Event reached the Store, as a Device sees it. */
async function arrivals(device: Device) {
  await device.client.pull();
  const statement = await device.client.prepare(
    "SELECT e.type, a.arrived_at AS arrivedAt FROM business_events e JOIN event_arrivals a ON a.event_id = e.id",
  );
  return (await statement.all()) as { type: string; arrivedAt: number }[];
}

describe("the Store's database stamps when each Business Event reached it", () => {
  test("at the push that delivered it, not when the Device recorded it, and every Device receives the stamp", async () => {
    const url = await scratch.syncServer(scratch.file("store.db"));
    const phone = await scratch.device(url, 1);
    await phone.client.push();
    await onStore(url, ARRIVALS_TABLE);
    await onStore(url, STAMP_ARRIVAL);
    // The trigger now reaches the phone too.
    await phone.client.pull();

    await recordExpense(phone.ports, seller, {
      expenseCategoryId: "starting-transporte",
      amount: 12_000,
      description: "Taxi al banco",
      paidWith: "cash",
    });
    expect(await arrivals(phone)).toEqual([]);
    // A stamp taken when the phone recorded, as an unguarded trigger takes
    // it, would fall before the push.
    await Bun.sleep(1_000);
    const pushStarted = Date.now();
    await phone.client.push();
    const pushEnded = Date.now();

    const other = await scratch.device(url, 2);
    for (const device of [phone, other]) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one Device at a time
      const [arrival, ...rest] = await arrivals(device);
      expect(rest).toEqual([]);
      expect(arrival?.type).toBe("ExpenseRecorded");
      expect(arrival?.arrivedAt).toBeGreaterThanOrEqual(pushStarted);
      expect(arrival?.arrivedAt).toBeLessThanOrEqual(pushEnded);
    }
  });
});
