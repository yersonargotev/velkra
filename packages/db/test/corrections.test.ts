import { describe, expect, test } from "bun:test";

import {
  createFirstAdministrator,
  createUser,
  designateRegisterDevice,
} from "@velkra/core/access";
import {
  createTransferAccount,
  listCashMovements,
  listExpenses,
  recordCashMovement,
  recordExpense,
  voidCashMovement,
} from "@velkra/core/cash";
import { createProduct, type NewProductInput } from "@velkra/core/catalog";
import { recordCustomer } from "@velkra/core/customers";
import {
  confirmDailyClose,
  type ConfirmDailyCloseInput,
  listDailyCloses,
  openDailyClose,
  reverseCashMovement,
} from "@velkra/core/daily-close";
import type { Actor, Ports } from "@velkra/core/events";
import {
  cancelLayaway,
  changeLayawayProduct,
  convertLayaway,
  layawayState,
  listLayaways,
  openLayaway,
  payLayawayRefund,
  recordInstallment,
  renewLayaway,
} from "@velkra/core/layaways";
import { activityHistory, reviewList } from "@velkra/core/oversight";
import {
  changeSaleProduct,
  type ChangeSaleProductError,
  type ChangeSaleProductInput,
  listSales,
  payRefund,
  recordSale,
  reverseSale,
  serialsSoldTwice,
  standingLines,
} from "@velkra/core/sales";
import { listStock, recordStockCount } from "@velkra/core/stock";

import { businessEvents } from "../src/schema";
import {
  expenseCategoryId,
  fixedClock,
  inMemoryCore,
  sequentialIds,
} from "./support";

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
 * A Store on Device A, the Register Device, at 9:00 in Bogota on 15 December
 * 2026: the Administrator Marta, the Seller Beto, Nequi, a fridge and a
 * blender with known Stock, two serialized TVs counted, and Laura, a
 * Customer with an identity document.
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
      {
        productId: tv,
        counted: 2,
        serials: ["TV-1", "TV-2"],
        notedAt: clock.now(),
      },
    ],
  });
  await designateRegisterDevice(ports, marta, {
    deviceId: "device-a",
    receiptPrefix: "A",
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

/** The cash counted and each account confirmed exactly as expected. */
async function exactly(ports: Ports): Promise<ConfirmDailyCloseInput> {
  const open = await openDailyClose(ports);
  return {
    entryIds: open.entries.map(({ id }) => id),
    counted: open.methods.map(({ method, expected }) => ({
      method: method === "cash" ? "cash" : { transferAccountId: method.id },
      amount: expected,
    })),
    explanation: "",
  };
}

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

/** The net of one source in one payment method of the open close. */
async function openSource(ports: Ports, methodName: string, source: string) {
  const open = await openDailyClose(ports);
  const method = open.methods.find(({ method: m }) =>
    m === "cash" ? methodName === "cash" : m.name === methodName,
  );
  return method?.sources.find((s) => s.source === source)?.amount ?? 0;
}

describe("a Product Change on a Sale", () => {
  test("replaces a line with a dearer product in a Sale of its own, the Customer paying the difference", async () => {
    const s = await store();
    const sold = await sale(s);
    s.clock.set("2026-12-15T16:00:00Z");

    const changed = await changeSaleProduct(s.ports, s.marta, {
      saleId: sold.id,
      line: 0,
      restock: true,
      reason: "  Prefirió un televisor ",
      productId: s.tv,
      quantity: 1,
      unitPrice: 2_000_000,
      serials: ["tv-1"],
      payments: [{ method: s.nequi, amount: 500_000, evidencePhoto: null }],
    });

    if (!changed.ok) throw new Error("The Product Change was refused.");
    expect(changed.sale).toMatchObject({
      customerId: null,
      changeOf: { saleId: sold.id, line: 0, credit: 1_500_000 },
      total: 2_000_000,
      payments: [{ amount: 500_000 }],
      lines: [{ productId: s.tv, quantity: 1, serials: ["TV-1"] }],
      receiptSeq: 2,
      reversals: [],
    });
    const change: unknown = changed.change;
    expect(change).toEqual({
      id: changed.sale.id,
      reason: "Prefirió un televisor",
      lines: [{ line: 0, restocked: true }],
      changedTo: changed.sale.id,
      refund: 0,
      refundPaid: null,
      recordedAt: new Date("2026-12-15T16:00:00Z"),
      recordedBy: s.marta.userId,
      deviceId: "device-a",
    });
    const original = (await listSales(s.ports)).find(
      ({ id }) => id === sold.id,
    );
    expect(original?.reversals).toEqual([changed.change]);
    expect(original && standingLines(original)).toEqual(sold.lines.slice(1));
    expect((await stockOf(s.ports, s.fridge))?.quantity).toBe(3);
    expect(await stockOf(s.ports, s.tv)).toMatchObject({
      quantity: 1,
      serials: ["TV-2"],
    });
    expect(await openSource(s.ports, "cash", "sales")).toBe(1_900_000);
    expect(await openSource(s.ports, "Nequi", "sales")).toBe(500_000);
    expect((await openDailyClose(s.ports)).saleCount).toBe(1);
    const history = await activityHistory(s.ports, s.marta);
    expect(history.ok && history.entries[0]?.correction).toEqual({
      corrects: sold.id,
      reason: "Prefirió un televisor",
    });
  });

  test("owes what the line was paid beyond a cheaper product as a pending Refund until it is paid", async () => {
    const s = await store();
    const sold = await sale(s);

    const changed = await changeSaleProduct(s.ports, s.marta, {
      saleId: sold.id,
      line: 0,
      restock: false,
      reason: "Cambió de idea",
      productId: s.blender,
      quantity: 1,
      unitPrice: 200_000,
      payments: [],
    });

    if (!changed.ok) throw new Error("The Product Change was refused.");
    expect(changed.sale).toMatchObject({
      changeOf: { credit: 200_000 },
      payments: [],
      total: 200_000,
    });
    expect(changed.change).toMatchObject({
      refund: 1_300_000,
      refundPaid: null,
    });
    expect((await stockOf(s.ports, s.fridge))?.quantity).toBe(2);
    const pending = (await reviewList(s.ports)).filter(
      (item) => item.flag.reason === "RefundPending",
    );
    expect(pending).toMatchObject([
      { flag: { amount: 1_300_000 }, sale: { id: sold.id } },
    ]);
    expect((await openDailyClose(s.ports)).pendingRefunds).toEqual({
      count: 1,
      total: 1_300_000,
    });

    const paid = await payRefund(s.ports, s.marta, {
      reversalId: changed.change.id,
      method: "cash",
    });

    expect(paid).toMatchObject({ ok: true, refund: { amount: 1_300_000 } });
    expect(await openSource(s.ports, "cash", "refunds")).toBe(-1_300_000);
    expect(
      (await reviewList(s.ports)).some(
        (item) => item.flag.reason === "RefundPending",
      ),
    ).toBe(false);
  });

  test("refuses what it cannot change, recording nothing", async () => {
    const s = await store();
    const sold = await sale(s);
    await reverseSale(s.ports, s.marta, {
      saleId: sold.id,
      reason: "Defectuosas",
      lines: [{ line: 1, restock: false }],
    });
    const change = async (
      input: Partial<ChangeSaleProductInput>,
      actor: Actor = s.marta,
    ): Promise<ChangeSaleProductError["kind"] | null> => {
      const result = await changeSaleProduct(s.ports, actor, {
        saleId: sold.id,
        line: 0,
        restock: true,
        reason: "Cambio",
        productId: s.blender,
        quantity: 1,
        unitPrice: 200_000,
        payments: [],
        ...input,
      });
      return result.ok ? null : result.error.kind;
    };

    expect(await change({}, s.beto)).toBe("AdministratorOnly");
    expect(await change({ saleId: "unknown" })).toBe("SaleNotFound");
    expect(await change({ line: 2 })).toBe("LineNotFound");
    expect(await change({ line: 1 })).toBe("LineAlreadyReversed");
    expect(await change({ reason: " " })).toBe("ReasonMissing");
    expect(await change({ quantity: 0 })).toBe("QuantityNotWholeNumber");
    expect(await change({ unitPrice: 0 })).toBe("PriceNotPositivePesos");
    expect(await change({ productId: "unknown" })).toBe("ProductNotFound");
    expect(await change({ productId: s.fridge, unitPrice: 1_400_000 })).toBe(
      "SameProduct",
    );
    expect(await change({ productId: s.tv, unitPrice: 2_000_000 })).toBe(
      "SerialRequired",
    );
    expect(
      await change({
        productId: s.tv,
        unitPrice: 2_000_000,
        serials: ["TV-1"],
      }),
    ).toBe("NoPayments");
    expect(
      await change({
        productId: s.tv,
        unitPrice: 2_000_000,
        serials: ["TV-1"],
        payments: [cash(400_000)],
      }),
    ).toBe("PaymentsDoNotMatchDifference");
    expect(await change({ payments: [cash(1)] })).toBe(
      "PaymentsDoNotMatchDifference",
    );
    expect(await listSales(s.ports)).toHaveLength(1);
  });

  test("leaves a Sale from a Layaway to be reversed whole instead", async () => {
    const s = await store();
    const opened = await openLayaway(s.ports, s.beto, {
      customerId: s.laura,
      lines: [{ productId: s.fridge, quantity: 1, heldPrice: 1_500_000 }],
    });
    if (!opened.ok) throw new Error("The Layaway was refused.");
    await recordInstallment(s.ports, s.beto, {
      layawayId: opened.layaway.id,
      payments: [cash(1_500_000)],
    });
    const converted = await convertLayaway(s.ports, s.beto, {
      layawayId: opened.layaway.id,
      lines: [{}],
    });
    if (!converted.ok) throw new Error("The conversion was refused.");

    expect(
      await changeSaleProduct(s.ports, s.marta, {
        saleId: converted.sale.id,
        line: 0,
        restock: true,
        reason: "Cambio",
        productId: s.blender,
        quantity: 1,
        unitPrice: 200_000,
        payments: [],
      }),
    ).toEqual({ ok: false, error: { kind: "LayawaySale" } });
  });

  test("settles a serial sold twice offline with another unit of the same Product", async () => {
    const s = await store();
    const b = await inMemoryCore(s.clock, sequentialIds(2));
    await exchange(s.device, b);
    const sellTv = (ports: Ports, actor: Actor) =>
      recordSale(ports, actor, {
        lines: [
          {
            productId: s.tv,
            quantity: 1,
            unitPrice: 2_000_000,
            serials: ["TV-1"],
          },
        ],
        payments: [cash(2_000_000)],
      });
    const first = await sellTv(s.ports, s.beto);
    s.clock.set("2026-12-15T15:00:00Z");
    const twice = await sellTv(b.ports, { ...s.beto, deviceId: "device-b" });
    if (!first.ok || !twice.ok) throw new Error("A Sale was refused.");
    await exchange(b, s.device);
    expect(serialsSoldTwice(await listSales(s.ports))).toHaveLength(1);

    const change = (serial: string) =>
      changeSaleProduct(s.ports, s.marta, {
        saleId: twice.sale.id,
        line: 0,
        restock: false,
        reason: "Se llevó el otro televisor",
        productId: s.tv,
        quantity: 1,
        unitPrice: 2_000_000,
        serials: [serial],
        payments: [],
      });
    // The first Sale still holds that unit.
    expect(await change("TV-1")).toEqual({
      ok: false,
      error: { kind: "SerialAlreadySold", serial: "TV-1" },
    });
    const changed = await change("TV-2");

    expect(changed).toMatchObject({
      ok: true,
      sale: { lines: [{ serials: ["TV-2"] }], payments: [] },
      change: { refund: 0 },
    });
    expect(serialsSoldTwice(await listSales(s.ports))).toEqual([]);
    expect(
      (await reviewList(s.ports)).some(
        (item) => item.flag.reason === "SerialSoldTwice",
      ),
    ).toBe(false);
  });
});

describe("cancelling a Layaway", () => {
  test("is the Administrator's alone, with a reason, and owes back everything paid", async () => {
    const s = await store();
    const opened = await openLayaway(s.ports, s.beto, {
      customerId: s.laura,
      lines: [{ productId: s.fridge, quantity: 1, heldPrice: 1_500_000 }],
    });
    if (!opened.ok) throw new Error("The Layaway was refused.");
    const layawayId = opened.layaway.id;
    await recordInstallment(s.ports, s.beto, {
      layawayId,
      payments: [cash(500_000)],
    });
    await recordInstallment(s.ports, s.beto, {
      layawayId,
      payments: [{ method: s.nequi, amount: 300_000, evidencePhoto: null }],
    });

    expect(
      await cancelLayaway(s.ports, s.beto, { layawayId, reason: "No volvió" }),
    ).toEqual({ ok: false, error: { kind: "AdministratorOnly" } });
    expect(
      await cancelLayaway(s.ports, s.marta, { layawayId, reason: " " }),
    ).toEqual({ ok: false, error: { kind: "ReasonMissing" } });
    s.clock.set("2026-12-16T14:00:00Z");
    const cancelled = await cancelLayaway(s.ports, s.marta, {
      layawayId,
      reason: " El cliente desistió ",
    });

    if (!cancelled.ok) throw new Error("The cancellation was refused.");
    expect(cancelled.layaway).toMatchObject({
      cancelled: {
        reason: "El cliente desistió",
        at: new Date("2026-12-16T14:00:00Z"),
        by: s.marta.userId,
      },
      paid: 800_000,
      balance: 0,
      pendingRefund: 800_000,
    });
    expect(cancelled.layaway.changes.at(-1)).toMatchObject({
      kind: "cancellation",
      reason: "El cliente desistió",
    });
    expect(layawayState(cancelled.layaway, s.clock.now())).toBe("cancelled");
    expect(
      await recordInstallment(s.ports, s.beto, {
        layawayId,
        payments: [cash(100_000)],
      }),
    ).toEqual({ ok: false, error: { kind: "LayawayCancelled" } });
    expect(
      await changeLayawayProduct(s.ports, s.beto, {
        layawayId,
        lineIndex: 0,
        productId: s.blender,
        quantity: 1,
      }),
    ).toEqual({ ok: false, error: { kind: "LayawayCancelled" } });
    expect(
      await convertLayaway(s.ports, s.beto, { layawayId, lines: [{}] }),
    ).toEqual({ ok: false, error: { kind: "LayawayCancelled" } });
    expect(
      await renewLayaway(s.ports, s.beto, {
        layawayId,
        lines: [{ heldPrice: 1_500_000 }],
      }),
    ).toEqual({ ok: false, error: { kind: "LayawayNotExpired" } });
    expect(
      await cancelLayaway(s.ports, s.marta, { layawayId, reason: "Otra vez" }),
    ).toEqual({ ok: false, error: { kind: "LayawayCancelled" } });
    expect(
      (await reviewList(s.ports)).filter(
        (item) => item.flag.reason === "RefundPending",
      ),
    ).toMatchObject([
      { flag: { amount: 800_000 }, layaway: { id: layawayId } },
    ]);
    expect((await openDailyClose(s.ports)).pendingRefunds).toEqual({
      count: 1,
      total: 800_000,
    });

    const paid = await payLayawayRefund(s.ports, s.marta, {
      layawayId,
      method: s.nequi,
    });

    expect(paid).toMatchObject({
      ok: true,
      layaway: { paid: 0, pendingRefund: 0, balance: 0 },
      refund: { amount: 800_000 },
    });
    expect(await openSource(s.ports, "Nequi", "refunds")).toBe(-800_000);
    expect((await openDailyClose(s.ports)).pendingRefunds.count).toBe(0);
  });

  test("waits for a converted Layaway's Sale to be reversed", async () => {
    const s = await store();
    const opened = await openLayaway(s.ports, s.beto, {
      customerId: s.laura,
      lines: [{ productId: s.fridge, quantity: 1, heldPrice: 1_500_000 }],
    });
    if (!opened.ok) throw new Error("The Layaway was refused.");
    const layawayId = opened.layaway.id;
    await recordInstallment(s.ports, s.beto, {
      layawayId,
      payments: [cash(1_500_000)],
    });
    const converted = await convertLayaway(s.ports, s.beto, {
      layawayId,
      lines: [{}],
    });
    if (!converted.ok) throw new Error("The conversion was refused.");

    expect(
      await cancelLayaway(s.ports, s.marta, { layawayId, reason: "Desistió" }),
    ).toEqual({ ok: false, error: { kind: "LayawayCompleted" } });
    await reverseSale(s.ports, s.marta, {
      saleId: converted.sale.id,
      reason: "Lo devolvió",
      lines: [{ line: 0, restock: true }],
    });
    const cancelled = await cancelLayaway(s.ports, s.marta, {
      layawayId,
      reason: "Desistió",
    });
    expect(cancelled).toMatchObject({
      ok: true,
      layaway: { pendingRefund: 1_500_000 },
    });
    const [listed] = await listLayaways(s.ports);
    expect(listed && layawayState(listed, s.clock.now())).toBe("cancelled");
  });
});

describe("reversing a Cash Movement after its Daily Close", () => {
  test("is the Administrator's, and gives the money back in the next close while the confirmed one stays", async () => {
    const s = await store();
    await sale(s);
    const withdrawal = await recordCashMovement(s.ports, s.marta, {
      kind: "ownerWithdrawal",
      amount: 200_000,
      description: "",
      evidencePhoto: null,
      paidWith: "cash",
    });
    const expense = await recordExpense(s.ports, s.beto, {
      expenseCategoryId: await expenseCategoryId(s.ports, "Transporte"),
      amount: 50_000,
      description: "Taxi",
      paidWith: s.nequi,
    });
    if (!withdrawal.ok || !expense.ok) throw new Error("Not recorded.");
    const withdrawalId = withdrawal.cashMovement.id;
    const expenseId = expense.expense.id;

    expect(
      await reverseCashMovement(s.ports, s.marta, {
        cashMovementId: withdrawalId,
        reason: "Era un préstamo",
      }),
    ).toEqual({ ok: false, error: { kind: "NotClosedYet" } });
    await confirmDailyClose(s.ports, s.marta, await exactly(s.ports));
    const closed = await listDailyCloses(s.ports);
    s.clock.set("2026-12-16T14:00:00Z");

    expect(
      await reverseCashMovement(s.ports, s.beto, {
        cashMovementId: expenseId,
        reason: "Error",
      }),
    ).toEqual({ ok: false, error: { kind: "AdministratorOnly" } });
    expect(
      await reverseCashMovement(s.ports, s.marta, {
        cashMovementId: withdrawalId,
        reason: " ",
      }),
    ).toEqual({ ok: false, error: { kind: "ReasonMissing" } });
    expect(
      await reverseCashMovement(s.ports, s.marta, {
        cashMovementId: withdrawalId,
        reason: " Era un préstamo ",
      }),
    ).toEqual({ ok: true });
    expect(
      await reverseCashMovement(s.ports, s.marta, {
        cashMovementId: expenseId,
        reason: "Lo pagó el cliente",
      }),
    ).toEqual({ ok: true });
    expect(
      await reverseCashMovement(s.ports, s.marta, {
        cashMovementId: expenseId,
        reason: "Otra vez",
      }),
    ).toEqual({ ok: false, error: { kind: "AlreadyReversed" } });

    expect((await listCashMovements(s.ports))[0]?.reversed).toEqual({
      id: expect.any(String),
      reason: "Era un préstamo",
      at: new Date("2026-12-16T14:00:00Z"),
      by: s.marta.userId,
    });
    expect((await listExpenses(s.ports))[0]?.reversed).toMatchObject({
      reason: "Lo pagó el cliente",
    });
    const open = await openDailyClose(s.ports);
    expect(open.entries.map(({ source }) => source)).toEqual([
      "reversals",
      "reversals",
    ]);
    expect(await openSource(s.ports, "cash", "reversals")).toBe(200_000);
    expect(await openSource(s.ports, "Nequi", "reversals")).toBe(50_000);
    expect(open.methods[0]?.expected).toBe(open.openingCash + 200_000);
    expect(await listDailyCloses(s.ports)).toEqual(closed);
    const history = await activityHistory(s.ports, s.marta);
    expect(history.ok && history.entries[0]?.correction).toEqual({
      corrects: expenseId,
      reason: "Lo pagó el cliente",
    });
  });

  test("refuses a voided Cash Movement and one this Device does not know", async () => {
    const s = await store();
    const movement = await recordCashMovement(s.ports, s.marta, {
      kind: "otherIncome",
      amount: 30_000,
      description: "Venta de cartón",
      evidencePhoto: null,
      receivedIn: "cash",
    });
    if (!movement.ok) throw new Error("Not recorded.");
    await voidCashMovement(s.ports, s.marta, {
      cashMovementId: movement.cashMovement.id,
      reason: "Repetido",
    });
    await confirmDailyClose(s.ports, s.marta, await exactly(s.ports));

    expect(
      await reverseCashMovement(s.ports, s.marta, {
        cashMovementId: movement.cashMovement.id,
        reason: "Error",
      }),
    ).toEqual({ ok: false, error: { kind: "AlreadyVoided" } });
    expect(
      await reverseCashMovement(s.ports, s.marta, {
        cashMovementId: "unknown",
        reason: "Error",
      }),
    ).toEqual({ ok: false, error: { kind: "CashMovementNotFound" } });
  });
});
