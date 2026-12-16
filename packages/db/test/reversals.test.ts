import { describe, expect, test } from "bun:test";

import { createFirstAdministrator, createUser } from "@velkra/core/access";
import {
  createTransferAccount,
  deactivateTransferAccount,
} from "@velkra/core/cash";
import { createProduct, type NewProductInput } from "@velkra/core/catalog";
import { recordCustomer } from "@velkra/core/customers";
import { openDailyClose } from "@velkra/core/daily-close";
import type { Actor, Ports } from "@velkra/core/events";
import {
  changeLayawayProduct,
  convertLayaway,
  layawayState,
  listLayaways,
  openLayaway,
  payLayawayRefund,
  recordInstallment,
} from "@velkra/core/layaways";
import {
  activityHistory,
  markReviewed,
  reviewList,
} from "@velkra/core/oversight";
import {
  listPendingDeliveries,
  listSales,
  payRefund,
  recordSale,
  reverseSale,
  type ReverseSaleError,
  serialsSoldTwice,
} from "@velkra/core/sales";
import { listStock, recordStockCount } from "@velkra/core/stock";

import { businessEvents } from "../src/schema";
import { fixedClock, inMemoryCore, sequentialIds } from "./support";

const blank: NewProductInput = {
  name: "",
  brand: "",
  reference: "",
  color: "",
  categoryId: null,
  attributes: [],
  photo: null,
  serialized: null,
  referencePrice: null,
};

type Device = Awaited<ReturnType<typeof inMemoryCore>>;

/**
 * A Store at 9:00 in Bogota on 15 December 2026: the Administrator Marta,
 * the Seller Beto, Nequi, a fridge and a blender with known Stock, a
 * serialized TV, and Laura, a Customer with an identity document.
 */
async function store() {
  const clock = fixedClock("2026-12-15T14:00:00Z");
  const device = await inMemoryCore(clock, sequentialIds(1));
  const { ports } = device;
  const created = await createFirstAdministrator(ports, "device-a", {
    name: "Marta",
    pin: "4821",
  });
  if (!created.ok) throw new Error("No Administrator.");
  const marta: Actor = {
    userId: created.user.id,
    role: "administrator",
    deviceId: "device-a",
  };
  const seller = await createUser(ports, marta, {
    name: "Beto",
    role: "seller",
    pin: "2580",
  });
  if (!seller.ok) throw new Error("No Seller.");
  const beto: Actor = {
    userId: seller.user.id,
    role: "seller",
    deviceId: "device-a",
  };
  const product = async (
    name: string,
    referencePrice: number,
    serialized = false,
  ) => {
    const made = await createProduct(ports, marta, {
      ...blank,
      name,
      referencePrice,
      serialized,
    });
    if (!made.ok) throw new Error("No Product.");
    return made.product.id;
  };
  const nequi = await createTransferAccount(ports, marta, { name: "Nequi" });
  if (!nequi.ok) throw new Error("No Nequi.");
  const laura = await recordCustomer(ports, beto, {
    name: "Laura Gómez",
    phone: "3001234567",
    address: "",
    identityDocument: "1020304050",
    dataConsent: true,
  });
  if (!laura.ok) throw new Error("No Customer.");
  const fridge = await product("Nevera Haceb 260 L", 1_500_000);
  const blender = await product("Licuadora Oster", 200_000);
  const tv = await product("Televisor LG 50", 2_000_000, true);
  await recordStockCount(ports, marta, {
    lines: [
      { productId: fridge, counted: 3, serials: [], notedAt: clock.now() },
      { productId: blender, counted: 5, serials: [], notedAt: clock.now() },
    ],
  });
  return {
    device,
    ports,
    clock,
    marta,
    beto,
    nequi: { transferAccountId: nequi.item.id },
    fridge,
    blender,
    tv,
    laura: laura.customer.id,
  };
}

type Store = Awaited<ReturnType<typeof store>>;

function cash(amount: number) {
  return { method: "cash", amount, evidencePhoto: null } as const;
}

/** Beto sells a fridge and two blenders for $ 1.900.000 in cash. */
async function sale(s: Store) {
  const sold = await recordSale(s.ports, s.beto, {
    lines: [
      { productId: s.fridge, quantity: 1, unitPrice: 1_500_000 },
      { productId: s.blender, quantity: 2, unitPrice: 200_000 },
    ],
    payments: [cash(1_900_000)],
  });
  if (!sold.ok) throw new Error("The Sale was refused.");
  return sold.sale;
}

async function stockOf(ports: Ports, productId: string) {
  return (await listStock(ports)).find((s) => s.productId === productId);
}

/** Laura's Layaway of a fridge, paid in full and converted into a Sale. */
async function convertedLayaway(s: Store) {
  const opened = await openLayaway(s.ports, s.beto, {
    customerId: s.laura,
    lines: [{ productId: s.fridge, quantity: 1, heldPrice: 1_500_000 }],
  });
  if (!opened.ok) throw new Error("The Layaway was refused.");
  for (const amount of [500_000, 1_000_000])
    // oxlint-disable-next-line eslint/no-await-in-loop -- Installments in order
    await recordInstallment(s.ports, s.beto, {
      layawayId: opened.layaway.id,
      payments: [cash(amount)],
    });
  const converted = await convertLayaway(s.ports, s.beto, {
    layawayId: opened.layaway.id,
    lines: [{}],
  });
  if (!converted.ok) throw new Error("The conversion was refused.");
  return converted;
}

describe("a Sale Reversal", () => {
  test("reverses a whole Sale with a reason, linked to it, the Sale kept as recorded", async () => {
    const s = await store();
    const sold = await sale(s);
    s.clock.set("2026-12-15T16:00:00Z");

    const reversed = await reverseSale(s.ports, s.marta, {
      saleId: sold.id,
      reason: "  El cliente se arrepintió ",
      lines: [
        { line: 0, restock: true },
        { line: 1, restock: true },
      ],
    });

    if (!reversed.ok) throw new Error("The Sale Reversal was refused.");
    expect(reversed.reversal).toMatchObject({
      id: expect.any(String),
      reason: "El cliente se arrepintió",
      lines: [
        { line: 0, restocked: true },
        { line: 1, restocked: true },
      ],
      refund: 1_900_000,
      refundPaid: null,
      recordedAt: new Date("2026-12-15T16:00:00Z"),
      recordedBy: s.marta.userId,
      deviceId: "device-a",
    });
    const [listed] = await listSales(s.ports);
    expect(listed).toEqual({ ...sold, reversals: [reversed.reversal] });
    const history = await activityHistory(s.ports, s.marta);
    expect(history.ok && history.entries[0]?.correction).toEqual({
      corrects: sold.id,
      reason: "El cliente se arrepintió",
    });
  });

  test("reverses some Sale Lines, each line once, owing what they were paid", async () => {
    const s = await store();
    const sold = await sale(s);

    const first = await reverseSale(s.ports, s.marta, {
      saleId: sold.id,
      reason: "Licuadoras defectuosas",
      lines: [{ line: 1, restock: false }],
    });
    expect(first).toMatchObject({ ok: true, reversal: { refund: 400_000 } });
    expect(
      await reverseSale(s.ports, s.marta, {
        saleId: sold.id,
        reason: "Otra vez",
        lines: [{ line: 1, restock: false }],
      }),
    ).toEqual({ ok: false, error: { kind: "LineAlreadyReversed" } });
    const second = await reverseSale(s.ports, s.marta, {
      saleId: sold.id,
      reason: "También la nevera",
      lines: [{ line: 0, restock: true }],
    });
    expect(
      second.ok && second.sale.reversals.map((r) => Number(r.refund)),
    ).toEqual([400_000, 1_500_000]);
  });

  test("refuses what it cannot reverse, recording nothing", async () => {
    const s = await store();
    const sold = await sale(s);
    const reverse = async (
      input: Partial<Parameters<typeof reverseSale>[2]>,
      actor: Actor = s.marta,
    ): Promise<ReverseSaleError["kind"] | null> => {
      const result = await reverseSale(s.ports, actor, {
        saleId: sold.id,
        reason: "Error",
        lines: [{ line: 0, restock: true }],
        ...input,
      });
      return result.ok ? null : result.error.kind;
    };

    expect(await reverse({}, s.beto)).toBe("AdministratorOnly");
    expect(await reverse({ saleId: "unknown" })).toBe("SaleNotFound");
    expect(await reverse({ reason: "  " })).toBe("ReasonMissing");
    expect(await reverse({ lines: [] })).toBe("NoLines");
    expect(await reverse({ lines: [{ line: 2, restock: true }] })).toBe(
      "LineNotFound",
    );
    expect(
      await reverse({
        lines: [
          { line: 0, restock: true },
          { line: 0, restock: false },
        ],
      }),
    ).toBe("LineRepeated");
    expect((await listSales(s.ports))[0]?.reversals).toEqual([]);
  });

  test("returns units to Stock only when they came back sellable", async () => {
    const s = await store();
    const sold = await sale(s);
    expect((await stockOf(s.ports, s.fridge))?.quantity).toBe(2);
    expect((await stockOf(s.ports, s.blender))?.quantity).toBe(3);

    await reverseSale(s.ports, s.marta, {
      saleId: sold.id,
      reason: "Devuelto",
      lines: [
        { line: 0, restock: true },
        { line: 1, restock: false },
      ],
    });

    expect((await stockOf(s.ports, s.fridge))?.quantity).toBe(3);
    expect((await stockOf(s.ports, s.blender))?.quantity).toBe(3);
  });

  test("returns a sellable unit's serial to Stock, to be sold again", async () => {
    const s = await store();
    const first = await recordSale(s.ports, s.beto, {
      lines: [
        {
          productId: s.tv,
          quantity: 1,
          unitPrice: 2_000_000,
          serials: ["TV50-0091"],
        },
      ],
      payments: [cash(2_000_000)],
    });
    if (!first.ok) throw new Error("The Sale was refused.");
    const again = () =>
      recordSale(s.ports, s.beto, {
        lines: [
          {
            productId: s.tv,
            quantity: 1,
            unitPrice: 2_000_000,
            serials: ["TV50-0091"],
          },
        ],
        payments: [cash(2_000_000)],
      });
    expect(await again()).toEqual({
      ok: false,
      error: { kind: "SerialAlreadySold", serial: "TV50-0091" },
    });

    await reverseSale(s.ports, s.marta, {
      saleId: first.sale.id,
      reason: "Garantía",
      lines: [{ line: 0, restock: true }],
    });

    expect((await stockOf(s.ports, s.tv))?.serials).toEqual(["TV50-0091"]);
    expect((await again()).ok).toBe(true);
  });

  test("settles a serial sold twice offline", async () => {
    const s = await store();
    const b = await inMemoryCore(s.clock, sequentialIds(2));
    await exchange(s.device, b);
    const sellOn = (ports: Ports, deviceId: string) =>
      recordSale(
        ports,
        { ...s.beto, deviceId },
        {
          lines: [
            {
              productId: s.tv,
              quantity: 1,
              unitPrice: 2_000_000,
              serials: ["TV50-0777"],
            },
          ],
          payments: [cash(2_000_000)],
        },
      );
    await sellOn(s.ports, "device-a");
    s.clock.set("2026-12-15T15:00:00Z");
    const later = await sellOn(b.ports, "device-b");
    if (!later.ok) throw new Error("The Sale was refused.");
    await exchange(b, s.device);
    expect(serialsSoldTwice(await listSales(s.ports))).toHaveLength(1);

    await reverseSale(s.ports, s.marta, {
      saleId: later.sale.id,
      reason: "Serial vendido dos veces",
      lines: [{ line: 0, restock: false }],
    });

    expect(serialsSoldTwice(await listSales(s.ports))).toEqual([]);
  });

  test("counts a line two Devices reversed offline once", async () => {
    const s = await store();
    const sold = await sale(s);
    const b = await inMemoryCore(s.clock, sequentialIds(2));
    await exchange(s.device, b);
    const reverseOn = (ports: Ports, deviceId: string) =>
      reverseSale(
        ports,
        { ...s.marta, deviceId },
        {
          saleId: sold.id,
          reason: "Devuelto",
          lines: [{ line: 0, restock: true }],
        },
      );

    await reverseOn(s.ports, "device-a");
    s.clock.set("2026-12-15T15:00:00Z");
    await reverseOn(b.ports, "device-b");
    await exchange(b, s.device);

    const [listed] = await listSales(s.ports);
    expect(listed?.reversals).toHaveLength(1);
    expect((await stockOf(s.ports, s.fridge))?.quantity).toBe(3);
    expect((await openDailyClose(s.ports)).pendingRefunds).toEqual({
      count: 1,
      total: 1_500_000,
    });
  });

  test("settles a Pending Delivery not yet handed over", async () => {
    const s = await store();
    const sold = await recordSale(s.ports, s.beto, {
      customerId: s.laura,
      lines: [
        {
          productId: s.fridge,
          quantity: 1,
          unitPrice: 1_500_000,
          pendingDelivery: true,
        },
      ],
      payments: [cash(1_500_000)],
    });
    if (!sold.ok) throw new Error("The Sale was refused.");
    expect(await listPendingDeliveries(s.ports)).toHaveLength(1);

    await reverseSale(s.ports, s.marta, {
      saleId: sold.sale.id,
      reason: "No lo quiso",
      lines: [{ line: 0, restock: true }],
    });

    expect(await listPendingDeliveries(s.ports)).toEqual([]);
  });

  test("of a Sale from a Layaway returns the Layaway to Paid in full, its Installments intact", async () => {
    const s = await store();
    const converted = await convertedLayaway(s);
    s.clock.set("2026-12-15T17:00:00Z");

    const reversed = await reverseSale(s.ports, s.marta, {
      saleId: converted.sale.id,
      reason: "Se convirtió por error",
      lines: [{ line: 0, restock: true }],
    });

    expect(reversed).toMatchObject({ ok: true, reversal: { refund: 0 } });
    const [layaway] = await listLayaways(s.ports);
    if (!layaway) throw new Error("No Layaway.");
    expect(layaway).toMatchObject({
      saleId: null,
      paid: 1_500_000,
      balance: 0,
      pendingRefund: 0,
    });
    expect(layaway.installments.map(({ amount }) => Number(amount))).toEqual([
      500_000, 1_000_000,
    ]);
    expect(layaway.changes).toEqual([
      {
        kind: "saleReversed",
        id: reversed.ok ? reversed.reversal.id : "",
        recordedAt: new Date("2026-12-15T17:00:00Z"),
        recordedBy: s.marta.userId,
        saleId: converted.sale.id,
        reason: "Se convirtió por error",
      },
    ]);
    expect(layawayState(layaway, s.clock.now())).toBe("paidInFull");
    expect((await openDailyClose(s.ports)).pendingRefunds.count).toBe(0);
    const again = await convertLayaway(s.ports, s.beto, {
      layawayId: layaway.id,
      lines: [{}],
    });
    expect(again.ok && again.layaway.saleId).toBe(
      again.ok ? again.sale.id : "",
    );
  });

  test("of a Sale from a Layaway takes the whole Sale", async () => {
    const s = await store();
    const opened = await openLayaway(s.ports, s.beto, {
      customerId: s.laura,
      lines: [
        { productId: s.fridge, quantity: 1, heldPrice: 1_500_000 },
        { productId: s.blender, quantity: 1, heldPrice: 200_000 },
      ],
    });
    if (!opened.ok) throw new Error("The Layaway was refused.");
    await recordInstallment(s.ports, s.beto, {
      layawayId: opened.layaway.id,
      payments: [cash(1_700_000)],
    });
    const converted = await convertLayaway(s.ports, s.beto, {
      layawayId: opened.layaway.id,
      lines: [{}, {}],
    });
    if (!converted.ok) throw new Error("The conversion was refused.");

    expect(
      await reverseSale(s.ports, s.marta, {
        saleId: converted.sale.id,
        reason: "Error",
        lines: [{ line: 0, restock: true }],
      }),
    ).toEqual({ ok: false, error: { kind: "LayawaySaleReversedWhole" } });
  });
});

describe("a Refund", () => {
  test("stays pending until the Administrator records it paid, from any payment method", async () => {
    const s = await store();
    const sold = await sale(s);
    const reversed = await reverseSale(s.ports, s.marta, {
      saleId: sold.id,
      reason: "Devuelto",
      lines: [{ line: 1, restock: true }],
    });
    if (!reversed.ok) throw new Error("The Sale Reversal was refused.");
    const reversalId = reversed.reversal.id;
    s.clock.set("2026-12-15T18:00:00Z");

    expect(
      await payRefund(s.ports, s.beto, { reversalId, method: "cash" }),
    ).toEqual({ ok: false, error: { kind: "AdministratorOnly" } });
    expect(
      await payRefund(s.ports, s.marta, {
        reversalId: sold.id,
        method: "cash",
      }),
    ).toEqual({ ok: false, error: { kind: "RefundNotFound" } });
    const paid = await payRefund(s.ports, s.marta, {
      reversalId,
      method: s.nequi,
    });

    expect(paid).toMatchObject({
      ok: true,
      refund: {
        id: expect.any(String),
        owedBy: reversalId,
        method: { id: s.nequi.transferAccountId, name: "Nequi" },
        amount: 400_000,
        recordedAt: new Date("2026-12-15T18:00:00Z"),
        recordedBy: s.marta.userId,
        deviceId: "device-a",
      },
    });
    const [listed] = await listSales(s.ports);
    expect(listed?.reversals[0]?.refundPaid).toEqual(
      paid.ok ? paid.refund : null,
    );
    expect(
      await payRefund(s.ports, s.marta, { reversalId, method: "cash" }),
    ).toEqual({ ok: false, error: { kind: "RefundAlreadyPaid" } });
  });

  test("paid on two Devices offline leaves the Register twice and is flagged", async () => {
    const s = await store();
    const sold = await sale(s);
    const reversed = await reverseSale(s.ports, s.marta, {
      saleId: sold.id,
      reason: "Devuelto",
      lines: [{ line: 1, restock: true }],
    });
    if (!reversed.ok) throw new Error("The Sale Reversal was refused.");
    const b = await inMemoryCore(s.clock, sequentialIds(2));
    await exchange(s.device, b);
    const reversalId = reversed.reversal.id;

    await payRefund(s.ports, s.marta, { reversalId, method: "cash" });
    s.clock.set("2026-12-15T15:00:00Z");
    const again = await payRefund(
      b.ports,
      { ...s.marta, deviceId: "device-b" },
      {
        reversalId,
        method: "cash",
      },
    );
    await exchange(b, s.device);

    const cashSources = (await openDailyClose(s.ports)).methods[0]?.sources;
    expect(cashSources).toContainEqual({ source: "refunds", amount: -800_000 });
    const twice = (await reviewList(s.ports)).filter(
      ({ flag }) => flag.reason === "RefundPaidTwice",
    );
    expect(twice).toMatchObject([
      {
        flag: { reason: "RefundPaidTwice", amount: 400_000 },
        record: { eventId: again.ok ? again.refund.id : "" },
        sale: { id: sold.id },
      },
    ]);
  });

  test("is paid only from cash or an active Transfer Account", async () => {
    const s = await store();
    const sold = await sale(s);
    const reversed = await reverseSale(s.ports, s.marta, {
      saleId: sold.id,
      reason: "Devuelto",
      lines: [{ line: 1, restock: true }],
    });
    if (!reversed.ok) throw new Error("The Sale Reversal was refused.");
    await deactivateTransferAccount(s.ports, s.marta, {
      id: s.nequi.transferAccountId,
    });

    expect(
      await payRefund(s.ports, s.marta, {
        reversalId: reversed.reversal.id,
        method: s.nequi,
      }),
    ).toEqual({ ok: false, error: { kind: "TransferAccountUnavailable" } });
  });

  test("is flagged in the Review List while pending, and leaves it once paid", async () => {
    const s = await store();
    const sold = await sale(s);
    const reversed = await reverseSale(s.ports, s.marta, {
      saleId: sold.id,
      reason: "Devuelto",
      lines: [{ line: 0, restock: true }],
    });
    if (!reversed.ok) throw new Error("The Sale Reversal was refused.");

    const item = (await reviewList(s.ports)).find(
      ({ flag }) => flag.reason === "RefundPending",
    );
    expect(item).toMatchObject({
      flag: { reason: "RefundPending", amount: 1_500_000 },
      record: { eventId: reversed.reversal.id, type: "SaleReversed" },
      sale: { id: sold.id },
      layaway: null,
      reviewed: null,
    });
    expect(
      await markReviewed(s.ports, s.marta, { itemId: item?.id ?? "" }),
    ).toEqual({ ok: false, error: { kind: "PayRefundInstead" } });

    await payRefund(s.ports, s.marta, {
      reversalId: reversed.reversal.id,
      method: "cash",
    });

    expect(
      (await reviewList(s.ports)).filter(
        ({ flag }) => flag.reason === "RefundPending",
      ),
    ).toEqual([]);
  });

  test("shows as information in the Daily Close while pending, and per payment method once paid", async () => {
    const s = await store();
    const sold = await sale(s);
    const reversed = await reverseSale(s.ports, s.marta, {
      saleId: sold.id,
      reason: "Devuelto",
      lines: [{ line: 1, restock: true }],
    });
    if (!reversed.ok) throw new Error("The Sale Reversal was refused.");
    const byMethod = async () =>
      (await openDailyClose(s.ports)).methods.map(
        ({ method, sources, expected }) => ({
          method: method === "cash" ? "cash" : method.name,
          sources,
          expected,
        }),
      );

    expect((await openDailyClose(s.ports)).pendingRefunds).toEqual({
      count: 1,
      total: 400_000,
    });
    expect(await byMethod()).toEqual([
      {
        method: "cash",
        sources: [{ source: "sales", amount: 1_900_000 }],
        expected: 1_900_000,
      },
      { method: "Nequi", sources: [], expected: 0 },
    ]);

    await payRefund(s.ports, s.marta, {
      reversalId: reversed.reversal.id,
      method: "cash",
    });

    const open = await openDailyClose(s.ports);
    expect(open.pendingRefunds).toEqual({ count: 0, total: 0 });
    expect(await byMethod()).toEqual([
      {
        method: "cash",
        sources: [
          { source: "sales", amount: 1_900_000 },
          { source: "refunds", amount: -400_000 },
        ],
        expected: 1_500_000,
      },
      { method: "Nequi", sources: [], expected: 0 },
    ]);
    expect(open.saleCount).toBe(1);
  });

  test("hands back what a Layaway was paid beyond its total", async () => {
    const s = await store();
    const opened = await openLayaway(s.ports, s.beto, {
      customerId: s.laura,
      lines: [{ productId: s.fridge, quantity: 1, heldPrice: 1_500_000 }],
    });
    if (!opened.ok) throw new Error("The Layaway was refused.");
    const layawayId = opened.layaway.id;
    await recordInstallment(s.ports, s.beto, {
      layawayId,
      payments: [cash(600_000)],
    });
    await changeLayawayProduct(s.ports, s.beto, {
      layawayId,
      lineIndex: 0,
      productId: s.blender,
      quantity: 1,
    });
    expect(
      (await reviewList(s.ports)).find(
        ({ flag }) => flag.reason === "RefundPending",
      ),
    ).toMatchObject({ flag: { reason: "RefundPending", amount: 400_000 } });

    expect(
      await payLayawayRefund(s.ports, s.beto, { layawayId, method: "cash" }),
    ).toEqual({ ok: false, error: { kind: "AdministratorOnly" } });
    s.clock.set("2026-12-15T18:00:00Z");
    const paid = await payLayawayRefund(s.ports, s.marta, {
      layawayId,
      method: "cash",
    });

    if (!paid.ok) throw new Error("The Refund was refused.");
    expect(paid.layaway).toMatchObject({
      paid: 200_000,
      balance: 0,
      pendingRefund: 0,
      refunds: [{ owedBy: layawayId, amount: 400_000, method: "cash" }],
    });
    expect(
      await payLayawayRefund(s.ports, s.marta, { layawayId, method: "cash" }),
    ).toEqual({ ok: false, error: { kind: "NoRefundPending" } });
    expect(
      (await reviewList(s.ports)).filter(
        ({ flag }) => flag.reason === "RefundPending",
      ),
    ).toEqual([]);
    const open = await openDailyClose(s.ports);
    expect(open.methods[0]?.sources).toEqual([
      { source: "installments", amount: 600_000 },
      { source: "refunds", amount: -400_000 },
    ]);
    // A later change to a dearer product owes the difference again.
    const changed = await changeLayawayProduct(s.ports, s.beto, {
      layawayId,
      lineIndex: 0,
      productId: s.fridge,
      quantity: 1,
    });
    expect(changed).toMatchObject({
      ok: true,
      layaway: { balance: 1_300_000 },
    });
  });
});

/** One direction of a sync: `to` receives the Business Events it lacks. */
async function exchange(from: Device, to: Device) {
  const have = new Set(
    (await to.db.select().from(businessEvents)).map((row) => row.id),
  );
  const missing = (await from.db.select().from(businessEvents)).filter(
    (row) => !have.has(row.id),
  );
  if (missing.length > 0) await to.db.insert(businessEvents).values(missing);
}
