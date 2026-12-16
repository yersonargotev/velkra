import { describe, expect, test } from "bun:test";

import {
  createCategory,
  createProduct,
  type NewProductInput,
} from "@velkra/core/catalog";
import { anonymizeCustomer, recordCustomer } from "@velkra/core/customers";
import type { Ports } from "@velkra/core/events";
import {
  DELIVERY_RECORDED,
  listPendingDeliveries,
  listSales,
  recordDelivery,
  recordSale,
  SALE_RECORDED,
} from "@velkra/core/sales";
import { listStock, recordStockCount } from "@velkra/core/stock";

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

function cash(amount: number) {
  return { method: "cash", amount, evidencePhoto: null } as const;
}

/** A Store with a priced mattress and blender and the Customer Laura, at 9:00 in Bogota. */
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
  const laura = await recordCustomer(ports, seller, {
    name: "Laura Gómez",
    phone: "3001234567",
    address: "",
    identityDocument: "",
    dataConsent: true,
  });
  if (!laura.ok) throw new Error("No Laura.");
  return {
    ports,
    clock,
    mattress: await product("Colchón Spring", 900_000),
    blender: await product("Licuadora Oster", 200_000),
    laura: laura.customer.id,
  };
}

/** Sells `productId` to Laura, to be delivered later. */
async function sellForLater(
  s: Awaited<ReturnType<typeof store>>,
  productId: string,
  unitPrice: number,
) {
  const sold = await recordSale(s.ports, seller, {
    customerId: s.laura,
    lines: [{ productId, quantity: 1, unitPrice, pendingDelivery: true }],
    payments: [cash(unitPrice)],
  });
  if (!sold.ok) throw new Error("The Sale was refused.");
  return sold.sale;
}

async function stockOf(ports: Ports, productId: string) {
  return (await listStock(ports)).find((s) => s.productId === productId)
    ?.quantity;
}

describe("a Pending Delivery", () => {
  test("is set per Sale Line, on a Sale with its Customer", async () => {
    const { ports, mattress, blender, laura } = await store();

    const result = await recordSale(ports, seller, {
      customerId: laura,
      lines: [
        {
          productId: mattress,
          quantity: 1,
          unitPrice: 900_000,
          pendingDelivery: true,
        },
        { productId: blender, quantity: 1, unitPrice: 200_000 },
      ],
      payments: [cash(1_100_000)],
    });

    expect(result.ok).toBe(true);
    const [sale] = await listSales(ports);
    expect(sale?.customerId).toBe(laura);
    expect(sale?.lines.map((line) => line.pendingDelivery)).toEqual([
      true,
      false,
    ]);
  });

  test("requires a Customer on the Sale, recording nothing without one", async () => {
    const { ports, mattress } = await store();

    const result = await recordSale(ports, seller, {
      lines: [
        {
          productId: mattress,
          quantity: 1,
          unitPrice: 900_000,
          pendingDelivery: true,
        },
      ],
      payments: [cash(900_000)],
    });

    expect(result).toEqual({ ok: false, error: { kind: "CustomerRequired" } });
    expect(await listSales(ports)).toEqual([]);
  });
});

describe("a Pending Delivery's unit", () => {
  test("leaves Stock at Sale time, and its delivery does not move Stock again", async () => {
    const s = await store();
    await recordStockCount(s.ports, administrator, {
      lines: [{ productId: s.mattress, counted: 2, notedAt: s.clock.now() }],
    });
    s.clock.set("2026-12-15T15:00:00Z");

    const sale = await sellForLater(s, s.mattress, 900_000);

    expect(await stockOf(s.ports, s.mattress)).toBe(1);
    await recordDelivery(s.ports, seller, { saleId: sale.id, line: 0 });
    expect(await stockOf(s.ports, s.mattress)).toBe(1);
  });
});

describe("a serialized Pending Delivery", () => {
  test("takes its specific unit, by serial, out of Stock at Sale time", async () => {
    const s = await store();
    const fridges = await createCategory(s.ports, administrator, {
      name: "Neveras",
      attributes: [],
      serializedByDefault: true,
    });
    if (!fridges.ok) throw new Error("No Category.");
    const created = await createProduct(s.ports, administrator, {
      ...blank,
      name: "Nevera LG 300 L",
      categoryId: fridges.category.id,
      referencePrice: 1_500_000,
    });
    if (!created.ok) throw new Error("No Product.");
    const fridge = created.product.id;
    await recordStockCount(s.ports, administrator, {
      lines: [
        {
          productId: fridge,
          counted: 2,
          serials: ["LG300-4412", "LG300-4415"],
          notedAt: s.clock.now(),
        },
      ],
    });
    s.clock.set("2026-12-15T15:00:00Z");

    const sold = await recordSale(s.ports, seller, {
      customerId: s.laura,
      lines: [
        {
          productId: fridge,
          quantity: 1,
          unitPrice: 1_500_000,
          serials: ["LG300-4415"],
          pendingDelivery: true,
        },
      ],
      payments: [cash(1_500_000)],
    });

    expect(sold.ok).toBe(true);
    expect(
      (await listStock(s.ports)).find((p) => p.productId === fridge),
    ).toMatchObject({ quantity: 1, serials: ["LG300-4412"] });
    expect(await listPendingDeliveries(s.ports)).toMatchObject([
      { productId: fridge, serials: ["LG300-4415"], delivered: null },
    ]);
  });
});

describe("Pending Deliveries", () => {
  test("are listed by age, oldest first, with their Sale and Customer", async () => {
    const s = await store();
    const first = await sellForLater(s, s.mattress, 900_000);
    s.clock.set("2026-12-16T14:00:00Z");
    const second = await sellForLater(s, s.blender, 200_000);

    expect(await listPendingDeliveries(s.ports)).toEqual([
      {
        saleId: first.id,
        line: 0,
        productId: s.mattress,
        quantity: 1,
        serials: [],
        customerId: s.laura,
        receiptSeq: 1,
        deviceId: "device-a",
        soldAt: new Date("2026-12-15T14:00:00Z"),
        delivered: null,
      },
      {
        saleId: second.id,
        line: 0,
        productId: s.blender,
        quantity: 1,
        serials: [],
        customerId: s.laura,
        receiptSeq: 2,
        deviceId: "device-a",
        soldAt: new Date("2026-12-16T14:00:00Z"),
        delivered: null,
      },
    ]);
  });

  test("leave out lines handed over at Sale time", async () => {
    const s = await store();
    await recordSale(s.ports, seller, {
      lines: [{ productId: s.blender, quantity: 1, unitPrice: 200_000 }],
      payments: [cash(200_000)],
    });

    expect(await listPendingDeliveries(s.ports)).toEqual([]);
  });

  test("never expire, however old", async () => {
    const s = await store();
    await sellForLater(s, s.mattress, 900_000);

    s.clock.set("2029-12-15T14:00:00Z");

    expect(
      (await listPendingDeliveries(s.ports)).map((d) => d.delivered),
    ).toEqual([null]);
  });
});

describe("a delivery", () => {
  test("records who delivered the Pending Delivery and when", async () => {
    const s = await store();
    const sale = await sellForLater(s, s.mattress, 900_000);
    s.clock.set("2026-12-17T20:30:00Z");

    const result = await recordDelivery(s.ports, administrator, {
      saleId: sale.id,
      line: 0,
    });

    expect(result).toEqual({ ok: true });
    expect(await listPendingDeliveries(s.ports)).toMatchObject([
      {
        saleId: sale.id,
        delivered: {
          by: administrator.userId,
          at: new Date("2026-12-17T20:30:00Z"),
        },
      },
    ]);
  });

  test("is refused once the Pending Delivery was delivered", async () => {
    const s = await store();
    const sale = await sellForLater(s, s.mattress, 900_000);
    await recordDelivery(s.ports, seller, { saleId: sale.id, line: 0 });

    expect(
      await recordDelivery(s.ports, administrator, {
        saleId: sale.id,
        line: 0,
      }),
    ).toEqual({ ok: false, error: { kind: "AlreadyDelivered" } });
    expect((await listPendingDeliveries(s.ports))[0]?.delivered?.by).toBe(
      seller.userId,
    );
  });

  test("is refused for a line handed over at Sale time, or no Sale", async () => {
    const s = await store();
    const sold = await recordSale(s.ports, seller, {
      lines: [{ productId: s.blender, quantity: 1, unitPrice: 200_000 }],
      payments: [cash(200_000)],
    });
    if (!sold.ok) throw new Error("The Sale was refused.");

    for (const input of [
      { saleId: sold.sale.id, line: 0 },
      { saleId: sold.sale.id, line: 1 },
      { saleId: "nowhere", line: 0 },
    ])
      // oxlint-disable-next-line eslint/no-await-in-loop -- one at a time
      expect(await recordDelivery(s.ports, seller, input)).toEqual({
        ok: false,
        error: { kind: "PendingDeliveryNotFound" },
      });
  });
});

describe("a Sale's Customer", () => {
  test("is refused when unknown or anonymized", async () => {
    const s = await store();
    const anonymized = await anonymizeCustomer(s.ports, administrator, {
      customerId: s.laura,
    });
    expect(anonymized.ok).toBe(true);
    const line = { productId: s.blender, quantity: 1, unitPrice: 200_000 };

    expect(
      await recordSale(s.ports, seller, {
        customerId: "nobody",
        lines: [line],
        payments: [cash(200_000)],
      }),
    ).toEqual({ ok: false, error: { kind: "CustomerNotFound" } });
    expect(
      await recordSale(s.ports, seller, {
        customerId: s.laura,
        lines: [line],
        payments: [cash(200_000)],
      }),
    ).toEqual({ ok: false, error: { kind: "CustomerAnonymized" } });
  });
});

describe("a delivery recorded on two Devices offline", () => {
  test("keeps the earlier one", async () => {
    const s = await store();
    const sale = await sellForLater(s, s.mattress, 900_000);
    s.clock.set("2026-12-16T16:00:00Z");
    await recordDelivery(s.ports, seller, { saleId: sale.id, line: 0 });
    // Device B handed it over earlier, and its record arrives later.
    s.clock.set("2026-12-16T15:00:00Z");
    await s.ports.events.append({
      id: s.ports.ids.next(),
      type: DELIVERY_RECORDED,
      domain: "sales",
      payload: { saleId: sale.id, line: 0 },
      corrects: null,
      userId: administrator.userId,
      deviceId: "device-b",
      deviceTime: s.clock.now(),
      authorization: null,
    });

    expect((await listPendingDeliveries(s.ports))[0]?.delivered).toEqual({
      by: administrator.userId,
      at: new Date("2026-12-16T15:00:00Z"),
    });
  });
});

describe("a Sale recorded before Pending Deliveries", () => {
  test("reads with no Customer and every line handed over at Sale time", async () => {
    const s = await store();
    await s.ports.events.append({
      id: s.ports.ids.next(),
      type: SALE_RECORDED,
      domain: "sales",
      payload: {
        lines: [
          {
            productId: s.blender,
            quantity: 1,
            referencePrice: 200_000,
            unitPrice: 200_000,
          },
        ],
        payments: [{ method: "cash", amount: 200_000, evidencePhotoId: null }],
        receiptSeq: 1,
      },
      corrects: null,
      userId: seller.userId,
      deviceId: seller.deviceId,
      deviceTime: s.clock.now(),
      authorization: null,
    });

    const [sale] = await listSales(s.ports);
    expect(sale?.customerId).toBeNull();
    expect(sale?.lines[0]?.pendingDelivery).toBe(false);
    expect(await listPendingDeliveries(s.ports)).toEqual([]);
  });
});
