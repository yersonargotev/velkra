import { describe, expect, test } from "bun:test";

import {
  authorize,
  createFirstAdministrator,
  createUser,
} from "@velkra/core/access";
import { createTransferAccount } from "@velkra/core/cash";
import {
  createProduct,
  type NewProductInput,
  setReferencePrice,
} from "@velkra/core/catalog";
import {
  anonymizeCustomer,
  editCustomer,
  recordCustomer,
} from "@velkra/core/customers";
import { openDailyClose } from "@velkra/core/daily-close";
import type { Actor } from "@velkra/core/events";
import {
  changeLayawayProduct,
  type ChangeLayawayProductError,
  convertLayaway,
  type ConvertLayawayError,
  holdUntilDate,
  layawayState,
  listLayaways,
  openLayaway,
  type OpenLayawayError,
  recordInstallment,
  type RecordInstallmentError,
  renewLayaway,
  type RenewLayawayError,
} from "@velkra/core/layaways";
import { activityHistory } from "@velkra/core/oversight";
import { readPhoto } from "@velkra/core/photos";
import { receiptNumber } from "@velkra/core/receipts";
import {
  listPendingDeliveries,
  listSales,
  recordSale,
  setDiscountLimit,
} from "@velkra/core/sales";
import { listStock, recordStockCount } from "@velkra/core/stock";

import { fixedClock, inMemoryCore } from "./support";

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

const PHOTO = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

/**
 * A Store at 9:00 in Bogota on 15 December 2026: the Administrator Marta,
 * the Seller Beto, Nequi, a priced fridge and blender, an unpriced sofa, and
 * Laura, a Customer with an identity document.
 */
async function store() {
  const clock = fixedClock("2026-12-15T14:00:00Z");
  const { ports } = await inMemoryCore(clock);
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
  const product = async (name: string, referencePrice: number | null) => {
    const made = await createProduct(ports, marta, {
      ...blank,
      name,
      referencePrice,
    });
    if (!made.ok) throw new Error("No Product.");
    return made.product.id;
  };
  const customer = async (name: string, identityDocument: string) => {
    const recorded = await recordCustomer(ports, beto, {
      name,
      phone: "3001234567",
      address: "",
      identityDocument,
      dataConsent: true,
    });
    if (!recorded.ok) throw new Error("No Customer.");
    return recorded.customer.id;
  };
  const nequi = await createTransferAccount(ports, marta, { name: "Nequi" });
  if (!nequi.ok) throw new Error("No Nequi.");
  return {
    ports,
    clock,
    marta,
    beto,
    nequi: { transferAccountId: nequi.item.id },
    fridge: await product("Nevera Haceb 260 L", 1_500_000),
    blender: await product("Licuadora Oster", 200_000),
    sofa: await product("Sofá Roma", null),
    stove: await product("Estufa Mabe", 700_000),
    laura: await customer("Laura Gómez", "1020304050"),
    pedro: await customer("Pedro Ruiz", ""),
  };
}

type Store = Awaited<ReturnType<typeof store>>;

function cash(amount: number) {
  return { method: "cash", amount, evidencePhoto: null } as const;
}

/** Laura's Layaway of the fridge and two blenders at their Reference Prices: $ 1.900.000. */
async function lauraLayaway(s: Store) {
  const opened = await openLayaway(s.ports, s.beto, {
    customerId: s.laura,
    lines: [
      { productId: s.fridge, quantity: 1, heldPrice: 1_500_000 },
      { productId: s.blender, quantity: 2, heldPrice: 200_000 },
    ],
  });
  if (!opened.ok) throw new Error("The Layaway was refused.");
  return opened.layaway;
}

async function installment(s: Store, layawayId: string, amount: number) {
  const paid = await recordInstallment(s.ports, s.beto, {
    layawayId,
    payments: [cash(amount)],
  });
  if (!paid.ok) throw new Error("The Installment was refused.");
  return paid;
}

describe("opening a Layaway", () => {
  test("holds each line's price for five months for a Customer with an identity document", async () => {
    const s = await store();

    const layaway = await lauraLayaway(s);

    expect(layaway).toMatchObject({
      customerId: s.laura,
      lines: [
        {
          productId: s.fridge,
          quantity: 1,
          referencePrice: 1_500_000,
          heldPrice: 1_500_000,
        },
        {
          productId: s.blender,
          quantity: 2,
          referencePrice: 200_000,
          heldPrice: 200_000,
        },
      ],
      total: 1_900_000,
      holdUntil: "2027-05-15",
      installments: [],
      paid: 0,
      balance: 1_900_000,
      openedAt: new Date("2026-12-15T14:00:00Z"),
      openedBy: s.beto.userId,
      deviceId: "device-a",
      authorization: null,
    });
    expect(await listLayaways(s.ports)).toEqual([layaway]);
    expect(layawayState(layaway, new Date("2026-12-15T14:00:00Z"))).toBe(
      "active",
    );
  });

  test("holds until the same Bogota date five months on, or that month's last day", () => {
    // 9 p.m. on 31 Dec in Bogota is already 1 Jan in UTC.
    expect(holdUntilDate(new Date("2027-01-01T02:00:00Z"))).toBe("2027-05-31");
    expect(holdUntilDate(new Date("2026-09-30T15:00:00Z"))).toBe("2027-02-28");
    expect(holdUntilDate(new Date("2027-07-10T15:00:00Z"))).toBe("2027-12-10");
    expect(holdUntilDate(new Date("2027-08-10T15:00:00Z"))).toBe("2028-01-10");
  });

  test("reserves no Stock", async () => {
    const s = await store();
    await recordStockCount(s.ports, s.marta, {
      lines: [
        {
          productId: s.fridge,
          counted: 1,
          serials: [],
          notedAt: s.clock.now(),
        },
      ],
    });
    const before = await listStock(s.ports);

    await lauraLayaway(s);

    expect(await listStock(s.ports)).toEqual(before);
  });

  test("requires a Customer with an identity document", async () => {
    const s = await store();
    const open = async (customerId: string) => {
      const result = await openLayaway(s.ports, s.beto, {
        customerId,
        lines: [{ productId: s.blender, quantity: 1, heldPrice: 200_000 }],
      });
      return result.ok ? null : result.error.kind;
    };

    expect(await open("")).toBe("CustomerRequired");
    expect(await open("nobody")).toBe("CustomerNotFound");
    expect(await open(s.pedro)).toBe("IdentityDocumentMissing");
    await editCustomer(s.ports, s.beto, {
      customerId: s.pedro,
      name: "Pedro Ruiz",
      phone: "3001234567",
      address: "",
      identityDocument: "79111222",
    });
    expect(await open(s.pedro)).toBeNull();
    await anonymizeCustomer(s.ports, s.marta, { customerId: s.laura });
    expect(await open(s.laura)).toBe("CustomerAnonymized");
    expect(await listLayaways(s.ports)).toHaveLength(1);
  });

  test("refuses lines it cannot hold, recording nothing", async () => {
    const s = await store();
    const cases: [
      Parameters<typeof openLayaway>[2]["lines"],
      OpenLayawayError["kind"],
    ][] = [
      [[], "NoLines"],
      [
        [{ productId: s.blender, quantity: 0, heldPrice: 200_000 }],
        "QuantityNotWholeNumber",
      ],
      [
        [{ productId: s.blender, quantity: 1, heldPrice: 0 }],
        "PriceNotPositivePesos",
      ],
      [
        [{ productId: s.blender, quantity: 1, heldPrice: 1.5 }],
        "PriceNotPositivePesos",
      ],
      [
        [{ productId: "unknown", quantity: 1, heldPrice: 1 }],
        "ProductNotFound",
      ],
      [
        [{ productId: s.sofa, quantity: 1, heldPrice: 900_000 }],
        "ReferencePriceMissing",
      ],
    ];
    for (const [lines, kind] of cases) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one case at a time
      const result = await openLayaway(s.ports, s.beto, {
        customerId: s.laura,
        lines,
      });
      expect(result.ok ? null : result.error.kind).toBe(kind);
    }
    expect(await listLayaways(s.ports)).toEqual([]);
  });

  test("needs an Authorization for a Seller's held price beyond the Discount Limit", async () => {
    const s = await store();
    await setDiscountLimit(s.ports, s.marta, { percent: 5 });
    const lines = [{ productId: s.fridge, quantity: 1, heldPrice: 1_350_000 }];

    expect(
      await openLayaway(s.ports, s.beto, { customerId: s.laura, lines }),
    ).toEqual({
      ok: false,
      error: { kind: "DiscountBeyondLimit", limit: 5, productIds: [s.fridge] },
    });
    const approved = await authorize(s.ports, {
      pin: "4821",
      reason: "Cliente frecuente",
    });
    if (!approved.ok) throw new Error("Not authorized.");
    const authorized = await openLayaway(
      s.ports,
      { ...s.beto, authorization: approved.authorization },
      { customerId: s.laura, lines },
    );
    const own = await openLayaway(s.ports, s.marta, {
      customerId: s.laura,
      lines,
    });

    expect(authorized.ok && authorized.layaway.authorization).toEqual({
      authorizedBy: s.marta.userId,
      reason: "Cliente frecuente",
    });
    expect(own.ok && own.layaway.authorization).toBeNull();
  });

  test("shows in the Activity History", async () => {
    const s = await store();
    const layaway = await lauraLayaway(s);
    await installment(s, layaway.id, 100_000);

    const history = await activityHistory(s.ports, s.marta);
    const kinds = history.ok ? history.entries.map((entry) => entry.type) : [];
    expect(kinds).toContain("LayawayOpened");
    expect(kinds).toContain("InstallmentRecorded");
  });
});

describe("an Installment", () => {
  test("takes any amount, split across cash and Transfer Accounts with evidence", async () => {
    const s = await store();
    const layaway = await lauraLayaway(s);

    const paid = await recordInstallment(s.ports, s.beto, {
      layawayId: layaway.id,
      payments: [
        cash(37_500),
        { method: s.nequi, amount: 100_000, evidencePhoto: PHOTO },
      ],
    });

    if (!paid.ok) throw new Error("The Installment was refused.");
    const photoId = paid.installment.payments[1]?.evidencePhotoId ?? "";
    expect(await readPhoto(s.ports, photoId)).toBe(PHOTO);
    expect(paid.installment).toMatchObject({
      layawayId: layaway.id,
      payments: [
        { method: "cash", amount: 37_500, evidencePhotoId: null },
        {
          method: { id: s.nequi.transferAccountId, name: "Nequi" },
          amount: 100_000,
          evidencePhotoId: expect.any(String),
        },
      ],
      amount: 137_500,
      totalPaid: 137_500,
      balance: 1_762_500,
      receiptSeq: 1,
      recordedAt: new Date("2026-12-15T14:00:00Z"),
      recordedBy: s.beto.userId,
      deviceId: "device-a",
    });
    expect(paid.layaway).toMatchObject({ paid: 137_500, balance: 1_762_500 });
  });

  test("gives its Installment Receipt the amount paid, total paid, and balance at that point", async () => {
    const s = await store();
    const layaway = await lauraLayaway(s);
    await installment(s, layaway.id, 400_000);
    s.clock.set("2026-12-20T14:00:00Z");
    await installment(s, layaway.id, 500_000);

    const [listed] = await listLayaways(s.ports);
    expect(
      listed?.installments.map(({ amount, totalPaid, balance }) => ({
        amount: Number(amount),
        totalPaid: Number(totalPaid),
        balance: Number(balance),
      })),
    ).toEqual([
      { amount: 400_000, totalPaid: 400_000, balance: 1_500_000 },
      { amount: 500_000, totalPaid: 900_000, balance: 1_000_000 },
    ]);
  });

  test("is numbered in the Device's receipt sequence, which Sales Receipts share", async () => {
    const s = await store();
    const layaway = await lauraLayaway(s);
    const sale = await recordSale(s.ports, s.beto, {
      lines: [{ productId: s.blender, quantity: 1, unitPrice: 200_000 }],
      payments: [cash(200_000)],
    });
    const first = await installment(s, layaway.id, 100_000);
    const next = await recordSale(s.ports, s.beto, {
      lines: [{ productId: s.blender, quantity: 1, unitPrice: 200_000 }],
      payments: [cash(200_000)],
    });

    expect(sale.ok && sale.sale.receiptSeq).toBe(1);
    expect(first.installment.receiptSeq).toBe(2);
    expect(receiptNumber("A", first.installment.receiptSeq)).toBe("A-000002");
    expect(next.ok && next.sale.receiptSeq).toBe(3);
  });

  test("never pays more than the balance, and a Layaway paid in full takes no more", async () => {
    const s = await store();
    const layaway = await lauraLayaway(s);

    expect(
      await recordInstallment(s.ports, s.beto, {
        layawayId: layaway.id,
        payments: [cash(1_900_001)],
      }),
    ).toMatchObject({
      ok: false,
      error: { kind: "InstallmentExceedsBalance", balance: 1_900_000 },
    });
    const full = await installment(s, layaway.id, 1_900_000);
    expect(full.layaway).toMatchObject({ paid: 1_900_000, balance: 0 });
    expect(layawayState(full.layaway, new Date("2026-12-15T14:00:00Z"))).toBe(
      "paidInFull",
    );
    expect(
      await recordInstallment(s.ports, s.beto, {
        layawayId: layaway.id,
        payments: [cash(1)],
      }),
    ).toEqual({ ok: false, error: { kind: "LayawayPaidInFull" } });
  });

  test("refuses payments a Sale would refuse, recording nothing", async () => {
    const s = await store();
    const layaway = await lauraLayaway(s);
    const cases: [
      Parameters<typeof recordInstallment>[2]["payments"],
      RecordInstallmentError["kind"],
    ][] = [
      [[], "NoPayments"],
      [[cash(0)], "PaymentNotPositivePesos"],
      [[cash(1000), cash(2000)], "PaymentMethodRepeated"],
      [
        [
          {
            method: { transferAccountId: "unknown" },
            amount: 1000,
            evidencePhoto: null,
          },
        ],
        "TransferAccountUnavailable",
      ],
      [
        [{ method: "cash", amount: 1000, evidencePhoto: PHOTO }],
        "EvidenceOnCash",
      ],
      [
        [{ method: s.nequi, amount: 1000, evidencePhoto: "not a photo" }],
        "PhotoInvalid",
      ],
    ];
    for (const [payments, kind] of cases) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one case at a time
      const result = await recordInstallment(s.ports, s.beto, {
        layawayId: layaway.id,
        payments,
      });
      expect(result.ok ? null : result.error.kind).toBe(kind);
    }
    expect(
      await recordInstallment(s.ports, s.beto, {
        layawayId: "unknown",
        payments: [cash(1000)],
      }),
    ).toEqual({ ok: false, error: { kind: "LayawayNotFound" } });
    expect((await listLayaways(s.ports))[0]?.installments).toEqual([]);
  });
});

describe("a Layaway's state", () => {
  test("turns Expired after its hold date, still takes Installments, and keeps its hold date", async () => {
    const s = await store();
    const layaway = await lauraLayaway(s);

    // 11:59 p.m. on 15 May 2027 in Bogota is still within the hold.
    expect(layawayState(layaway, new Date("2027-05-16T04:59:00Z"))).toBe(
      "active",
    );
    expect(layawayState(layaway, new Date("2027-05-16T05:00:00Z"))).toBe(
      "expired",
    );
    s.clock.set("2027-06-01T14:00:00Z");
    const late = await installment(s, layaway.id, 300_000);

    expect(late.layaway.holdUntil).toBe("2027-05-15");
    expect(layawayState(late.layaway, s.clock.now())).toBe("expired");
    const rest = await installment(s, layaway.id, 1_600_000);
    expect(layawayState(rest.layaway, s.clock.now())).toBe("paidInFull");
  });
});

describe("the Daily Close", () => {
  test("shows Installment money per payment method, apart from Sales", async () => {
    const s = await store();
    const layaway = await lauraLayaway(s);
    await recordSale(s.ports, s.beto, {
      lines: [{ productId: s.blender, quantity: 1, unitPrice: 200_000 }],
      payments: [cash(200_000)],
    });
    await recordInstallment(s.ports, s.beto, {
      layawayId: layaway.id,
      payments: [
        cash(50_000),
        { method: s.nequi, amount: 70_000, evidencePhoto: null },
      ],
    });

    const open = await openDailyClose(s.ports);
    expect(
      open.methods.map(({ method, sources, expected }) => ({
        method: method === "cash" ? "cash" : method.name,
        sources,
        expected,
      })),
    ).toEqual([
      {
        method: "cash",
        sources: [
          { source: "sales", amount: 200_000 },
          { source: "installments", amount: 50_000 },
        ],
        expected: 250_000,
      },
      {
        method: "Nequi",
        sources: [{ source: "installments", amount: 70_000 }],
        expected: 70_000,
      },
    ]);
    expect(open.dates).toEqual([
      {
        date: "2026-12-15",
        saleCount: 1,
        sales: 200_000,
        installments: 120_000,
        movements: 0,
      },
    ]);
    expect(open.saleCount).toBe(1);
  });
});

/** Laura's Layaway with $ 300.000 paid, past its hold on 1 June 2027. */
async function expired(s: Store) {
  const layaway = await lauraLayaway(s);
  await installment(s, layaway.id, 300_000);
  s.clock.set("2027-06-01T14:00:00Z");
  return layaway;
}

describe("a Layaway Renewal", () => {
  test("keeps the Layaway and its history, holding new prices five months from the Renewal", async () => {
    const s = await store();
    const layaway = await expired(s);
    await setReferencePrice(s.ports, s.marta, {
      productId: s.fridge,
      price: 1_600_000,
    });

    const renewed = await renewLayaway(s.ports, s.beto, {
      layawayId: layaway.id,
      lines: [{ heldPrice: 1_600_000 }, { heldPrice: 200_000 }],
    });

    if (!renewed.ok) throw new Error("The Renewal was refused.");
    expect(renewed.layaway).toMatchObject({
      id: layaway.id,
      lines: [
        {
          productId: s.fridge,
          quantity: 1,
          referencePrice: 1_600_000,
          heldPrice: 1_600_000,
        },
        {
          productId: s.blender,
          quantity: 2,
          referencePrice: 200_000,
          heldPrice: 200_000,
        },
      ],
      total: 2_000_000,
      holdUntil: "2027-11-01",
      paid: 300_000,
      balance: 1_700_000,
      openedAt: new Date("2026-12-15T14:00:00Z"),
    });
    expect(renewed.layaway.installments).toHaveLength(1);
    expect(renewed.layaway.changes).toEqual([
      {
        kind: "renewal",
        id: expect.any(String),
        recordedAt: new Date("2027-06-01T14:00:00Z"),
        recordedBy: s.beto.userId,
        previousHoldUntil: "2027-05-15",
        holdUntil: "2027-11-01",
        previousLines: layaway.lines,
        lines: renewed.layaway.lines,
        authorization: null,
      },
    ]);
    expect(layawayState(renewed.layaway, s.clock.now())).toBe("active");
    expect(await listLayaways(s.ports)).toEqual([renewed.layaway]);
  });

  test("keeps a Product Change another Device made before it, synced later", async () => {
    const s = await store();
    const layaway = await expired(s);
    s.clock.set("2027-06-02T14:00:00Z");
    await renewLayaway(s.ports, s.marta, {
      layawayId: layaway.id,
      lines: [{ heldPrice: 1_500_000 }, { heldPrice: 180_000 }],
    });
    // Made offline on 1 June, before the Renewal, and synced after it.
    s.clock.set("2027-06-01T15:00:00Z");
    await changeLayawayProduct(
      s.ports,
      { ...s.beto, deviceId: "device-b" },
      { layawayId: layaway.id, lineIndex: 0, productId: s.stove, quantity: 1 },
    );

    const [listed] = await listLayaways(s.ports);
    expect(listed?.lines).toMatchObject([
      { productId: s.stove, quantity: 1, heldPrice: 700_000 },
      { productId: s.blender, quantity: 2, heldPrice: 180_000 },
    ]);
    expect(listed).toMatchObject({ total: 1_060_000, holdUntil: "2027-11-02" });
  });

  test("applies the Discount Limit to a Seller's new prices", async () => {
    const s = await store();
    const layaway = await expired(s);
    await setDiscountLimit(s.ports, s.marta, { percent: 5 });
    const lines = [{ heldPrice: 1_350_000 }, { heldPrice: 200_000 }];

    expect(
      await renewLayaway(s.ports, s.beto, { layawayId: layaway.id, lines }),
    ).toEqual({
      ok: false,
      error: { kind: "DiscountBeyondLimit", limit: 5, productIds: [s.fridge] },
    });
    const approved = await authorize(s.ports, {
      pin: "4821",
      reason: "Cliente frecuente",
    });
    if (!approved.ok) throw new Error("Not authorized.");
    const renewed = await renewLayaway(
      s.ports,
      { ...s.beto, authorization: approved.authorization },
      { layawayId: layaway.id, lines },
    );

    expect(renewed.ok && renewed.layaway.changes[0]).toMatchObject({
      kind: "renewal",
      authorization: {
        authorizedBy: s.marta.userId,
        reason: "Cliente frecuente",
      },
    });
  });

  test("renews only an Expired Layaway, with a positive price for each line", async () => {
    const s = await store();
    const layaway = await lauraLayaway(s);
    const renew = async (
      lines: { heldPrice: number }[],
    ): Promise<RenewLayawayError["kind"] | null> => {
      const result = await renewLayaway(s.ports, s.beto, {
        layawayId: layaway.id,
        lines,
      });
      return result.ok ? null : result.error.kind;
    };
    const prices = [{ heldPrice: 1_500_000 }, { heldPrice: 200_000 }];

    expect(await renew(prices)).toBe("LayawayNotExpired");
    s.clock.set("2027-06-01T14:00:00Z");
    expect(await renew([{ heldPrice: 1_500_000 }])).toBe("LinesDoNotMatch");
    expect(await renew([{ heldPrice: 0 }, { heldPrice: 200_000 }])).toBe(
      "PriceNotPositivePesos",
    );
    expect(
      await renewLayaway(s.ports, s.beto, {
        layawayId: "unknown",
        lines: prices,
      }),
    ).toEqual({ ok: false, error: { kind: "LayawayNotFound" } });
    await installment(s, layaway.id, 1_900_000);
    expect(await renew(prices)).toBe("LayawayNotExpired");
    expect((await listLayaways(s.ports))[0]?.changes).toEqual([]);
  });
});

describe("a Product Change on a Layaway", () => {
  test("replaces a line with another product at its Reference Price, keeping the money paid", async () => {
    const s = await store();
    const layaway = await lauraLayaway(s);
    await installment(s, layaway.id, 400_000);
    s.clock.set("2027-06-01T14:00:00Z");

    const changed = await changeLayawayProduct(s.ports, s.beto, {
      layawayId: layaway.id,
      lineIndex: 1,
      productId: s.stove,
      quantity: 1,
    });

    if (!changed.ok) throw new Error("The Product Change was refused.");
    const stove = {
      productId: s.stove,
      quantity: 1,
      referencePrice: 700_000,
      heldPrice: 700_000,
    };
    expect(changed.layaway).toMatchObject({
      lines: [layaway.lines[0], stove],
      total: 2_200_000,
      holdUntil: "2027-05-15",
      paid: 400_000,
      balance: 1_800_000,
      pendingRefund: 0,
    });
    expect(changed.layaway.changes).toMatchObject([
      {
        kind: "productChange",
        id: expect.any(String),
        recordedAt: new Date("2027-06-01T14:00:00Z"),
        recordedBy: s.beto.userId,
        lineIndex: 1,
        from: {
          productId: s.blender,
          quantity: 2,
          referencePrice: 200_000,
          heldPrice: 200_000,
        },
        to: stove,
      },
    ]);
    expect(await listLayaways(s.ports)).toEqual([changed.layaway]);
  });

  test("turns money paid beyond the new total into a pending Refund", async () => {
    const s = await store();
    const layaway = await lauraLayaway(s);
    await installment(s, layaway.id, 1_000_000);

    const changed = await changeLayawayProduct(s.ports, s.beto, {
      layawayId: layaway.id,
      lineIndex: 0,
      productId: s.blender,
      quantity: 1,
    });

    expect(changed.ok && changed.layaway).toMatchObject({
      total: 600_000,
      paid: 1_000_000,
      balance: 0,
      pendingRefund: 400_000,
    });
    expect(changed.ok && layawayState(changed.layaway, s.clock.now())).toBe(
      "paidInFull",
    );
    expect(
      await recordInstallment(s.ports, s.beto, {
        layawayId: layaway.id,
        payments: [cash(1)],
      }),
    ).toEqual({ ok: false, error: { kind: "LayawayPaidInFull" } });
  });

  test("refuses a change it cannot make, recording nothing", async () => {
    const s = await store();
    const layaway = await lauraLayaway(s);
    const change = async (
      input: Partial<Parameters<typeof changeLayawayProduct>[2]>,
    ): Promise<ChangeLayawayProductError["kind"] | null> => {
      const result = await changeLayawayProduct(s.ports, s.beto, {
        layawayId: layaway.id,
        lineIndex: 0,
        productId: s.stove,
        quantity: 1,
        ...input,
      });
      return result.ok ? null : result.error.kind;
    };

    expect(await change({ layawayId: "unknown" })).toBe("LayawayNotFound");
    expect(await change({ lineIndex: 2 })).toBe("LineNotFound");
    expect(await change({ quantity: 0 })).toBe("QuantityNotWholeNumber");
    expect(await change({ productId: "unknown" })).toBe("ProductNotFound");
    expect(await change({ productId: s.sofa })).toBe("ReferencePriceMissing");
    expect(await change({ productId: s.fridge })).toBe("SameProduct");
    expect((await listLayaways(s.ports))[0]?.changes).toEqual([]);
  });
});

/** Laura's Layaway, paid in full with $ 1.900.000 in cash. */
async function paidInFull(s: Store) {
  const layaway = await lauraLayaway(s);
  await installment(s, layaway.id, 1_900_000);
  return layaway;
}

describe("converting a Layaway into a Sale", () => {
  test("creates a Sale paid by the Installments and completes the Layaway", async () => {
    const s = await store();
    const layaway = await paidInFull(s);

    const converted = await convertLayaway(s.ports, s.beto, {
      layawayId: layaway.id,
      lines: [{}, {}],
    });

    if (!converted.ok) throw new Error("The conversion was refused.");
    expect(converted.sale).toMatchObject({
      customerId: s.laura,
      layawayId: layaway.id,
      lines: [
        {
          productId: s.fridge,
          quantity: 1,
          referencePrice: 1_500_000,
          unitPrice: 1_500_000,
          serials: [],
          pendingDelivery: false,
        },
        {
          productId: s.blender,
          quantity: 2,
          referencePrice: 200_000,
          unitPrice: 200_000,
          serials: [],
          pendingDelivery: false,
        },
      ],
      payments: [],
      total: 1_900_000,
      receiptSeq: 2,
      recordedBy: s.beto.userId,
    });
    expect(converted.layaway).toMatchObject({
      saleId: converted.sale.id,
      paid: 1_900_000,
      balance: 0,
    });
    expect(layawayState(converted.layaway, s.clock.now())).toBe("completed");
    expect(await listSales(s.ports)).toEqual([converted.sale]);
  });

  test("hands lines over later as Pending Deliveries", async () => {
    const s = await store();
    const layaway = await paidInFull(s);

    const converted = await convertLayaway(s.ports, s.beto, {
      layawayId: layaway.id,
      lines: [{ pendingDelivery: true }, {}],
    });

    const pending = await listPendingDeliveries(s.ports);
    expect(pending.map(({ productId }) => productId)).toEqual([s.fridge]);
    expect(converted.ok && converted.sale.lines[0]?.pendingDelivery).toBe(true);
  });

  test("is never blocked by recorded Stock, which it takes down", async () => {
    const s = await store();
    await recordStockCount(s.ports, s.marta, {
      lines: [
        {
          productId: s.fridge,
          counted: 0,
          serials: [],
          notedAt: s.clock.now(),
        },
      ],
    });
    const layaway = await paidInFull(s);

    const converted = await convertLayaway(s.ports, s.beto, {
      layawayId: layaway.id,
      lines: [{}, {}],
    });

    expect(converted.ok).toBe(true);
    const fridge = (await listStock(s.ports)).find(
      ({ productId }) => productId === s.fridge,
    );
    expect(fridge?.quantity).toBe(-1);
  });

  test("needs each serialized unit's serial, as a Sale does", async () => {
    const s = await store();
    const made = await createProduct(s.ports, s.marta, {
      ...blank,
      name: "Televisor LG 55",
      referencePrice: 2_000_000,
      serialized: true,
    });
    if (!made.ok) throw new Error("No Product.");
    const opened = await openLayaway(s.ports, s.beto, {
      customerId: s.laura,
      lines: [
        { productId: made.product.id, quantity: 1, heldPrice: 2_000_000 },
      ],
    });
    if (!opened.ok) throw new Error("The Layaway was refused.");
    await installment(s, opened.layaway.id, 2_000_000);
    const convert = (serials: string[]) =>
      convertLayaway(s.ports, s.beto, {
        layawayId: opened.layaway.id,
        lines: [{ serials }],
      });

    expect(await convert([])).toEqual({
      ok: false,
      error: { kind: "SerialRequired", productId: made.product.id },
    });
    const converted = await convert(["lg55-0001 "]);
    expect(converted.ok && converted.sale.lines[0]?.serials).toEqual([
      "LG55-0001",
    ]);
  });

  test("converts only a Layaway paid in full and not yet converted", async () => {
    const s = await store();
    const layaway = await lauraLayaway(s);
    const convert = async (
      layawayId: string,
      lines: object[] = [{}, {}],
    ): Promise<ConvertLayawayError["kind"] | null> => {
      const result = await convertLayaway(s.ports, s.beto, {
        layawayId,
        lines,
      });
      return result.ok ? null : result.error.kind;
    };

    expect(await convert("unknown")).toBe("LayawayNotFound");
    expect(await convert(layaway.id)).toBe("LayawayNotPaidInFull");
    await installment(s, layaway.id, 1_900_000);
    expect(await convert(layaway.id, [{}])).toBe("LinesDoNotMatch");
    expect(await convert(layaway.id)).toBeNull();
    expect(await convert(layaway.id)).toBe("LayawayCompleted");
    const change = await changeLayawayProduct(s.ports, s.beto, {
      layawayId: layaway.id,
      lineIndex: 0,
      productId: s.stove,
      quantity: 1,
    });
    expect(change).toEqual({ ok: false, error: { kind: "LayawayCompleted" } });
    expect(await listSales(s.ports)).toHaveLength(1);
  });

  test("adds no money to the Daily Close, which lists it as informational", async () => {
    const s = await store();
    const layaway = await paidInFull(s);
    await convertLayaway(s.ports, s.beto, {
      layawayId: layaway.id,
      lines: [{}, {}],
    });

    const open = await openDailyClose(s.ports);
    expect(
      open.methods.map(({ method, sources, expected }) => ({
        method: method === "cash" ? "cash" : method.name,
        sources,
        expected,
      })),
    ).toEqual([
      {
        method: "cash",
        sources: [{ source: "installments", amount: 1_900_000 }],
        expected: 1_900_000,
      },
      { method: "Nequi", sources: [], expected: 0 },
    ]);
    expect(open.saleCount).toBe(0);
    expect(open.conversions).toEqual({ count: 1, total: 1_900_000 });
    expect(open.dates[0]).toMatchObject({ saleCount: 0, sales: 0 });
  });
});
