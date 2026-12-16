import { describe, expect, test } from "bun:test";

import { designateRegisterDevice } from "@velkra/core/access";
import {
  createTransferAccount,
  recordCashMovement,
  recordExpense,
  voidCashMovement,
  voidExpense,
} from "@velkra/core/cash";
import {
  createCategory,
  createProduct,
  type NewProductInput,
} from "@velkra/core/catalog";
import {
  confirmDailyClose,
  openDailyClose,
  reverseCashMovement,
} from "@velkra/core/daily-close";
import type { Pesos } from "@velkra/core/money";
import {
  recordPurchase,
  recordPurchaseWithoutCosts,
  recordSupplier,
  recordSupplierPayment,
  type SupplierPaymentInput,
} from "@velkra/core/purchasing";
import {
  type PeriodReport,
  periodReport,
  presetPeriod,
} from "@velkra/core/reports";
import {
  changeSaleProduct,
  recordSale,
  reverseSale,
  type SaleLineInput,
} from "@velkra/core/sales";

import {
  administrator,
  expenseCategoryId,
  fixedClock,
  inMemoryCore,
  seller,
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

/**
 * A Store with a Supplier, a blender in Small Appliances, and a fridge with
 * no Category, both priced. Records happen at the Bogota time `at` sets.
 */
async function store() {
  const clock = fixedClock("2026-12-01T14:00:00Z");
  const { ports } = await inMemoryCore(clock);
  const appliances = await createCategory(ports, administrator, {
    name: "Pequeños electrodomésticos",
    attributes: [],
    serializedByDefault: false,
  });
  if (!appliances.ok) throw new Error("No Category.");
  const product = async (name: string, extra: Partial<NewProductInput>) => {
    const created = await createProduct(ports, administrator, {
      ...blank,
      name,
      ...extra,
    });
    if (!created.ok) throw new Error("No Product.");
    return created.product.id;
  };
  const supplier = await recordSupplier(ports, administrator, {
    name: "Distribuidora Andina",
    phone: "310 555 1234",
    nit: "",
    notes: "",
  });
  if (!supplier.ok) throw new Error("No Supplier.");
  const supplierId = supplier.supplier.id;
  return {
    ports,
    supplierId,
    blender: await product("Licuadora Oster", {
      referencePrice: 200_000,
      categoryId: appliances.category.id,
    }),
    fridge: await product("Nevera LG 300 L", { referencePrice: 1_500_000 }),
    /** Sets the clock to a Bogota date and time, as `2026-12-15 09:00`. */
    at: (bogota: string) => clock.set(`${bogota.replace(" ", "T")}:00-05:00`),
    /** The Administrator receives units at a unit cost; the Purchase's id. */
    buy: async (productId: string, quantity: number, unitCost: number) => {
      const result = await recordPurchase(ports, administrator, {
        supplierId,
        dueDate: null,
        lines: [{ product: { id: productId }, quantity, unitCost }],
      });
      if (!result.ok) throw new Error(`No Purchase: ${result.error.kind}`);
      return result.purchase.id;
    },
    /** A Seller receives units without costs. */
    receive: async (productId: string, quantity: number) => {
      const result = await recordPurchaseWithoutCosts(ports, seller, {
        supplierId,
        lines: [{ product: { id: productId }, quantity }],
      });
      if (!result.ok) throw new Error(`No receipt: ${result.error.kind}`);
    },
    /** Sells the lines in cash at their agreed prices; the Sale's id. */
    sell: async (...lines: SaleLineInput[]) => {
      const result = await recordSale(ports, administrator, {
        lines,
        payments: [
          {
            method: "cash",
            amount: lines.reduce(
              (sum, line) => sum + line.quantity * line.unitPrice,
              0,
            ),
            evidencePhoto: null,
          },
        ],
      });
      if (!result.ok) throw new Error(`No Sale: ${result.error.kind}`);
      return result.sale.id;
    },
  };
}

type Store = Awaited<ReturnType<typeof store>>;

/** A value with its pesos read as plain numbers, to compare with literals. */
type Plain<T> = T extends Pesos
  ? number
  : T extends object
    ? { [K in keyof T]: Plain<T[K]> }
    : T;

async function reportOf(
  s: Store,
  from: string,
  to: string,
): Promise<Plain<PeriodReport>> {
  const result = await periodReport(s.ports, administrator, { from, to });
  if (!result.ok) throw new Error(`No report: ${result.error.kind}`);
  return result.report;
}

describe("reports", () => {
  test("are for the Administrator only", async () => {
    const s = await store();

    expect(
      await periodReport(s.ports, seller, {
        from: "2026-12-01",
        to: "2026-12-31",
      }),
    ).toEqual({ ok: false, error: { kind: "AdministratorOnly" } });
  });

  test("refuse a period that ends before it starts or is not made of dates", async () => {
    const s = await store();

    const results = await Promise.all(
      [
        { from: "2026-12-15", to: "2026-12-14" },
        { from: "2026-02-30", to: "2026-03-01" },
        { from: "15/12/2026", to: "2026-12-16" },
      ].map((period) => periodReport(s.ports, administrator, period)),
    );

    expect(results).toEqual(
      Array.from({ length: 3 }, () => ({
        ok: false,
        error: { kind: "PeriodInvalid" },
      })),
    );
  });

  test("ready-made periods end today in Bogota", () => {
    // 1:30 on December 1 in Tokyo-like UTC terms is still November 30 in Bogota.
    const now = new Date("2026-12-01T03:30:00Z");

    expect(presetPeriod("today", now)).toEqual({
      from: "2026-11-30",
      to: "2026-11-30",
    });
    expect(presetPeriod("last7Days", now)).toEqual({
      from: "2026-11-24",
      to: "2026-11-30",
    });
    expect(presetPeriod("thisMonth", now)).toEqual({
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(presetPeriod("lastMonth", now)).toEqual({
      from: "2026-10-01",
      to: "2026-10-31",
    });
  });
});

describe("the Sales report", () => {
  test("adds up the total, count, and Discounts of the Sales on the period's Bogota dates", async () => {
    const s = await store();
    s.at("2026-12-14 21:00");
    await s.sell({ productId: s.blender, quantity: 1, unitPrice: 200_000 });
    // 22:30 in Bogota on the 15th is already the 16th in UTC.
    s.at("2026-12-15 22:30");
    await s.sell(
      { productId: s.blender, quantity: 2, unitPrice: 180_000 },
      { productId: s.fridge, quantity: 1, unitPrice: 1_600_000 },
    );
    s.at("2026-12-16 08:00");
    await s.sell({ productId: s.blender, quantity: 1, unitPrice: 190_000 });

    const report = await reportOf(s, "2026-12-15", "2026-12-15");

    // Charging above the Reference Price gives no negative Discount.
    expect(report.sales).toEqual({
      total: 1_960_000,
      count: 1,
      discounts: 40_000,
    });
    expect(report.buckets).toEqual([
      {
        key: "2026-12-15",
        sales: { total: 1_960_000, count: 1, discounts: 40_000 },
        margin: null,
      },
    ]);
  });

  test("goes day by day up to a month, empty days included, and month by month beyond", async () => {
    const s = await store();
    s.at("2026-11-20 10:00");
    await s.sell({ productId: s.blender, quantity: 1, unitPrice: 200_000 });
    s.at("2026-12-02 10:00");
    await s.sell({ productId: s.blender, quantity: 1, unitPrice: 150_000 });

    const days = await reportOf(s, "2026-12-01", "2026-12-31");
    const months = await reportOf(s, "2026-10-15", "2026-12-31");

    expect(days.granularity).toBe("day");
    expect(days.buckets).toHaveLength(31);
    expect(
      days.buckets.slice(0, 2).map(({ key, sales }) => [key, sales.total]),
    ).toEqual([
      ["2026-12-01", 0],
      ["2026-12-02", 150_000],
    ]);
    expect(months.granularity).toBe("month");
    expect(months.buckets.map(({ key, sales }) => [key, sales.total])).toEqual([
      ["2026-10", 0],
      ["2026-11", 200_000],
      ["2026-12", 150_000],
    ]);
  });
});

describe("Sale Reversals", () => {
  test("take the lines they undo out of Sales and Estimated Margin, on the Sale's date", async () => {
    const s = await store();
    s.at("2026-12-10 09:00");
    await s.buy(s.blender, 4, 120_000);
    await s.buy(s.fridge, 1, 1_000_000);
    s.at("2026-12-10 10:00");
    const partly = await s.sell(
      { productId: s.blender, quantity: 1, unitPrice: 180_000 },
      { productId: s.fridge, quantity: 1, unitPrice: 1_500_000 },
    );
    const whole = await s.sell({
      productId: s.blender,
      quantity: 1,
      unitPrice: 200_000,
    });
    // Reversed the next day: the lines leave the 10th, not the 11th.
    s.at("2026-12-11 09:00");
    for (const [saleId, line] of [
      [partly, 1],
      [whole, 0],
    ] as const) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- each reversal reads the one before
      const reversed = await reverseSale(s.ports, administrator, {
        saleId,
        reason: "Devolución",
        lines: [{ line, restock: true }],
      });
      if (!reversed.ok) throw new Error(`Not reversed: ${reversed.error.kind}`);
    }

    const report = await reportOf(s, "2026-12-10", "2026-12-11");

    expect(report.sales).toEqual({
      total: 180_000,
      count: 1,
      discounts: 20_000,
    });
    expect(report.margin).toEqual({
      figure: {
        amount: 60_000,
        percent: (60_000 * 100) / 180_000,
        revenue: 180_000,
      },
      excludedSales: 0,
    });
    expect(report.buckets.map(({ key, sales }) => [key, sales.count])).toEqual([
      ["2026-12-10", 1],
      ["2026-12-11", 0],
    ]);
    expect(report.products.map(({ name, units }) => [name, units])).toEqual([
      ["Licuadora Oster", 1],
    ]);
  });
});

describe("Product Changes", () => {
  test("count the new product on its own date, within the purchase they changed", async () => {
    const s = await store();
    s.at("2026-12-10 09:00");
    await s.buy(s.blender, 4, 120_000);
    await s.buy(s.fridge, 1, 1_000_000);
    s.at("2026-12-10 10:00");
    const sold = await s.sell({
      productId: s.blender,
      quantity: 1,
      unitPrice: 200_000,
    });
    s.at("2026-12-11 09:00");
    const changed = await changeSaleProduct(s.ports, administrator, {
      saleId: sold,
      line: 0,
      restock: true,
      reason: "Quería la nevera",
      productId: s.fridge,
      quantity: 1,
      unitPrice: 1_500_000,
      payments: [{ method: "cash", amount: 1_300_000, evidencePhoto: null }],
    });
    if (!changed.ok) throw new Error(`Not changed: ${changed.error.kind}`);

    const report = await reportOf(s, "2026-12-10", "2026-12-11");

    expect(report.sales).toEqual({ total: 1_500_000, count: 1, discounts: 0 });
    expect(
      report.buckets.map(({ key, sales }) => [key, sales.total, sales.count]),
    ).toEqual([
      ["2026-12-10", 0, 1],
      ["2026-12-11", 1_500_000, 0],
    ]);
    expect(report.margin.figure?.amount).toBe(500_000);
    expect(report.products.map(({ name, units }) => [name, units])).toEqual([
      ["Nevera LG 300 L", 1],
    ]);
  });
});

describe("reversed Expenses and Cash Movements", () => {
  test("count for nothing, like voided ones", async () => {
    const s = await store();
    await designateRegisterDevice(s.ports, administrator, {
      deviceId: administrator.deviceId,
      receiptPrefix: "A",
    });
    s.at("2026-12-10 09:00");
    await s.sell({ productId: s.blender, quantity: 1, unitPrice: 200_000 });
    const expense = await recordExpense(s.ports, administrator, {
      expenseCategoryId: await expenseCategoryId(s.ports, "Transporte"),
      amount: 20_000,
      description: "Taxi",
      paidWith: "cash",
    });
    const withdrawal = await recordCashMovement(s.ports, administrator, {
      kind: "ownerWithdrawal",
      amount: 50_000,
      description: "",
      evidencePhoto: null,
      paidWith: "cash",
    });
    if (!expense.ok || !withdrawal.ok) throw new Error("Not recorded.");
    const open = await openDailyClose(s.ports);
    await confirmDailyClose(s.ports, administrator, {
      entryIds: open.entries.map(({ id }) => id),
      counted: [{ method: "cash", amount: 130_000 }],
      explanation: "",
    });
    s.at("2026-12-11 09:00");
    for (const cashMovementId of [
      expense.expense.id,
      withdrawal.cashMovement.id,
    ])
      // oxlint-disable-next-line eslint/no-await-in-loop -- one reversal after another
      await reverseCashMovement(s.ports, administrator, {
        cashMovementId,
        reason: "Error",
      });

    const report = await reportOf(s, "2026-12-10", "2026-12-11");

    expect(report.expenses).toEqual({ total: 0, count: 0, categories: [] });
    expect(report.movements).toEqual([]);
  });
});

describe("the Estimated Margin report", () => {
  test("gives the margin in value and percentage, per period, Product, and Category", async () => {
    const s = await store();
    s.at("2026-12-10 09:00");
    await s.buy(s.blender, 4, 120_000);
    await s.buy(s.fridge, 2, 1_000_000);
    s.at("2026-12-10 10:00");
    await s.sell({ productId: s.blender, quantity: 2, unitPrice: 200_000 });
    s.at("2026-12-11 10:00");
    await s.sell(
      { productId: s.blender, quantity: 1, unitPrice: 160_000 },
      { productId: s.fridge, quantity: 1, unitPrice: 1_500_000 },
    );

    const report = await reportOf(s, "2026-12-10", "2026-12-11");

    // (400.000 − 240.000) + (160.000 − 120.000) + (1.500.000 − 1.000.000)
    expect(report.margin).toEqual({
      figure: {
        amount: 700_000,
        percent: (700_000 * 100) / 2_060_000,
        revenue: 2_060_000,
      },
      excludedSales: 0,
    });
    expect(report.buckets.map(({ key, margin }) => [key, margin])).toEqual([
      ["2026-12-10", { amount: 160_000, percent: 40, revenue: 400_000 }],
      [
        "2026-12-11",
        {
          amount: 540_000,
          percent: (540_000 * 100) / 1_660_000,
          revenue: 1_660_000,
        },
      ],
    ]);
    expect(report.products).toEqual([
      {
        id: s.fridge,
        name: "Nevera LG 300 L",
        units: 1,
        total: 1_500_000,
        margin: {
          amount: 500_000,
          percent: (500_000 * 100) / 1_500_000,
          revenue: 1_500_000,
        },
      },
      {
        id: s.blender,
        name: "Licuadora Oster",
        units: 3,
        total: 560_000,
        margin: {
          amount: 200_000,
          percent: (200_000 * 100) / 560_000,
          revenue: 560_000,
        },
      },
    ]);
    expect(
      report.categories.map(({ name, units, total }) => [name, units, total]),
    ).toEqual([
      [null, 1, 1_500_000],
      ["Pequeños electrodomésticos", 3, 560_000],
    ]);
  });

  test("leaves out Sales with an unknown Product Cost and counts them", async () => {
    const s = await store();
    s.at("2026-12-10 09:00");
    await s.buy(s.blender, 2, 120_000);
    // The fridge was received without costs: what it cost is unknown.
    await s.receive(s.fridge, 1);
    s.at("2026-12-10 10:00");
    await s.sell({ productId: s.blender, quantity: 1, unitPrice: 200_000 });
    await s.sell(
      { productId: s.blender, quantity: 1, unitPrice: 200_000 },
      { productId: s.fridge, quantity: 1, unitPrice: 1_500_000 },
    );

    const report = await reportOf(s, "2026-12-10", "2026-12-10");

    expect(report.sales.total).toBe(1_900_000);
    expect(report.margin).toEqual({
      figure: { amount: 80_000, percent: 40, revenue: 200_000 },
      excludedSales: 1,
    });
    expect(
      report.products.map(({ name, total, margin }) => [name, total, margin]),
    ).toEqual([
      ["Nevera LG 300 L", 1_500_000, null],
      [
        "Licuadora Oster",
        400_000,
        { amount: 80_000, percent: 40, revenue: 200_000 },
      ],
    ]);
  });
});

describe("the Expenses and Cash Movements report", () => {
  test("adds up Expenses by category and Cash Movements by kind, leaving voided ones out", async () => {
    const s = await store();
    const nequi = await createTransferAccount(s.ports, administrator, {
      name: "Nequi",
    });
    if (!nequi.ok) throw new Error("No Nequi.");
    const transport = await expenseCategoryId(s.ports, "Transporte");
    const cleaning = await expenseCategoryId(s.ports, "Aseo");
    s.at("2026-12-10 09:00");
    const expense = async (categoryId: string, amount: number) => {
      const result = await recordExpense(s.ports, seller, {
        expenseCategoryId: categoryId,
        amount,
        description: "Gasto",
        paidWith: "cash",
      });
      if (!result.ok) throw new Error("No Expense.");
      return result.expense.id;
    };
    await expense(transport, 12_000);
    await expense(transport, 8_000);
    await expense(cleaning, 30_000);
    const voidedExpense = await expense(cleaning, 99_000);
    await voidExpense(s.ports, seller, {
      expenseId: voidedExpense,
      reason: "Duplicado",
    });
    const movement = async (
      input: Parameters<typeof recordCashMovement>[2],
    ) => {
      const result = await recordCashMovement(s.ports, administrator, input);
      if (!result.ok) throw new Error("No Cash Movement.");
      return result.cashMovement.id;
    };
    const base = { description: "", evidencePhoto: null };
    await movement({
      ...base,
      kind: "workerPayment",
      worker: "Ana",
      amount: 300_000,
      paidWith: "cash",
    });
    await movement({
      ...base,
      kind: "ownerContribution",
      amount: 500_000,
      receivedIn: "cash",
    });
    await movement({
      ...base,
      kind: "internalTransfer",
      amount: 100_000,
      from: "cash",
      to: { transferAccountId: nequi.item.id },
    });
    const withdrawal = await movement({
      ...base,
      kind: "ownerWithdrawal",
      amount: 70_000,
      paidWith: "cash",
    });
    await voidCashMovement(s.ports, administrator, {
      cashMovementId: withdrawal,
      reason: "Error",
    });
    const purchase = await s.buy(s.fridge, 1, 1_000_000);
    const paySupplier = (source: SupplierPaymentInput["source"]) =>
      recordSupplierPayment(s.ports, administrator, {
        supplierId: s.supplierId,
        payableId: purchase,
        amount: 200_000,
        source,
      });
    await paySupplier({ kind: "register", method: "cash" });
    // Paid outside the Register, it is no Cash Movement.
    await paySupplier({ kind: "outside", paidBy: "Marta" });
    // The next day is outside the period.
    s.at("2026-12-11 09:00");
    await expense(transport, 5_000);

    const report = await reportOf(s, "2026-12-10", "2026-12-10");

    expect(report.expenses).toEqual({
      total: 50_000,
      count: 3,
      categories: [
        { id: cleaning, name: "Aseo", amount: 30_000, count: 1 },
        { id: transport, name: "Transporte", amount: 20_000, count: 2 },
      ],
    });
    expect(report.movements).toEqual([
      { kind: "expense", direction: "out", amount: 50_000, count: 3 },
      { kind: "supplierPayment", direction: "out", amount: 200_000, count: 1 },
      { kind: "workerPayment", direction: "out", amount: 300_000, count: 1 },
      { kind: "ownerContribution", direction: "in", amount: 500_000, count: 1 },
      {
        kind: "internalTransfer",
        direction: "within",
        amount: 100_000,
        count: 1,
      },
    ]);
  });
});
