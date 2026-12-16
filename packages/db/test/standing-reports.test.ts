import { describe, expect, test } from "bun:test";

import { designateRegisterDevice } from "@velkra/core/access";
import { createProduct, type NewProductInput } from "@velkra/core/catalog";
import { anonymizeCustomer, recordCustomer } from "@velkra/core/customers";
import { confirmDailyClose, openDailyClose } from "@velkra/core/daily-close";
import { openLayaway, recordInstallment } from "@velkra/core/layaways";
import type { Pesos } from "@velkra/core/money";
import {
  recordPurchase,
  recordSupplier,
  recordSupplierPayment,
} from "@velkra/core/purchasing";
import {
  dailyClosesReport,
  layawaysReport,
  payablesReport,
  pendingDeliveriesReport,
  stockReport,
} from "@velkra/core/reports";
import {
  recordDelivery,
  recordSale,
  type SaleLineInput,
} from "@velkra/core/sales";
import { recordStockCount } from "@velkra/core/stock";

import { administrator, fixedClock, inMemoryCore, seller } from "./support";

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
 * A Store on 15 December 2026 at 9:00 in Bogota: a fridge, a blender, a
 * stove, and a mattress, all priced, and Laura, a Customer with an identity
 * document. Records happen at the Bogota time `at` sets.
 */
async function store() {
  const clock = fixedClock("2026-12-15T14:00:00Z");
  const { ports } = await inMemoryCore(clock);
  const product = async (name: string, referencePrice: number) => {
    const created = await createProduct(ports, administrator, {
      ...blank,
      name,
      referencePrice,
    });
    if (!created.ok) throw new Error("No Product.");
    return created.product.id;
  };
  const customer = async (name: string) => {
    const recorded = await recordCustomer(ports, administrator, {
      name,
      phone: "3001234567",
      address: "",
      identityDocument: "1020304050",
      dataConsent: true,
    });
    if (!recorded.ok) throw new Error("No Customer.");
    return recorded.customer.id;
  };
  const supplier = async (name: string) => {
    const recorded = await recordSupplier(ports, administrator, {
      name,
      phone: "310 555 1234",
      nit: "",
      notes: "",
    });
    if (!recorded.ok) throw new Error("No Supplier.");
    return recorded.supplier.id;
  };
  return {
    ports,
    fridge: await product("Nevera Haceb 260 L", 1_500_000),
    blender: await product("Licuadora Oster", 200_000),
    stove: await product("Estufa Mabe", 700_000),
    mattress: await product("Colchón Spring", 900_000),
    laura: await customer("Laura Gómez"),
    customer,
    supplier,
    /** Sets the clock to a Bogota date and time, as `2026-12-15 09:00`. */
    at: (bogota: string) => clock.set(`${bogota.replace(" ", "T")}:00-05:00`),
    /** A Purchase of one line with its due date; its Payable's id. */
    buy: async (
      supplierId: string,
      productId: string,
      quantity: number,
      unitCost: number,
      dueDate: string | null,
    ) => {
      const result = await recordPurchase(ports, administrator, {
        supplierId,
        dueDate,
        lines: [{ product: { id: productId }, quantity, unitCost }],
      });
      if (!result.ok) throw new Error(`No Purchase: ${result.error.kind}`);
      return result.purchase.id;
    },
    /** Sells the lines in cash for a Customer; the Sale's id. */
    sell: async (customerId: string | null, ...lines: SaleLineInput[]) => {
      const result = await recordSale(ports, administrator, {
        customerId,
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

/** A Sale Line paid now and handed over later. */
function later(productId: string, quantity: number, unitPrice: number) {
  return { productId, quantity, unitPrice, pendingDelivery: true };
}

/** A value with its pesos read as plain numbers, to compare with literals. */
type Plain<T> = T extends Pesos
  ? number
  : T extends Date
    ? Date
    : T extends object
      ? { [K in keyof T]: Plain<T[K]> }
      : T;

/** The Administrator's report, or the test fails. */
async function reportOf<T>(
  read: () => Promise<
    { ok: true; report: T } | { ok: false; error: { kind: string } }
  >,
): Promise<Plain<T>> {
  const result = await read();
  if (!result.ok) throw new Error(`No report: ${result.error.kind}`);
  // Pesos are numbers at run time; only their brand is read away.
  return result.report as Plain<T>;
}

describe("the reports of where the Store stands", () => {
  test("are for the Administrator only", async () => {
    const { ports } = await store();

    const results: unknown[] = await Promise.all([
      payablesReport(ports, seller),
      layawaysReport(ports, seller),
      pendingDeliveriesReport(ports, seller),
      stockReport(ports, seller),
      dailyClosesReport(ports, seller),
    ]);

    expect(results).toEqual(
      Array.from({ length: 5 }, () => ({
        ok: false,
        error: { kind: "AdministratorOnly" },
      })),
    );
  });
});

describe("the Payables report", () => {
  test("adds up what the Store owes, per Supplier and by due date, leaving paid Payables out", async () => {
    const s = await store();
    const andina = await s.supplier("Distribuidora Andina");
    const valle = await s.supplier("Muebles del Valle");
    s.at("2026-12-01 09:00");
    await s.buy(andina, s.blender, 5, 100_000, "2026-12-10");
    const fridges = await s.buy(andina, s.fridge, 1, 1_000_000, "2026-12-20");
    await recordSupplierPayment(s.ports, administrator, {
      supplierId: andina,
      payableId: fridges,
      amount: 400_000,
      source: { kind: "outside", paidBy: "Marta" },
    });
    await s.buy(valle, s.stove, 2, 400_000, "2027-01-30");
    await s.buy(valle, s.blender, 1, 90_000, null);
    const paidOff = await s.buy(valle, s.blender, 1, 50_000, "2026-12-12");
    await recordSupplierPayment(s.ports, administrator, {
      supplierId: valle,
      payableId: paidOff,
      amount: 50_000,
      source: { kind: "outside", paidBy: "Marta" },
    });
    s.at("2026-12-15 09:00");

    const report = await reportOf(() => payablesReport(s.ports, administrator));

    expect(report.total).toBe(1_990_000);
    expect(report.suppliers).toEqual([
      {
        supplierId: andina,
        name: "Distribuidora Andina",
        balance: 1_100_000,
        payables: 2,
        advance: 0,
      },
      {
        supplierId: valle,
        name: "Muebles del Valle",
        balance: 890_000,
        payables: 2,
        advance: 0,
      },
    ]);
    // Due within seven days counts as due soon; every group is listed.
    expect(report.due).toEqual([
      { group: "overdue", balance: 500_000, count: 1 },
      { group: "dueSoon", balance: 600_000, count: 1 },
      { group: "later", balance: 800_000, count: 1 },
      { group: "undated", balance: 90_000, count: 1 },
    ]);
  });
});

describe("the Layaways report", () => {
  test("lists active and expired Layaways with their balances, the hold ending soonest first", async () => {
    const s = await store();
    const open = async (
      customerId: string,
      productId: string,
      quantity: number,
      heldPrice: number,
      paid: number,
    ) => {
      const opened = await openLayaway(s.ports, administrator, {
        customerId,
        lines: [{ productId, quantity, heldPrice }],
      });
      if (!opened.ok) throw new Error("No Layaway.");
      const installment = await recordInstallment(s.ports, administrator, {
        layawayId: opened.layaway.id,
        payments: [{ method: "cash", amount: paid, evidencePhoto: null }],
      });
      if (!installment.ok) throw new Error("No Installment.");
      return opened.layaway.id;
    };
    const pedro = await s.customer("Pedro Ruiz");
    s.at("2026-06-01 09:00");
    const expired = await open(s.laura, s.fridge, 1, 1_500_000, 500_000);
    s.at("2026-12-01 09:00");
    const active = await open(pedro, s.blender, 2, 200_000, 100_000);
    s.at("2026-12-10 09:00");
    // Paid in full: nothing left to collect.
    await open(s.laura, s.stove, 1, 700_000, 700_000);
    await anonymizeCustomer(s.ports, administrator, { customerId: pedro });
    s.at("2026-12-15 09:00");

    const report = await reportOf(() => layawaysReport(s.ports, administrator));

    expect(report.layaways).toEqual([
      {
        layawayId: expired,
        customerName: "Laura Gómez",
        state: "expired",
        total: 1_500_000,
        paid: 500_000,
        balance: 1_000_000,
        holdUntil: "2026-11-01",
      },
      {
        layawayId: active,
        // Anonymized: the Layaway stays, the name does not.
        customerName: null,
        state: "active",
        total: 400_000,
        paid: 100_000,
        balance: 300_000,
        holdUntil: "2027-05-01",
      },
    ]);
    expect(report.states).toEqual([
      { state: "active", count: 1, balance: 300_000 },
      { state: "expired", count: 1, balance: 1_000_000 },
    ]);
    expect(report.balance).toBe(1_300_000);
  });
});

describe("the Pending Deliveries report", () => {
  test("lists what waits at the Store by age, the oldest first, leaving delivered ones out", async () => {
    const s = await store();
    s.at("2026-09-01 10:00");
    const oldest = await s.sell(s.laura, later(s.fridge, 1, 1_500_000));
    s.at("2026-11-20 10:00");
    const stove = await s.sell(s.laura, later(s.stove, 1, 700_000));
    s.at("2026-12-10 10:00");
    const handed = await s.sell(s.laura, later(s.fridge, 1, 1_500_000));
    await recordDelivery(s.ports, administrator, { saleId: handed, line: 0 });
    s.at("2026-12-14 21:00");
    const blenders = await s.sell(
      s.laura,
      { productId: s.mattress, quantity: 1, unitPrice: 900_000 },
      later(s.blender, 2, 200_000),
    );
    s.at("2026-12-15 09:00");

    const report = await reportOf(() =>
      pendingDeliveriesReport(s.ports, administrator),
    );

    expect(
      report.deliveries.map(
        ({ saleId, line, productName, quantity, customerName, days }) => ({
          saleId,
          line,
          productName,
          quantity,
          customerName,
          days,
        }),
      ),
    ).toEqual([
      {
        saleId: oldest,
        line: 0,
        productName: "Nevera Haceb 260 L",
        quantity: 1,
        customerName: "Laura Gómez",
        days: 105,
      },
      {
        saleId: stove,
        line: 0,
        productName: "Estufa Mabe",
        quantity: 1,
        customerName: "Laura Gómez",
        days: 25,
      },
      {
        saleId: blenders,
        line: 1,
        productName: "Licuadora Oster",
        quantity: 2,
        customerName: "Laura Gómez",
        // 21:00 on the 14th in Bogota is already the 15th in UTC.
        days: 1,
      },
    ]);
    expect(report.ages).toEqual([
      { group: "week", count: 1 },
      { group: "month", count: 1 },
      { group: "quarter", count: 0 },
      { group: "older", count: 1 },
    ]);
  });
});

describe("the Stock report", () => {
  test("tells negative and Uncounted Stock from counted Stock, negative first", async () => {
    const s = await store();
    await recordStockCount(s.ports, administrator, {
      lines: [
        { productId: s.fridge, counted: 3, notedAt: new Date() },
        { productId: s.blender, counted: 1, notedAt: new Date() },
      ],
    });
    await s.sell(null, {
      productId: s.blender,
      quantity: 3,
      unitPrice: 200_000,
    });

    const report = await reportOf(() => stockReport(s.ports, administrator));

    expect(report.products).toEqual([
      {
        productId: s.blender,
        name: "Licuadora Oster",
        quantity: -2,
        status: "negative",
      },
      {
        productId: s.mattress,
        name: "Colchón Spring",
        quantity: null,
        status: "uncounted",
      },
      {
        productId: s.stove,
        name: "Estufa Mabe",
        quantity: null,
        status: "uncounted",
      },
      {
        productId: s.fridge,
        name: "Nevera Haceb 260 L",
        quantity: 3,
        status: "counted",
      },
    ]);
    expect(report.statuses).toEqual([
      { status: "negative", products: 1 },
      { status: "uncounted", products: 2 },
      { status: "counted", products: 1 },
    ]);
    expect(report.units).toBe(3);
  });
});

describe("the past Daily Closes report", () => {
  test("lists every confirmed close, the newest first, with its counts and discrepancies", async () => {
    const s = await store();
    await designateRegisterDevice(s.ports, administrator, {
      deviceId: administrator.deviceId,
      receiptPrefix: "A",
    });
    const close = async (counted: number, explanation: string) => {
      const open = await openDailyClose(s.ports);
      const result = await confirmDailyClose(s.ports, administrator, {
        entryIds: open.entries.map(({ id }) => id),
        counted: [{ method: "cash", amount: counted }],
        explanation,
      });
      if (!result.ok) throw new Error(`No close: ${result.error.kind}`);
      return result.dailyClose.id;
    };
    s.at("2026-12-14 10:00");
    await s.sell(null, {
      productId: s.blender,
      quantity: 1,
      unitPrice: 200_000,
    });
    s.at("2026-12-14 19:00");
    const first = await close(200_000, "");
    s.at("2026-12-15 10:00");
    await s.sell(null, { productId: s.stove, quantity: 1, unitPrice: 700_000 });
    s.at("2026-12-15 19:00");
    const second = await close(850_000, "Un billete mal contado");

    const closes = await reportOf(() =>
      dailyClosesReport(s.ports, administrator),
    );

    expect(
      closes.map(({ id, confirmedAt, counts, explanation }) => ({
        id,
        confirmedAt,
        counts,
        explanation,
      })),
    ).toEqual([
      {
        id: second,
        confirmedAt: new Date("2026-12-16T00:00:00Z"),
        counts: [
          {
            method: "cash",
            expected: 900_000,
            counted: 850_000,
            discrepancy: -50_000,
          },
        ],
        explanation: "Un billete mal contado",
      },
      {
        id: first,
        confirmedAt: new Date("2026-12-15T00:00:00Z"),
        counts: [
          {
            method: "cash",
            expected: 200_000,
            counted: 200_000,
            discrepancy: 0,
          },
        ],
        explanation: null,
      },
    ]);
  });
});
