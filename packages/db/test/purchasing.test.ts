import { describe, expect, test } from "bun:test";

import {
  createProduct,
  listProducts,
  type NewProductInput,
} from "@velkra/core/catalog";
import type { Ports } from "@velkra/core/events";
import {
  completePurchaseCosts,
  editSupplier,
  lastUnitCosts,
  listPayables,
  listPurchases,
  listSuppliers,
  type PurchaseLineInput,
  recordPurchase,
  recordPurchaseWithoutCosts,
  recordSupplier,
  type SupplierDetailsInput,
} from "@velkra/core/purchasing";
import {
  countingProgress,
  listStock,
  listStockCounts,
  recordStockCount,
} from "@velkra/core/stock";

import { administrator, fixedClock, inMemoryCore, seller } from "./support";

const andina: SupplierDetailsInput = {
  name: " Distribuidora Andina ",
  phone: "310 555 1234",
  nit: " 900123456-7 ",
  notes: "",
};

describe("a Supplier", () => {
  test("records a name, a phone, an optional NIT, and notes", async () => {
    const { ports } = await inMemoryCore();

    const result = await recordSupplier(ports, administrator, andina);

    expect(result).toMatchObject({
      ok: true,
      supplier: {
        details: {
          name: "Distribuidora Andina",
          phone: "3105551234",
          nit: "900123456-7",
          notes: null,
        },
      },
    });
    expect((await listSuppliers(ports)).map((s) => s.details.name)).toEqual([
      "Distribuidora Andina",
    ]);
  });

  test("needs a name and a valid phone", async () => {
    const { ports } = await inMemoryCore();

    expect(
      await recordSupplier(ports, administrator, { ...andina, name: " " }),
    ).toEqual({ ok: false, error: { kind: "NameMissing" } });
    expect(
      await recordSupplier(ports, administrator, { ...andina, phone: "" }),
    ).toEqual({ ok: false, error: { kind: "PhoneMissing" } });
    expect(
      await recordSupplier(ports, administrator, { ...andina, phone: "12" }),
    ).toEqual({ ok: false, error: { kind: "PhoneInvalid" } });
  });

  test("is managed by the Administrator alone", async () => {
    const { ports } = await inMemoryCore();

    expect(await recordSupplier(ports, seller, andina)).toEqual({
      ok: false,
      error: { kind: "AdministratorOnly" },
    });
    expect(await listSuppliers(ports)).toEqual([]);
  });

  test("keeps every edit in its change history", async () => {
    const clock = fixedClock("2026-12-15T14:00:00Z");
    const { ports } = await inMemoryCore(clock);
    const recorded = await recordSupplier(ports, administrator, andina);
    if (!recorded.ok) throw new Error("No Supplier.");
    const supplierId = recorded.supplier.id;

    clock.set("2026-12-16T14:00:00Z");
    const edit = { ...andina, supplierId, notes: "Entrega los martes" };
    expect(await editSupplier(ports, administrator, edit)).toEqual({
      ok: true,
    });
    expect(await editSupplier(ports, administrator, edit)).toEqual({
      ok: false,
      error: { kind: "NothingChanged" },
    });
    expect(
      await editSupplier(ports, seller, { ...edit, notes: "Otra" }),
    ).toEqual({ ok: false, error: { kind: "AdministratorOnly" } });

    const [supplier] = await listSuppliers(ports);
    expect(supplier?.details.notes).toBe("Entrega los martes");
    expect(
      supplier?.history.map(({ change, at, details }) => ({
        change,
        at,
        notes: details.notes,
      })),
    ).toEqual([
      { change: "recorded", at: new Date("2026-12-15T14:00:00Z"), notes: null },
      {
        change: "edited",
        at: new Date("2026-12-16T14:00:00Z"),
        notes: "Entrega los martes",
      },
    ]);
  });
});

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

/** A Store with a Supplier and two Products, at 9:00 in Bogota. */
async function store() {
  const clock = fixedClock("2026-12-15T14:00:00Z");
  const { ports } = await inMemoryCore(clock);
  const product = async (
    name: string,
    extra: Partial<NewProductInput> = {},
  ) => {
    const created = await createProduct(ports, administrator, {
      ...blank,
      name,
      ...extra,
    });
    if (!created.ok) throw new Error("No Product.");
    return created.product.id;
  };
  const supplier = await recordSupplier(ports, administrator, andina);
  if (!supplier.ok) throw new Error("No Supplier.");
  return {
    ports,
    clock,
    supplierId: supplier.supplier.id,
    fridge: await product("Nevera Haceb 260 L", { referencePrice: 1_500_000 }),
    tv: await product("Televisor LG 50", { serialized: true }),
  };
}

async function stockOf(ports: Ports, productId: string) {
  return (await listStock(ports)).find((s) => s.productId === productId);
}

function line(productId: string, quantity: number, unitCost: number) {
  return { product: { id: productId }, quantity, unitCost };
}

describe("a Purchase", () => {
  test("adds to a counted Product's Stock at once and creates one Payable", async () => {
    const { ports, clock, supplierId, fridge } = await store();
    await recordStockCount(ports, administrator, {
      lines: [{ productId: fridge, counted: 3, notedAt: clock.now() }],
    });

    clock.set("2026-12-15T16:00:00Z");
    const result = await recordPurchase(ports, administrator, {
      supplierId,
      dueDate: "2027-01-15",
      lines: [line(fridge, 2, 1_100_000)],
    });

    expect(result).toMatchObject({
      ok: true,
      purchase: {
        supplierId,
        recordedBy: administrator.userId,
        recordedAt: new Date("2026-12-15T16:00:00Z"),
        dueDate: "2027-01-15",
        lines: [
          {
            productId: fridge,
            quantity: 2,
            unitCost: 1_100_000,
            serials: [],
            newProduct: false,
          },
        ],
        total: 2_200_000,
      },
    });
    expect((await stockOf(ports, fridge))?.quantity).toBe(5);
    if (!result.ok) return;
    expect(await listPurchases(ports)).toEqual([result.purchase]);
    expect(await listPayables(ports)).toMatchObject([
      {
        purchaseId: result.purchase.id,
        supplierId,
        recordedAt: new Date("2026-12-15T16:00:00Z"),
        amount: 2_200_000,
        balance: 2_200_000,
        dueDate: "2027-01-15",
      },
    ]);
  });

  test("may leave its Payable without a due date", async () => {
    const { ports, supplierId, fridge } = await store();

    await recordPurchase(ports, administrator, {
      supplierId,
      dueDate: null,
      lines: [line(fridge, 1, 900_000)],
    });

    expect(await listPayables(ports)).toMatchObject([
      { amount: 900_000, dueDate: null },
    ]);
  });

  test("gives a Product first created in it a known Stock", async () => {
    const { ports, supplierId } = await store();

    const result = await recordPurchase(ports, administrator, {
      supplierId,
      dueDate: null,
      lines: [
        {
          product: { name: " Microondas Samsung 20 L ", serialized: false },
          quantity: 4,
          unitCost: 250_000,
          referencePrice: 390_000,
        },
      ],
    });

    if (!result.ok) throw new Error("No Purchase.");
    const [received] = result.purchase.lines;
    expect(received?.newProduct).toBe(true);
    const product = (await listProducts(ports)).find(
      (candidate) => candidate.id === received?.productId,
    );
    expect(product?.details.name).toBe("Microondas Samsung 20 L");
    expect(product).toMatchObject({ referencePrice: 390_000 });
    expect((await stockOf(ports, product?.id ?? ""))?.quantity).toBe(4);
    expect((await countingProgress(ports)).counted).toBe(1);
  });

  test("keeps an Uncounted Product Uncounted and suggests counting it", async () => {
    const { ports, supplierId, fridge } = await store();

    await recordPurchase(ports, administrator, {
      supplierId,
      dueDate: null,
      lines: [line(fridge, 2, 1_100_000)],
    });

    expect((await stockOf(ports, fridge))?.quantity).toBeNull();
    expect((await countingProgress(ports)).suggested).toEqual([
      { productId: fridge, moved: 2 },
    ]);
  });

  test("is added on top of a count noted before it and applied after it", async () => {
    const { ports, clock, supplierId, tv } = await store();
    const notedAt = clock.now();
    clock.set("2026-12-15T15:00:00Z");
    await recordPurchase(ports, administrator, {
      supplierId,
      dueDate: null,
      lines: [{ ...line(tv, 2, 1_000_000), serials: ["tv50-0200"] }],
    });

    clock.set("2026-12-15T16:00:00Z");
    await recordStockCount(ports, administrator, {
      lines: [{ productId: tv, counted: 1, serials: ["TV50-0100"], notedAt }],
    });

    expect(await stockOf(ports, tv)).toMatchObject({
      quantity: 3,
      serials: ["TV50-0100", "TV50-0200"],
      pendingSerials: 1,
    });
    const [count] = await listStockCounts(ports);
    expect(count?.lines[0]?.status).toEqual({ state: "applied", stock: 3 });
  });

  test("records each serialized unit's serial, or leaves it pending", async () => {
    const { ports, clock, supplierId, tv } = await store();
    await recordStockCount(ports, administrator, {
      lines: [
        {
          productId: tv,
          counted: 1,
          serials: ["TV50-0001"],
          notedAt: clock.now(),
        },
      ],
    });

    const result = await recordPurchase(ports, administrator, {
      supplierId,
      dueDate: null,
      lines: [
        { ...line(tv, 3, 1_000_000), serials: [" tv50-0091", "", "TV50-0093"] },
      ],
    });

    expect(result).toMatchObject({
      ok: true,
      purchase: { lines: [{ serials: ["TV50-0091", "TV50-0093"] }] },
    });
    expect(await stockOf(ports, tv)).toMatchObject({
      quantity: 4,
      serials: ["TV50-0001", "TV50-0091", "TV50-0093"],
      pendingSerials: 1,
    });
  });

  test("records the serials of a new Serialized Product", async () => {
    const { ports, supplierId } = await store();

    const result = await recordPurchase(ports, administrator, {
      supplierId,
      dueDate: null,
      lines: [
        {
          product: { name: "Lavadora LG 17 kg", serialized: true },
          quantity: 2,
          unitCost: 1_300_000,
          serials: ["wm-1"],
        },
      ],
    });

    if (!result.ok) throw new Error("No Purchase.");
    const productId = result.purchase.lines[0]?.productId ?? "";
    expect(
      (await listProducts(ports)).find((p) => p.id === productId)?.serialized,
    ).toBe(true);
    expect(await stockOf(ports, productId)).toMatchObject({
      quantity: 2,
      serials: ["WM-1"],
      pendingSerials: 1,
    });
  });

  test("lets the Administrator update the Reference Price, and shows the previous cost", async () => {
    const { ports, clock, supplierId, fridge } = await store();
    await recordPurchase(ports, administrator, {
      supplierId,
      dueDate: null,
      lines: [line(fridge, 1, 1_000_000)],
    });
    expect(
      Object.fromEntries(lastUnitCosts(await listPurchases(ports))),
    ).toMatchObject({
      [fridge]: 1_000_000,
    });

    clock.set("2026-12-16T14:00:00Z");
    await recordPurchase(ports, administrator, {
      supplierId,
      dueDate: null,
      lines: [{ ...line(fridge, 1, 1_150_000), referencePrice: 1_700_000 }],
    });

    expect(
      Object.fromEntries(lastUnitCosts(await listPurchases(ports))),
    ).toMatchObject({
      [fridge]: 1_150_000,
    });
    const product = (await listProducts(ports)).find((p) => p.id === fridge);
    expect(product).toMatchObject({ referencePrice: 1_700_000 });
    expect(product?.history.at(-1)).toMatchObject({
      change: "referencePriceSet",
      price: 1_700_000,
    });
  });

  test("leaves the Reference Price alone when it is unchanged", async () => {
    const { ports, supplierId, fridge } = await store();

    const result = await recordPurchase(ports, administrator, {
      supplierId,
      dueDate: null,
      lines: [{ ...line(fridge, 1, 1_000_000), referencePrice: 1_500_000 }],
    });

    expect(result.ok).toBe(true);
    const product = (await listProducts(ports)).find((p) => p.id === fridge);
    expect(product?.history.map(({ change }) => change)).toEqual([
      "created",
      "referencePriceSet",
    ]);
  });

  test("is recorded with costs by the Administrator alone", async () => {
    const { ports, supplierId, fridge } = await store();

    expect(
      await recordPurchase(ports, seller, {
        supplierId,
        dueDate: null,
        lines: [line(fridge, 1, 1_000_000)],
      }),
    ).toEqual({ ok: false, error: { kind: "AdministratorOnly" } });
    expect(await listPurchases(ports)).toEqual([]);
  });

  test("refuses what it cannot record, recording nothing", async () => {
    const { ports, supplierId, fridge, tv } = await store();
    const attempt = (
      lines: PurchaseLineInput[],
      extra: { supplierId?: string; dueDate?: string | null } = {},
    ) =>
      recordPurchase(ports, administrator, {
        supplierId,
        dueDate: null,
        lines,
        ...extra,
      });

    expect(await attempt([])).toEqual({
      ok: false,
      error: { kind: "NothingReceived" },
    });
    expect(
      await attempt([line(fridge, 1, 1)], { supplierId: "nobody" }),
    ).toEqual({ ok: false, error: { kind: "SupplierNotFound" } });
    expect(await attempt([line(fridge, 0, 1_000)])).toEqual({
      ok: false,
      error: { kind: "QuantityNotWholeNumber" },
    });
    expect(await attempt([line(fridge, 1, 0)])).toEqual({
      ok: false,
      error: { kind: "UnitCostMissing" },
    });
    expect(await attempt([line(fridge, 1, 1), line(fridge, 2, 1)])).toEqual({
      ok: false,
      error: { kind: "ProductReceivedTwice" },
    });
    expect(await attempt([line("missing", 1, 1)])).toEqual({
      ok: false,
      error: { kind: "ProductNotFound" },
    });
    expect(
      await attempt([
        { product: { name: " ", serialized: false }, quantity: 1, unitCost: 1 },
      ]),
    ).toEqual({ ok: false, error: { kind: "NameMissing" } });
    expect(await attempt([{ ...line(tv, 1, 1), serials: ["A", "B"] }])).toEqual(
      {
        ok: false,
        error: { kind: "MoreSerialsThanUnits", productId: tv },
      },
    );
    expect(await attempt([{ ...line(fridge, 1, 1), serials: ["A"] }])).toEqual({
      ok: false,
      error: { kind: "ProductNotSerialized", productId: fridge },
    });
    expect(
      await attempt([{ ...line(fridge, 1, 1), referencePrice: 0 }]),
    ).toEqual({ ok: false, error: { kind: "PriceNotPositivePesos" } });
    expect(
      await attempt([line(fridge, 1, 1)], { dueDate: "2027-02-30" }),
    ).toEqual({ ok: false, error: { kind: "DueDateInvalid" } });
    expect(await listPurchases(ports)).toEqual([]);
    expect(await listProducts(ports)).toHaveLength(2);
  });
});

describe("a Seller's receipt", () => {
  test("adds Stock at once and leaves the Purchase pending costs, with no Payable", async () => {
    const { ports, clock, supplierId, fridge, tv } = await store();
    await recordStockCount(ports, administrator, {
      lines: [{ productId: fridge, counted: 3, notedAt: clock.now() }],
    });

    clock.set("2026-12-15T16:00:00Z");
    const result = await recordPurchaseWithoutCosts(ports, seller, {
      supplierId,
      lines: [
        { product: { id: fridge }, quantity: 2 },
        { product: { id: tv }, quantity: 2, serials: ["tv50-0200"] },
        {
          product: { name: "Microondas Samsung", serialized: false },
          quantity: 4,
        },
      ],
    });

    expect(result).toMatchObject({
      ok: true,
      purchase: {
        supplierId,
        recordedBy: seller.userId,
        recordedAt: new Date("2026-12-15T16:00:00Z"),
        dueDate: null,
        pendingCosts: true,
        total: null,
        lines: [
          { productId: fridge, quantity: 2, unitCost: null, serials: [] },
          {
            productId: tv,
            quantity: 2,
            unitCost: null,
            serials: ["TV50-0200"],
          },
          { quantity: 4, unitCost: null, newProduct: true },
        ],
      },
    });
    if (!result.ok) return;
    const oven = result.purchase.lines[2]?.productId ?? "";
    expect((await stockOf(ports, fridge))?.quantity).toBe(5);
    expect((await stockOf(ports, oven))?.quantity).toBe(4);
    expect((await stockOf(ports, tv))?.quantity).toBeNull();
    expect(
      (await listProducts(ports)).find((p) => p.id === oven),
    ).toMatchObject({ referencePrice: null, serialized: false });
    expect(await listPurchases(ports)).toEqual([result.purchase]);
    expect(await listPayables(ports)).toEqual([]);
    expect(lastUnitCosts(await listPurchases(ports)).size).toBe(0);
  });

  test("refuses what it cannot record, recording nothing", async () => {
    const { ports, supplierId, fridge } = await store();

    expect(
      await recordPurchaseWithoutCosts(ports, seller, {
        supplierId,
        lines: [],
      }),
    ).toEqual({ ok: false, error: { kind: "NothingReceived" } });
    expect(
      await recordPurchaseWithoutCosts(ports, seller, {
        supplierId: "nobody",
        lines: [{ product: { id: fridge }, quantity: 1 }],
      }),
    ).toEqual({ ok: false, error: { kind: "SupplierNotFound" } });
    expect(
      await recordPurchaseWithoutCosts(ports, seller, {
        supplierId,
        lines: [{ product: { id: fridge }, quantity: 0 }],
      }),
    ).toEqual({ ok: false, error: { kind: "QuantityNotWholeNumber" } });
    // Only the Administrator makes a Product Serialized.
    expect(
      await recordPurchaseWithoutCosts(ports, seller, {
        supplierId,
        lines: [
          { product: { name: "Lavadora", serialized: true }, quantity: 1 },
        ],
      }),
    ).toEqual({ ok: false, error: { kind: "AdministratorOnly" } });
    expect(await listPurchases(ports)).toEqual([]);
    expect(await listProducts(ports)).toHaveLength(2);
  });
});

/** A Store where a Seller received the Nevera and the Televisor without costs. */
async function receivedWithoutCosts() {
  const { ports, clock, supplierId, fridge, tv } = await store();
  const result = await recordPurchaseWithoutCosts(ports, seller, {
    supplierId,
    lines: [
      { product: { id: fridge }, quantity: 2 },
      { product: { id: tv }, quantity: 1 },
    ],
  });
  if (!result.ok) throw new Error("No receipt.");
  return {
    ports,
    clock,
    supplierId,
    fridge,
    tv,
    purchaseId: result.purchase.id,
  };
}

describe("completing a Purchase pending costs", () => {
  test("records each unit cost and creates its Payable", async () => {
    const { ports, clock, supplierId, fridge, tv, purchaseId } =
      await receivedWithoutCosts();

    clock.set("2026-12-16T14:00:00Z");
    const result = await completePurchaseCosts(ports, administrator, {
      purchaseId,
      dueDate: "2027-01-15",
      lines: [
        { productId: fridge, unitCost: 1_100_000, referencePrice: 1_600_000 },
        { productId: tv, unitCost: 1_000_000 },
      ],
    });

    expect(result).toEqual({ ok: true });
    const [purchase] = await listPurchases(ports);
    expect(purchase).toMatchObject({
      id: purchaseId,
      recordedBy: seller.userId,
      dueDate: "2027-01-15",
      pendingCosts: false,
      costsCompleted: {
        by: administrator.userId,
        at: new Date("2026-12-16T14:00:00Z"),
      },
      lines: [
        { productId: fridge, unitCost: 1_100_000 },
        { productId: tv, unitCost: 1_000_000 },
      ],
      total: 3_200_000,
    });
    expect(await listPayables(ports)).toMatchObject([
      {
        purchaseId,
        supplierId,
        recordedAt: new Date("2026-12-15T14:00:00Z"),
        amount: 3_200_000,
        balance: 3_200_000,
        dueDate: "2027-01-15",
      },
    ]);
    expect(
      Object.fromEntries(lastUnitCosts(await listPurchases(ports))),
    ).toMatchObject({ [fridge]: 1_100_000, [tv]: 1_000_000 });
    expect(
      (await listProducts(ports)).find((p) => p.id === fridge),
    ).toMatchObject({ referencePrice: 1_600_000 });
    // Stock was added when the goods arrived, not again now.
    expect((await stockOf(ports, fridge))?.quantity).toBeNull();
    expect((await countingProgress(ports)).suggested).toContainEqual({
      productId: fridge,
      moved: 2,
    });
  });

  test("is the Administrator's alone, once, with every unit cost", async () => {
    const { ports, supplierId, fridge, tv, purchaseId } =
      await receivedWithoutCosts();
    const costs = [
      { productId: fridge, unitCost: 1_100_000 },
      { productId: tv, unitCost: 1_000_000 },
    ];
    const attempt = (
      extra: Partial<Parameters<typeof completePurchaseCosts>[2]> = {},
      actor = administrator,
    ) =>
      completePurchaseCosts(ports, actor, {
        purchaseId,
        dueDate: null,
        lines: costs,
        ...extra,
      });

    expect(await attempt({}, seller)).toEqual({
      ok: false,
      error: { kind: "AdministratorOnly" },
    });
    expect(await attempt({ purchaseId: "missing" })).toEqual({
      ok: false,
      error: { kind: "PurchaseNotFound" },
    });
    expect(await attempt({ lines: costs.slice(0, 1) })).toEqual({
      ok: false,
      error: { kind: "UnitCostMissing" },
    });
    expect(
      await attempt({ lines: [costs[0]!, { productId: tv, unitCost: 0 }] }),
    ).toEqual({ ok: false, error: { kind: "UnitCostMissing" } });
    expect(
      await attempt({ lines: [...costs, { productId: "other", unitCost: 1 }] }),
    ).toEqual({ ok: false, error: { kind: "ProductNotFound" } });
    expect(
      await attempt({
        lines: [{ ...costs[0]!, referencePrice: 0 }, costs[1]!],
      }),
    ).toEqual({ ok: false, error: { kind: "PriceNotPositivePesos" } });
    expect(await attempt({ dueDate: "2027-02-30" })).toEqual({
      ok: false,
      error: { kind: "DueDateInvalid" },
    });
    expect(await listPayables(ports)).toEqual([]);

    expect(await attempt()).toEqual({ ok: true });
    expect(await attempt()).toEqual({
      ok: false,
      error: { kind: "CostsAlreadyComplete" },
    });
    const recorded = await recordPurchase(ports, administrator, {
      supplierId,
      dueDate: null,
      lines: [line(fridge, 1, 1_000_000)],
    });
    if (!recorded.ok) throw new Error("No Purchase.");
    expect(await attempt({ purchaseId: recorded.purchase.id })).toEqual({
      ok: false,
      error: { kind: "CostsAlreadyComplete" },
    });
  });
});
