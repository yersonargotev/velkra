/**
 * Purchases: the products received from a Supplier in one delivery, recorded
 * when they arrive. A Purchase adds to Stock at once, keeps each unit cost
 * and each serialized unit's serial or leaves it pending, and creates one
 * Payable, with an optional due date, for what the Store owes for it. A
 * Product first created in a Purchase starts with known Stock; one already
 * Uncounted stays Uncounted. The Administrator records Purchases with their
 * costs and may update a Reference Price as she does.
 */
import {
  createProduct,
  listProducts,
  setReferencePrice,
  unitSerials,
  type UnitSerialsError,
} from "../catalog";
import type { Actor, BusinessEvent, Ports } from "../events";
import { isPesos, type Pesos } from "../money";
import { append, inDeviceTime, invalid, isObject } from "./records";
import { knownSuppliers } from "./suppliers";

export const PURCHASE_RECORDED = "PurchaseRecorded";

/** One Product received, either one the Store has or one new to it. */
export type PurchaseLineInput = {
  /**
   * An existing Product by its id, or a new one received for the first time
   * in this Purchase, by its name and whether it is Serialized.
   */
  product: { id: string } | { name: string; serialized: boolean };
  quantity: number;
  /** What the Store pays for each unit, in whole pesos. */
  unitCost: number;
  /**
   * A Serialized Product's serials, at most one per unit; a unit without
   * one, or with a blank one, stays pending until it is sold.
   */
  serials?: readonly string[];
  /** A new Reference Price, when the Administrator updates it here. */
  referencePrice?: number | null;
};

export type PurchaseInput = {
  supplierId: string;
  /** When the Payable is due, as a Bogota date "YYYY-MM-DD"; null for none. */
  dueDate: string | null;
  lines: PurchaseLineInput[];
};

export type PurchaseLine = {
  productId: string;
  quantity: number;
  unitCost: Pesos;
  /** The serials of the units received; the rest are pending. */
  serials: string[];
  /** Whether the Product was first created in this Purchase. */
  newProduct: boolean;
};

export type Purchase = {
  /** The id of the event that recorded it. */
  id: string;
  supplierId: string;
  recordedBy: string;
  recordedAt: Date;
  /** When its Payable is due, as a Bogota date "YYYY-MM-DD"; null for none. */
  dueDate: string | null;
  lines: PurchaseLine[];
  /** What the Store owes for it: every line's quantity by its unit cost. */
  total: Pesos;
};

/** The unpaid balance of one Purchase, with at most one due date. */
export type Payable = {
  purchaseId: string;
  supplierId: string;
  recordedAt: Date;
  /** The Purchase's total. */
  amount: Pesos;
  /** What is still owed. */
  balance: Pesos;
  dueDate: string | null;
};

export type RecordPurchaseError =
  | { kind: "AdministratorOnly" }
  | { kind: "SupplierNotFound" }
  | { kind: "NothingReceived" }
  | { kind: "QuantityNotWholeNumber" }
  /** Each unit cost is a whole number of pesos above zero. */
  | { kind: "UnitCostMissing" }
  | { kind: "ProductReceivedTwice" }
  | { kind: "ProductNotFound" }
  /** A new Product needs its name. */
  | { kind: "NameMissing" }
  | { kind: "PriceNotPositivePesos" }
  | { kind: "DueDateInvalid" }
  | UnitSerialsError;

type PurchaseRecorded = {
  supplierId: string;
  dueDate: string | null;
  lines: PurchaseLine[];
};

/**
 * The Administrator records the products received from a Supplier, each at
 * its unit cost. Stock rises at once, a new Product is created with the
 * Stock received, and an updated Reference Price is set as she records it.
 */
export async function recordPurchase(
  ports: Ports,
  actor: Actor,
  input: PurchaseInput,
): Promise<
  { ok: true; purchase: Purchase } | { ok: false; error: RecordPurchaseError }
> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const { lines, dueDate } = input;
  if (lines.length === 0)
    return { ok: false, error: { kind: "NothingReceived" } };
  const [suppliers, products] = await Promise.all([
    knownSuppliers(ports),
    listProducts(ports),
  ]);
  if (!suppliers.has(input.supplierId))
    return { ok: false, error: { kind: "SupplierNotFound" } };
  if (dueDate !== null && !isDate(dueDate))
    return { ok: false, error: { kind: "DueDateInvalid" } };

  const existing = new Map(products.map((product) => [product.id, product]));
  const received = new Set<string>();
  const checkedLines: (PurchaseLineInput & {
    serials: string[];
    unitCost: Pesos;
  })[] = [];
  for (const line of lines) {
    const { product, quantity, unitCost, referencePrice } = line;
    if (!Number.isSafeInteger(quantity) || quantity <= 0)
      return { ok: false, error: { kind: "QuantityNotWholeNumber" } };
    if (!isPesos(unitCost) || unitCost <= 0)
      return { ok: false, error: { kind: "UnitCostMissing" } };
    if (
      referencePrice !== undefined &&
      referencePrice !== null &&
      (!isPesos(referencePrice) || referencePrice <= 0)
    )
      return { ok: false, error: { kind: "PriceNotPositivePesos" } };
    let serialized: boolean;
    let id: string;
    if ("id" in product) {
      const known = existing.get(product.id);
      if (!known) return { ok: false, error: { kind: "ProductNotFound" } };
      if (received.has(known.id))
        return { ok: false, error: { kind: "ProductReceivedTwice" } };
      received.add(known.id);
      ({ serialized, id } = known);
    } else {
      if (!product.name.trim())
        return { ok: false, error: { kind: "NameMissing" } };
      ({ serialized } = product);
      // A new Product has no id until the Purchase creates it.
      id = "";
    }
    const checked = unitSerials({ id, serialized }, quantity, line.serials);
    if (!checked.ok) return checked;
    checkedLines.push({ ...line, serials: checked.serials, unitCost });
  }

  const payloadLines: PurchaseLine[] = [];
  for (const line of checkedLines) {
    const { product, quantity, unitCost, serials } = line;
    const referencePrice = line.referencePrice ?? null;
    if ("id" in product) {
      const current = existing.get(product.id)?.referencePrice ?? null;
      if (referencePrice !== null && referencePrice !== current)
        // oxlint-disable-next-line eslint/no-await-in-loop -- one write at a time
        await setReferencePrice(ports, actor, {
          productId: product.id,
          price: referencePrice,
        });
      payloadLines.push({
        productId: product.id,
        quantity,
        unitCost,
        serials,
        newProduct: false,
      });
    } else {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one write at a time
      const created = await createProduct(ports, actor, {
        name: product.name,
        brand: "",
        reference: "",
        color: "",
        categoryId: null,
        attributes: [],
        photo: null,
        serialized: product.serialized ? true : null,
        referencePrice,
      });
      if (!created.ok)
        throw new Error(`Product not created: ${created.error.kind}`);
      payloadLines.push({
        productId: created.product.id,
        quantity,
        unitCost,
        serials,
        newProduct: true,
      });
    }
  }

  const payload: PurchaseRecorded = {
    supplierId: input.supplierId,
    dueDate,
    lines: payloadLines,
  };
  const event = await append(ports, actor, PURCHASE_RECORDED, payload);
  return { ok: true, purchase: newPurchase(event, payload) };
}

/** Every Purchase, newest first in Device time. */
export async function listPurchases({
  events,
}: Pick<Ports, "events">): Promise<Purchase[]> {
  return (await events.ofType(PURCHASE_RECORDED))
    .toSorted(inDeviceTime)
    .toReversed()
    .map((event) => newPurchase(event, purchaseRecorded(event)));
}

/** Each Purchase's Payable, newest first. */
export async function listPayables({
  events,
}: Pick<Ports, "events">): Promise<Payable[]> {
  return (await listPurchases({ events })).map((purchase) => ({
    purchaseId: purchase.id,
    supplierId: purchase.supplierId,
    recordedAt: purchase.recordedAt,
    amount: purchase.total,
    balance: purchase.total,
    dueDate: purchase.dueDate,
  }));
}

/** Each Product's unit cost in its latest Purchase, from Purchases newest first. */
export function lastUnitCosts(purchases: readonly Purchase[]) {
  const costs = new Map<string, Pesos>();
  for (const purchase of purchases)
    for (const { productId, unitCost } of purchase.lines)
      if (!costs.has(productId)) costs.set(productId, unitCost);
  return costs;
}

/** What a recorded Purchase put into Stock, for the Stock ledger. */
export function receivedUnits(event: BusinessEvent) {
  return purchaseRecorded(event).lines.map(
    ({ productId, quantity, serials, newProduct }) => ({
      productId,
      quantity,
      serials,
      newProduct,
    }),
  );
}

function newPurchase(
  event: BusinessEvent,
  payload: PurchaseRecorded,
): Purchase {
  return {
    id: event.id,
    supplierId: payload.supplierId,
    recordedBy: event.userId,
    recordedAt: event.deviceTime,
    dueDate: payload.dueDate,
    lines: payload.lines,
    total: pesos(
      payload.lines.reduce(
        (sum, line) => sum + line.quantity * line.unitCost,
        0,
      ),
    ),
  };
}

/** A whole amount of pesos, as every sum of whole pesos within safe integers is. */
function pesos(amount: number): Pesos {
  if (!isPesos(amount))
    throw new Error(`${amount} is not a whole number of pesos.`);
  return amount;
}

/** A calendar date as "YYYY-MM-DD" that exists, such as "2027-01-15". */
function isDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(Date.parse(value)).toISOString().startsWith(value)
  );
}

function isLine(value: unknown): value is PurchaseLine {
  return (
    isObject(value) &&
    typeof value.productId === "string" &&
    Number.isSafeInteger(value.quantity) &&
    isPesos(value.unitCost) &&
    Array.isArray(value.serials) &&
    value.serials.every((serial) => typeof serial === "string") &&
    typeof value.newProduct === "boolean"
  );
}

function purchaseRecorded(event: BusinessEvent): PurchaseRecorded {
  const { payload } = event;
  if (
    isObject(payload) &&
    typeof payload.supplierId === "string" &&
    (payload.dueDate === null || typeof payload.dueDate === "string") &&
    Array.isArray(payload.lines) &&
    payload.lines.every(isLine)
  )
    return {
      supplierId: payload.supplierId,
      dueDate: payload.dueDate,
      lines: payload.lines.map(
        ({ productId, quantity, unitCost, serials, newProduct }) => ({
          productId,
          quantity,
          unitCost,
          serials,
          newProduct,
        }),
      ),
    };
  return invalid(event);
}
