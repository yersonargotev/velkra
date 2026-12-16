import { describe, expect, test } from "bun:test";

import { createTransferAccount } from "@velkra/core/cash";
import { createProduct } from "@velkra/core/catalog";
import { openDailyClose } from "@velkra/core/daily-close";
import {
  applySupplierAdvance,
  completePurchaseCosts,
  listPayables,
  listSupplierAdvances,
  listSupplierPayments,
  payablesOverview,
  recordPurchase,
  recordPurchaseWithoutCosts,
  recordSupplier,
  recordSupplierPayment,
  type SupplierPaymentInput,
} from "@velkra/core/purchasing";

import { administrator, fixedClock, inMemoryCore, seller } from "./support";

/**
 * A Store at 9:00 in Bogota with a Nequi account, the Supplier Andina, and a
 * Purchase from it of two fridges at $ 1.000.000, due 2027-01-15.
 */
async function store() {
  const clock = fixedClock("2026-12-15T14:00:00Z");
  const { ports } = await inMemoryCore(clock);
  const nequi = await createTransferAccount(ports, administrator, {
    name: "Nequi",
  });
  if (!nequi.ok) throw new Error("No account.");
  const supplier = async (name: string) => {
    const recorded = await recordSupplier(ports, administrator, {
      name,
      phone: "3105551234",
      nit: "",
      notes: "",
    });
    if (!recorded.ok) throw new Error("No Supplier.");
    return recorded.supplier.id;
  };
  const andina = await supplier("Distribuidora Andina");
  const fridge = await createProduct(ports, administrator, {
    name: "Nevera Haceb 260 L",
    brand: "",
    reference: "",
    color: "",
    categoryId: null,
    attributes: [],
    photo: null,
    serialized: null,
    referencePrice: 1_500_000,
  });
  if (!fridge.ok) throw new Error("No Product.");
  const purchase = async (
    supplierId: string,
    quantity: number,
    dueDate: string | null = null,
  ) => {
    const recorded = await recordPurchase(ports, administrator, {
      supplierId,
      dueDate,
      lines: [
        {
          product: { id: fridge.product.id },
          quantity,
          unitCost: 1_000_000,
        },
      ],
    });
    if (!recorded.ok) throw new Error("No Purchase.");
    return recorded.purchase.id;
  };
  const payableId = await purchase(andina, 2, "2027-01-15");
  return {
    ports,
    clock,
    andina,
    payableId,
    nequi: { transferAccountId: nequi.item.id },
    supplier,
    purchase,
  };
}

type Store = Awaited<ReturnType<typeof store>>;

/** A payment of `amount` toward Andina's Purchase, in cash from the Register. */
function cashPayment(
  { andina, payableId }: Store,
  amount: number,
): SupplierPaymentInput {
  return {
    supplierId: andina,
    payableId,
    amount,
    source: { kind: "register", method: "cash" },
  };
}

describe("a Supplier Payment", () => {
  test("lowers its one Payable's balance", async () => {
    const s = await store();

    s.clock.set("2026-12-16T15:00:00Z");
    const result = await recordSupplierPayment(
      s.ports,
      administrator,
      cashPayment(s, 500_000),
    );

    expect(result).toMatchObject({
      ok: true,
      payment: {
        supplierId: s.andina,
        payableId: s.payableId,
        amount: 500_000,
        applied: 500_000,
        advance: 0,
        source: { kind: "register", method: "cash" },
        recordedBy: administrator.userId,
        recordedAt: new Date("2026-12-16T15:00:00Z"),
      },
    });
    expect(await listPayables(s.ports)).toMatchObject([
      {
        purchaseId: s.payableId,
        amount: 2_000_000,
        paid: 500_000,
        balance: 1_500_000,
        payments: [
          {
            amount: 500_000,
            at: new Date("2026-12-16T15:00:00Z"),
            by: administrator.userId,
            source: { kind: "register", method: "cash" },
          },
        ],
      },
    ]);
  });

  test("is recorded by the Administrator alone", async () => {
    const s = await store();

    expect(
      await recordSupplierPayment(s.ports, seller, cashPayment(s, 500_000)),
    ).toEqual({ ok: false, error: { kind: "AdministratorOnly" } });
    expect(await listSupplierPayments(s.ports)).toEqual([]);
  });

  test("refuses an amount that is not whole pesos above zero, or a Payable already paid", async () => {
    const s = await store();

    const refused = await Promise.all(
      [0, -5, 1.5].map((amount) =>
        recordSupplierPayment(s.ports, administrator, cashPayment(s, amount)),
      ),
    );
    for (const result of refused)
      expect(result).toEqual({
        ok: false,
        error: { kind: "AmountNotPositivePesos" },
      });
    await recordSupplierPayment(
      s.ports,
      administrator,
      cashPayment(s, 2_000_000),
    );
    expect(
      await recordSupplierPayment(s.ports, administrator, cashPayment(s, 1)),
    ).toEqual({ ok: false, error: { kind: "PayableSettled" } });
  });

  test("settles only a Payable of its Supplier", async () => {
    const s = await store();
    const other = await s.supplier("Muebles Roma");

    expect(
      await recordSupplierPayment(s.ports, administrator, {
        ...cashPayment(s, 100_000),
        supplierId: other,
      }),
    ).toEqual({ ok: false, error: { kind: "PayableNotFound" } });
    expect(
      await recordSupplierPayment(s.ports, administrator, {
        ...cashPayment(s, 100_000),
        supplierId: "nobody",
      }),
    ).toEqual({ ok: false, error: { kind: "SupplierNotFound" } });
  });

  test("waits for a Purchase pending costs to have its Payable", async () => {
    const s = await store();
    const purchase = await recordPurchaseWithoutCosts(s.ports, seller, {
      supplierId: s.andina,
      lines: [
        { product: { name: "Sofá Roma", serialized: false }, quantity: 1 },
      ],
    });
    if (!purchase.ok) throw new Error("No receipt.");
    const pending = {
      ...cashPayment(s, 100_000),
      payableId: purchase.purchase.id,
    };

    expect(
      await recordSupplierPayment(s.ports, administrator, pending),
    ).toEqual({ ok: false, error: { kind: "PayableNotFound" } });
    const [line] = purchase.purchase.lines;
    await completePurchaseCosts(s.ports, administrator, {
      purchaseId: purchase.purchase.id,
      dueDate: null,
      lines: [{ productId: line?.productId ?? "", unitCost: 700_000 }],
    });
    expect(
      await recordSupplierPayment(s.ports, administrator, pending),
    ).toMatchObject({ ok: true, payment: { applied: 100_000 } });
  });

  test("never takes a Payable below zero: what it pays beyond the balance becomes a Supplier Advance", async () => {
    const s = await store();

    const result = await recordSupplierPayment(
      s.ports,
      administrator,
      cashPayment(s, 2_300_000),
    );

    expect(result).toMatchObject({
      ok: true,
      payment: { amount: 2_300_000, applied: 2_000_000, advance: 300_000 },
    });
    expect(await listPayables(s.ports)).toMatchObject([
      { paid: 2_000_000, balance: 0 },
    ]);
    expect(await listSupplierAdvances(s.ports)).toMatchObject([
      { supplierId: s.andina, held: 300_000 },
    ]);
  });
});

describe("a Supplier Payment's money", () => {
  test("from the Register leaves the payment method it names in the Daily Close", async () => {
    const s = await store();

    await recordSupplierPayment(
      s.ports,
      administrator,
      cashPayment(s, 400_000),
    );
    await recordSupplierPayment(s.ports, administrator, {
      ...cashPayment(s, 250_000),
      source: { kind: "register", method: s.nequi },
    });

    const open = await openDailyClose(s.ports);
    const cash = open.methods.find(({ method }) => method === "cash");
    const nequi = open.methods.find(({ method }) => method !== "cash");
    expect(cash).toMatchObject({
      sources: [{ source: "supplierPayments", amount: -400_000 }],
      expected: -400_000,
    });
    expect(nequi).toMatchObject({
      method: { name: "Nequi" },
      sources: [{ source: "supplierPayments", amount: -250_000 }],
      expected: -250_000,
    });
    expect(open.entries).toHaveLength(2);
  });

  test("paid outside the Register records who paid and stays out of the Daily Close", async () => {
    const s = await store();

    const result = await recordSupplierPayment(s.ports, administrator, {
      ...cashPayment(s, 700_000),
      source: { kind: "outside", paidBy: " Marta, desde su cuenta " },
    });

    expect(result).toMatchObject({
      ok: true,
      payment: {
        applied: 700_000,
        source: { kind: "outside", paidBy: "Marta, desde su cuenta" },
      },
    });
    expect(await listPayables(s.ports)).toMatchObject([{ balance: 1_300_000 }]);
    expect((await openDailyClose(s.ports)).entries).toEqual([]);
    expect(
      await recordSupplierPayment(s.ports, administrator, {
        ...cashPayment(s, 1),
        source: { kind: "outside", paidBy: "  " },
      }),
    ).toEqual({ ok: false, error: { kind: "PaidByMissing" } });
  });

  test("leaves only from cash or an active Transfer Account", async () => {
    const s = await store();

    expect(
      await recordSupplierPayment(s.ports, administrator, {
        ...cashPayment(s, 1),
        source: { kind: "register", method: { transferAccountId: "gone" } },
      }),
    ).toEqual({ ok: false, error: { kind: "TransferAccountUnavailable" } });
  });
});

describe("a Supplier Advance", () => {
  test("is held for its Supplier and applied to the Purchase that receives the products", async () => {
    const s = await store();
    const roma = await s.supplier("Muebles Roma");

    const advance = await recordSupplierPayment(s.ports, administrator, {
      supplierId: roma,
      payableId: null,
      amount: 1_500_000,
      source: { kind: "register", method: "cash" },
    });
    expect(advance).toMatchObject({
      ok: true,
      payment: { payableId: null, applied: 0, advance: 1_500_000 },
    });
    expect(await listSupplierAdvances(s.ports)).toMatchObject([
      { supplierId: roma, held: 1_500_000 },
    ]);

    s.clock.set("2026-12-20T15:00:00Z");
    const received = await s.purchase(roma, 1);
    expect(
      await applySupplierAdvance(s.ports, administrator, {
        payableId: received,
        amount: 1_000_000,
      }),
    ).toEqual({ ok: true });

    const payable = (await listPayables(s.ports)).find(
      ({ purchaseId }) => purchaseId === received,
    );
    expect(payable).toMatchObject({
      paid: 1_000_000,
      balance: 0,
      payments: [
        {
          amount: 1_000_000,
          at: new Date("2026-12-20T15:00:00Z"),
          source: { kind: "advance" },
        },
      ],
    });
    expect(await listSupplierAdvances(s.ports)).toMatchObject([
      { supplierId: roma, held: 500_000 },
    ]);
  });

  test("applies no more than the Payable's balance or the Supplier holds", async () => {
    const s = await store();
    await recordSupplierPayment(s.ports, administrator, {
      supplierId: s.andina,
      payableId: null,
      amount: 300_000,
      source: { kind: "outside", paidBy: "Marta" },
    });

    expect(
      await applySupplierAdvance(s.ports, administrator, {
        payableId: s.payableId,
        amount: 400_000,
      }),
    ).toMatchObject({
      ok: false,
      error: { kind: "AmountAboveAdvance", held: 300_000 },
    });
    expect(
      await applySupplierAdvance(s.ports, seller, {
        payableId: s.payableId,
        amount: 300_000,
      }),
    ).toEqual({ ok: false, error: { kind: "AdministratorOnly" } });
    await recordSupplierPayment(
      s.ports,
      administrator,
      cashPayment(s, 1_900_000),
    );
    expect(
      await applySupplierAdvance(s.ports, administrator, {
        payableId: s.payableId,
        amount: 200_000,
      }),
    ).toMatchObject({
      ok: false,
      error: { kind: "AmountAboveBalance", balance: 100_000 },
    });
  });

  test("applied twice from two offline Devices never takes more than was held", async () => {
    const s = await store();
    await recordSupplierPayment(s.ports, administrator, {
      supplierId: s.andina,
      payableId: null,
      amount: 300_000,
      source: { kind: "outside", paidBy: "Marta" },
    });
    // What a second Device recorded before learning of the first application.
    const secondPayable = await s.purchase(s.andina, 1);
    await applySupplierAdvance(s.ports, administrator, {
      payableId: s.payableId,
      amount: 300_000,
    });
    await s.ports.events.append({
      id: "applied-offline",
      type: "SupplierAdvanceApplied",
      domain: "purchasing",
      payload: { payableId: secondPayable, amount: 300_000 },
      corrects: null,
      userId: administrator.userId,
      deviceId: "device-b",
      deviceTime: s.clock.now(),
      authorization: null,
    });

    const paidDown = (await listPayables(s.ports)).map(({ paid }) =>
      Number(paid),
    );
    expect(paidDown.toSorted((a, b) => a - b)).toEqual([0, 300_000]);
    expect(await listSupplierAdvances(s.ports)).toEqual([]);
  });
});

describe("the Payables overview", () => {
  test("lists open Payables by due date, undated last, with overdue and due-soon markers and totals per Supplier", async () => {
    const s = await store(); // Andina's $ 2.000.000, due 2027-01-15
    const roma = await s.supplier("Muebles Roma");
    const overdue = await s.purchase(roma, 1, "2026-12-10");
    const undated = await s.purchase(s.andina, 1);
    const soon = await s.purchase(roma, 1, "2026-12-22");
    const today = await s.purchase(s.andina, 1, "2026-12-15");
    const settled = await s.purchase(roma, 1, "2026-12-01");
    await recordSupplierPayment(s.ports, administrator, {
      supplierId: roma,
      payableId: settled,
      amount: 1_200_000,
      source: { kind: "register", method: "cash" },
    });
    await recordSupplierPayment(s.ports, administrator, {
      supplierId: roma,
      payableId: overdue,
      amount: 400_000,
      source: { kind: "outside", paidBy: "Marta" },
    });

    // 10:00 p. m. of December 15 in Bogota, already the 16th in UTC.
    const overview = payablesOverview(
      await listPayables(s.ports),
      await listSupplierAdvances(s.ports),
      new Date("2026-12-16T03:00:00Z"),
    );

    expect(
      overview.payables.map(({ purchaseId, balance, due }) => ({
        purchaseId,
        balance: Number(balance),
        due,
      })),
    ).toEqual([
      {
        purchaseId: overdue,
        balance: 600_000,
        due: { kind: "overdue", days: 5 },
      },
      {
        purchaseId: today,
        balance: 1_000_000,
        due: { kind: "dueSoon", days: 0 },
      },
      {
        purchaseId: soon,
        balance: 1_000_000,
        due: { kind: "dueSoon", days: 7 },
      },
      {
        purchaseId: s.payableId,
        balance: 2_000_000,
        due: { kind: "later", days: 31 },
      },
      { purchaseId: undated, balance: 1_000_000, due: { kind: "undated" } },
    ]);
    expect(overview.suppliers).toMatchObject([
      { supplierId: s.andina, balance: 4_000_000, payables: 3, advance: 0 },
      { supplierId: roma, balance: 1_600_000, payables: 2, advance: 200_000 },
    ]);
    expect(Number(overview.total)).toBe(5_600_000);
  });
});
