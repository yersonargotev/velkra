import { afterAll, describe, expect, test } from "bun:test";

import { recordExpense } from "@velkra/core/cash";

import { stampArrivals } from "../src/arrivals";
import { scratchSpace, seller } from "./support";

const scratch = scratchSpace();
afterAll(scratch.cleanUp);

/**
 * Whether a true server arrival time is attainable (#23). Turso Sync has no
 * server hook, but its server applies each push as SQL statements, so a
 * trigger on the Store's database fires there, at the server's clock. The
 * trigger reaches every Device with the schema, so it must do nothing on a
 * Device, whose database alone holds Turso Sync's change log, `turso_cdc`
 * (src/arrivals.ts).
 */
type Device = Awaited<ReturnType<typeof scratch.device>>;

/** When each Business Event reached the Store, as a Device sees it after a pull. */
async function arrivals(device: Device) {
  await device.client.pull();
  return (await device.ports.events.all()).map(({ type, arrivedAt }) => ({
    type,
    arrivedAt: arrivedAt?.getTime() ?? null,
  }));
}

describe("the Store's database stamps when each Business Event reached it", () => {
  test("at the push that delivered it, not when the Device recorded it, and every Device receives the stamp", async () => {
    const url = await scratch.syncServer(scratch.file("store.db"));
    const phone = await scratch.device(url, 1);
    await phone.client.push();
    await stampArrivals({ url });
    // Stamping again changes nothing.
    await stampArrivals({ url });
    // The trigger now reaches the phone too.
    await phone.client.pull();

    await recordExpense(phone.ports, seller, {
      expenseCategoryId: "starting-transporte",
      amount: 12_000,
      description: "Taxi al banco",
      paidWith: "cash",
    });
    expect(await arrivals(phone)).toEqual([
      { type: "ExpenseRecorded", arrivedAt: null },
    ]);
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
