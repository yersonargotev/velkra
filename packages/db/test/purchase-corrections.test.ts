import { describe, expect, test } from "bun:test";

import { listCashMovements } from "@velkra/core/cash";
import { createProduct, type NewProductInput } from "@velkra/core/catalog";
import { reviewList } from "@velkra/core/oversight";
import {
  applySupplierAdvance,
  completePurchaseCosts,
  listPayables,
  listPurchases,
  listSupplierAdvances,
  payablesOverview,
  recordPurchase,
  recordPurchaseWithoutCosts,
  recordSupplier,
  recordSupplierPayment,
  recordSupplierReturn,
  voidPurchase,
} from "@velkra/core/purchasing";
import { adjustStock, listStock, recordStockCount } from "@velkra/core/stock";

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
 * A Store at 9:00 in Bogota with the Supplier Andina, a fridge counted at 3,
 * a Serialized TV, and a Purchase from Andina of two fridges at $ 1.000.000.
 */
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
  const supplier = await recordSupplier(ports, administrator, {
    name: "Distribuidora Andina",
    phone: "3105551234",
    nit: "",
    notes: "",
  });
  if (!supplier.ok) throw new Error("No Supplier.");
  const andina = supplier.supplier.id;
  const fridge = await product("Nevera Haceb 260 L", {
    referencePrice: 1_500_000,
  });
  const tv = await product("Televisor LG 50", { serialized: true });
  await recordStockCount(ports, administrator, {
    lines: [{ productId: fridge, counted: 3, notedAt: clock.now() }],
  });
  const purchase = async (
    lines: { productId: string; quantity: number; serials?: string[] }[],
    unitCost = 1_000_000,
  ) => {
    const recorded = await recordPurchase(ports, administrator, {
      supplierId: andina,
      dueDate: null,
      lines: lines.map(({ productId, ...line }) => ({
        product: { id: productId },
        unitCost,
        ...line,
      })),
    });
    if (!recorded.ok) throw new Error(`No Purchase: ${recorded.error.kind}`);
    return recorded.purchase.id;
  };
  clock.set("2026-12-15T15:00:00Z");
  const purchaseId = await purchase([{ productId: fridge, quantity: 2 }]);
  const readStock = () => listStock(ports);
  return { ports, clock, andina, fridge, tv, purchase, purchaseId, readStock };
}

type Store = Awaited<ReturnType<typeof store>>;

async function stockOf({ ports }: Store, productId: string) {
  return (await listStock(ports)).find((s) => s.productId === productId);
}

async function payableOf({ ports }: Store, purchaseId: string) {
  return (await listPayables(ports)).find((p) => p.purchaseId === purchaseId);
}

async function purchaseOf({ ports }: Store, purchaseId: string) {
  return (await listPurchases(ports)).find(({ id }) => id === purchaseId);
}

describe("a Supplier Return", () => {
  test("removes products from Stock and reduces that Purchase's Payable", async () => {
    const s = await store();
    s.clock.set("2026-12-16T15:00:00Z");

    const result = await recordSupplierReturn(
      s.ports,
      administrator,
      {
        purchaseId: s.purchaseId,
        lines: [{ productId: s.fridge, quantity: 1 }],
      },
      s.readStock,
    );

    expect(result).toMatchObject({
      ok: true,
      supplierReturn: {
        value: 1_000_000,
        credited: 1_000_000,
        beyondPayable: 0,
      },
    });
    expect(await stockOf(s, s.fridge)).toMatchObject({ quantity: 4 });
    expect(await payableOf(s, s.purchaseId)).toMatchObject({
      amount: 2_000_000,
      paid: 0,
      returned: 1_000_000,
      balance: 1_000_000,
      returns: [
        {
          value: 1_000_000,
          credited: 1_000_000,
          by: administrator.userId,
          at: new Date("2026-12-16T15:00:00Z"),
        },
      ],
    });
    expect((await purchaseOf(s, s.purchaseId))?.returns).toMatchObject([
      {
        by: administrator.userId,
        at: new Date("2026-12-16T15:00:00Z"),
        lines: [{ productId: s.fridge, quantity: 1, serials: [] }],
      },
    ]);
  });

  test("never takes the Payable below zero: money returned beyond it enters only when received, as Other Income", async () => {
    const s = await store();
    await recordSupplierPayment(s.ports, administrator, {
      supplierId: s.andina,
      payableId: s.purchaseId,
      amount: 1_800_000,
      source: { kind: "outside", paidBy: "Marta" },
    });

    const result = await recordSupplierReturn(
      s.ports,
      administrator,
      {
        purchaseId: s.purchaseId,
        lines: [{ productId: s.fridge, quantity: 1 }],
      },
      s.readStock,
    );

    expect(result).toMatchObject({
      ok: true,
      supplierReturn: {
        value: 1_000_000,
        credited: 200_000,
        beyondPayable: 800_000,
      },
    });
    expect(await payableOf(s, s.purchaseId)).toMatchObject({
      paid: 1_800_000,
      returned: 200_000,
      balance: 0,
    });
    // No Supplier credit and no money moved: what the Supplier hands back
    // is recorded as Other Income once it arrives.
    expect(await listSupplierAdvances(s.ports)).toEqual([]);
    expect(await listCashMovements(s.ports)).toEqual([]);
  });

  test("sends serialized units back by their serial", async () => {
    const s = await store();
    const received = await s.purchase([
      { productId: s.tv, quantity: 3, serials: ["TV-1", "TV-2"] },
    ]);
    const back = (quantity: number, serials: string[]) =>
      recordSupplierReturn(
        s.ports,
        administrator,
        {
          purchaseId: received,
          lines: [{ productId: s.tv, quantity, serials }],
        },
        s.readStock,
      );

    expect(await back(1, ["TV-9"])).toEqual({
      ok: false,
      error: { kind: "SerialNotReturnable", serial: "TV-9" },
    });
    // One unit came without a serial; the other two are named.
    expect(await back(2, [])).toEqual({
      ok: false,
      error: { kind: "SerialMissing", productId: s.tv },
    });
    expect(await back(2, ["tv-1 "])).toMatchObject({ ok: true });
    expect(await stockOf(s, s.tv)).toMatchObject({
      serials: ["TV-2"],
      pendingSerials: 0,
    });
    expect(await back(1, ["TV-1"])).toEqual({
      ok: false,
      error: { kind: "SerialNotReturnable", serial: "TV-1" },
    });
    expect(await back(1, [])).toEqual({
      ok: false,
      error: { kind: "SerialMissing", productId: s.tv },
    });
  });

  test("is the Administrator's alone and refuses what it cannot record, recording nothing", async () => {
    const s = await store();
    const back = (
      lines: { productId: string; quantity: number }[],
      actor = administrator,
      purchaseId = s.purchaseId,
    ) =>
      recordSupplierReturn(s.ports, actor, { purchaseId, lines }, s.readStock);

    expect(await back([{ productId: s.fridge, quantity: 1 }], seller)).toEqual({
      ok: false,
      error: { kind: "AdministratorOnly" },
    });
    expect(
      await back([{ productId: s.fridge, quantity: 1 }], administrator, "nope"),
    ).toEqual({ ok: false, error: { kind: "PurchaseNotFound" } });
    expect(await back([])).toEqual({
      ok: false,
      error: { kind: "NothingReturned" },
    });
    expect(await back([{ productId: s.fridge, quantity: 0 }])).toEqual({
      ok: false,
      error: { kind: "QuantityNotWholeNumber" },
    });
    expect(await back([{ productId: s.tv, quantity: 1 }])).toEqual({
      ok: false,
      error: { kind: "ProductNotInPurchase" },
    });
    expect(
      await back([
        { productId: s.fridge, quantity: 1 },
        { productId: s.fridge, quantity: 1 },
      ]),
    ).toEqual({ ok: false, error: { kind: "ProductReturnedTwice" } });
    expect(await back([{ productId: s.fridge, quantity: 3 }])).toEqual({
      ok: false,
      error: { kind: "MoreThanReceived", productId: s.fridge, left: 2 },
    });
    expect(await stockOf(s, s.fridge)).toMatchObject({ quantity: 5 });

    await back([{ productId: s.fridge, quantity: 1 }]);
    expect(await back([{ productId: s.fridge, quantity: 2 }])).toEqual({
      ok: false,
      error: { kind: "MoreThanReceived", productId: s.fridge, left: 1 },
    });
  });

  test("from a Purchase pending costs lowers its Payable once the costs are completed", async () => {
    const s = await store();
    const receipt = await recordPurchaseWithoutCosts(s.ports, seller, {
      supplierId: s.andina,
      lines: [{ product: { id: s.fridge }, quantity: 2 }],
    });
    if (!receipt.ok) throw new Error("No receipt.");
    const purchaseId = receipt.purchase.id;

    expect(
      await recordSupplierReturn(
        s.ports,
        administrator,
        { purchaseId, lines: [{ productId: s.fridge, quantity: 1 }] },
        s.readStock,
      ),
    ).toMatchObject({
      ok: true,
      supplierReturn: { value: null, credited: 0, beyondPayable: 0 },
    });
    await completePurchaseCosts(s.ports, administrator, {
      purchaseId,
      dueDate: null,
      lines: [{ productId: s.fridge, unitCost: 900_000 }],
    });

    expect(await payableOf(s, purchaseId)).toMatchObject({
      amount: 1_800_000,
      returned: 900_000,
      balance: 900_000,
    });
  });
});

/** What another Device recorded before learning of this one's records. */
function offline(s: Store, type: string, at: string, payload: unknown) {
  return s.ports.events.append({
    id: `offline-${at}`,
    type,
    domain: "purchasing",
    payload,
    corrects: type === "PurchaseVoided" ? s.purchaseId : null,
    userId: administrator.userId,
    deviceId: "device-b",
    deviceTime: new Date(at),
    authorization: null,
  });
}

describe("Supplier Returns and voids recorded offline", () => {
  test("never send back more than the Purchase received", async () => {
    const s = await store();
    await recordSupplierReturn(
      s.ports,
      administrator,
      {
        purchaseId: s.purchaseId,
        lines: [{ productId: s.fridge, quantity: 2 }],
      },
      s.readStock,
    );
    await offline(s, "SupplierReturnRecorded", "2026-12-16T15:00:00Z", {
      purchaseId: s.purchaseId,
      lines: [{ productId: s.fridge, quantity: 2, serials: [] }],
    });

    expect(await stockOf(s, s.fridge)).toMatchObject({ quantity: 3 });
    expect(await payableOf(s, s.purchaseId)).toMatchObject({
      returned: 2_000_000,
      balance: 0,
    });
    expect(
      (await purchaseOf(s, s.purchaseId))?.returns.map(({ lines }) => lines),
    ).toEqual([[{ productId: s.fridge, quantity: 2, serials: [] }], []]);
  });

  test("take each unit out once: a void takes what returns before it left, and a return after it takes nothing", async () => {
    const s = await store();
    s.clock.set("2026-12-16T16:00:00Z");
    await voidPurchase(
      s.ports,
      administrator,
      { purchaseId: s.purchaseId, reason: "Error" },
      s.readStock,
    );
    await offline(s, "SupplierReturnRecorded", "2026-12-16T15:00:00Z", {
      purchaseId: s.purchaseId,
      lines: [{ productId: s.fridge, quantity: 1, serials: [] }],
    });
    await offline(s, "SupplierReturnRecorded", "2026-12-16T17:00:00Z", {
      purchaseId: s.purchaseId,
      lines: [{ productId: s.fridge, quantity: 1, serials: [] }],
    });

    expect(await stockOf(s, s.fridge)).toMatchObject({ quantity: 3 });
    expect((await purchaseOf(s, s.purchaseId))?.voided?.lines).toEqual([
      { productId: s.fridge, quantity: 1, serials: [] },
    ]);
    expect(await payableOf(s, s.purchaseId)).toMatchObject({
      returned: 1_000_000,
      voided: { heldAsAdvance: 0 },
    });
  });
});

describe("a Purchase's void", () => {
  test("keeps the Purchase listed, takes its units out of Stock, and closes its Payable", async () => {
    const s = await store();
    s.clock.set("2026-12-16T15:00:00Z");

    const result = await voidPurchase(
      s.ports,
      administrator,
      { purchaseId: s.purchaseId, reason: " Costo equivocado " },
      s.readStock,
    );

    expect(result).toMatchObject({ ok: true, heldAsAdvance: 0 });
    expect(await purchaseOf(s, s.purchaseId)).toMatchObject({
      total: 2_000_000,
      lines: [{ productId: s.fridge, quantity: 2, unitCost: 1_000_000 }],
      voided: {
        reason: "Costo equivocado",
        by: administrator.userId,
        at: new Date("2026-12-16T15:00:00Z"),
      },
    });
    expect(await stockOf(s, s.fridge)).toMatchObject({ quantity: 3 });
    expect(await payableOf(s, s.purchaseId)).toMatchObject({
      voided: { heldAsAdvance: 0 },
      balance: 0,
    });
    const overview = payablesOverview(
      await listPayables(s.ports),
      await listSupplierAdvances(s.ports),
      s.clock.now(),
    );
    expect(Number(overview.total)).toBe(0);
    expect(
      await recordSupplierPayment(s.ports, administrator, {
        supplierId: s.andina,
        payableId: s.purchaseId,
        amount: 100_000,
        source: { kind: "register", method: "cash" },
      }),
    ).toEqual({ ok: false, error: { kind: "PurchaseVoided" } });
    expect(
      await recordSupplierReturn(
        s.ports,
        administrator,
        {
          purchaseId: s.purchaseId,
          lines: [{ productId: s.fridge, quantity: 1 }],
        },
        s.readStock,
      ),
    ).toEqual({ ok: false, error: { kind: "PurchaseVoided" } });
  });

  test("holds what was paid as the Supplier's advance, for the Purchase recorded again", async () => {
    const s = await store();
    await recordSupplierPayment(s.ports, administrator, {
      supplierId: s.andina,
      payableId: s.purchaseId,
      amount: 500_000,
      source: { kind: "register", method: "cash" },
    });

    expect(
      await voidPurchase(
        s.ports,
        administrator,
        { purchaseId: s.purchaseId, reason: "Eran dos neveras de otro precio" },
        s.readStock,
      ),
    ).toMatchObject({ ok: true, heldAsAdvance: 500_000 });
    expect(await listSupplierAdvances(s.ports)).toMatchObject([
      { supplierId: s.andina, held: 500_000 },
    ]);

    s.clock.set("2026-12-15T16:00:00Z");
    const again = await s.purchase(
      [{ productId: s.fridge, quantity: 2 }],
      900_000,
    );
    expect(
      await applySupplierAdvance(s.ports, administrator, {
        payableId: again,
        amount: 500_000,
      }),
    ).toEqual({ ok: true });
    expect(await payableOf(s, again)).toMatchObject({
      amount: 1_800_000,
      balance: 1_300_000,
    });
    expect(await stockOf(s, s.fridge)).toMatchObject({ quantity: 5 });
  });

  test("holds no advance for what the Supplier owes back beyond the Payable from its returns", async () => {
    const s = await store();
    await recordSupplierPayment(s.ports, administrator, {
      supplierId: s.andina,
      payableId: s.purchaseId,
      amount: 1_800_000,
      source: { kind: "outside", paidBy: "Marta" },
    });
    // $ 200.000 comes off the Payable; the Supplier owes $ 800.000 back.
    await recordSupplierReturn(
      s.ports,
      administrator,
      {
        purchaseId: s.purchaseId,
        lines: [{ productId: s.fridge, quantity: 1 }],
      },
      s.readStock,
    );

    expect(
      await voidPurchase(
        s.ports,
        administrator,
        { purchaseId: s.purchaseId, reason: "Error" },
        s.readStock,
      ),
    ).toMatchObject({ ok: true, heldAsAdvance: 1_000_000 });
    expect(await listSupplierAdvances(s.ports)).toMatchObject([
      { supplierId: s.andina, held: 1_000_000 },
    ]);
  });

  test("that would drive Stock negative requires a Stock Adjustment instead", async () => {
    const s = await store();
    // Four of the five fridges turn out missing.
    await adjustStock(s.ports, administrator, {
      productId: s.fridge,
      units: -4,
      reason: "No están",
    });
    const voiding = () =>
      voidPurchase(
        s.ports,
        administrator,
        { purchaseId: s.purchaseId, reason: "No llegó" },
        s.readStock,
      );

    expect(await voiding()).toEqual({
      ok: false,
      error: {
        kind: "StockWouldGoNegative",
        products: [{ productId: s.fridge, stock: 1, removing: 2 }],
      },
    });
    expect((await purchaseOf(s, s.purchaseId))?.voided).toBeNull();
    expect(await stockOf(s, s.fridge)).toMatchObject({ quantity: 1 });

    await adjustStock(s.ports, administrator, {
      productId: s.fridge,
      units: 1,
      reason: "Apareció una",
    });
    expect(await voiding()).toMatchObject({ ok: true });
    expect(await stockOf(s, s.fridge)).toMatchObject({ quantity: 0 });
  });

  test("takes out only the units not already sent back", async () => {
    const s = await store();
    await recordSupplierReturn(
      s.ports,
      administrator,
      {
        purchaseId: s.purchaseId,
        lines: [{ productId: s.fridge, quantity: 1 }],
      },
      s.readStock,
    );

    await voidPurchase(
      s.ports,
      administrator,
      { purchaseId: s.purchaseId, reason: "Error" },
      s.readStock,
    );

    expect(await stockOf(s, s.fridge)).toMatchObject({ quantity: 3 });
  });

  test("is the Administrator's alone, once, with a reason", async () => {
    const s = await store();
    const voiding = (actor = administrator, reason = "Error") =>
      voidPurchase(
        s.ports,
        actor,
        { purchaseId: s.purchaseId, reason },
        s.readStock,
      );

    expect(await voiding(seller)).toEqual({
      ok: false,
      error: { kind: "AdministratorOnly" },
    });
    expect(await voiding(administrator, " ")).toEqual({
      ok: false,
      error: { kind: "ReasonMissing" },
    });
    expect(
      await voidPurchase(
        s.ports,
        administrator,
        { purchaseId: "nope", reason: "Error" },
        s.readStock,
      ),
    ).toEqual({ ok: false, error: { kind: "PurchaseNotFound" } });
    expect(await voiding()).toMatchObject({ ok: true });
    expect(await voiding()).toEqual({
      ok: false,
      error: { kind: "AlreadyVoided" },
    });
  });

  test("of a Purchase pending costs takes it off the Review List, and its costs can no longer be completed", async () => {
    const s = await store();
    const receipt = await recordPurchaseWithoutCosts(s.ports, seller, {
      supplierId: s.andina,
      lines: [{ product: { id: s.fridge }, quantity: 1 }],
    });
    if (!receipt.ok) throw new Error("No receipt.");
    const purchaseId = receipt.purchase.id;

    await voidPurchase(
      s.ports,
      administrator,
      { purchaseId, reason: "Lo registró dos veces" },
      s.readStock,
    );

    expect(
      (await reviewList(s.ports)).filter(
        ({ flag }) => flag.reason === "PurchasePendingCosts",
      ),
    ).toEqual([]);
    expect(
      await completePurchaseCosts(s.ports, administrator, {
        purchaseId,
        dueDate: null,
        lines: [{ productId: s.fridge, unitCost: 900_000 }],
      }),
    ).toEqual({ ok: false, error: { kind: "PurchaseVoided" } });
  });

  test("recorded twice by two offline Devices takes its units out once", async () => {
    const s = await store();
    await voidPurchase(
      s.ports,
      administrator,
      { purchaseId: s.purchaseId, reason: "Error" },
      s.readStock,
    );
    // What a second Device recorded before learning of the first void.
    await s.ports.events.append({
      id: "voided-offline",
      type: "PurchaseVoided",
      domain: "purchasing",
      payload: {
        reason: "Otro motivo",
        lines: [{ productId: s.fridge, quantity: 2, serials: [] }],
      },
      corrects: s.purchaseId,
      userId: administrator.userId,
      deviceId: "device-b",
      deviceTime: new Date("2026-12-17T15:00:00Z"),
      authorization: null,
    });

    expect(await stockOf(s, s.fridge)).toMatchObject({ quantity: 3 });
    expect((await purchaseOf(s, s.purchaseId))?.voided?.reason).toBe("Error");
  });
});
