/**
 * Purchases: the products received from a Supplier in one delivery, recorded
 * when they arrive. A Purchase adds to Stock at once, keeps each unit cost
 * and each serialized unit's serial or leaves it pending, and creates one
 * Payable, with an optional due date, for what the Store owes for it. A
 * Product first created in a Purchase starts with known Stock; one already
 * Uncounted stays Uncounted. The Administrator records Purchases with their
 * costs and may update a Reference Price as she does. A Seller records a
 * receipt with products and quantities only: it adds Stock the same way and
 * stays pending costs, with no Payable, until the Administrator completes it.
 * Nothing about a Purchase is ever deleted: the Administrator sends products
 * back in Supplier Returns linked to it, or voids it with a reason to record
 * it again (see corrections).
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
import { append, inDeviceTime, invalid, isObject, pesos } from "./records";
import { knownSuppliers } from "./suppliers";

export const PURCHASE_RECORDED = "PurchaseRecorded";
export const PURCHASE_COSTS_COMPLETED = "PurchaseCostsCompleted";
export const PURCHASE_VOIDED = "PurchaseVoided";
export const SUPPLIER_RETURN_RECORDED = "SupplierReturnRecorded";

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

/** One Product received without its cost, as a Seller records it. */
export type PurchaseWithoutCostsLineInput = Omit<
  PurchaseLineInput,
  "unitCost" | "referencePrice"
>;

export type PurchaseWithoutCostsInput = {
  supplierId: string;
  lines: PurchaseWithoutCostsLineInput[];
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
  /** Null while the Purchase is pending costs. */
  unitCost: Pesos | null;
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
  /**
   * What the Store owes for it: every line's quantity by its unit cost; null
   * while it is pending costs.
   */
  total: Pesos | null;
  /** Recorded without costs, and not yet completed by the Administrator. */
  pendingCosts: boolean;
  /** Who completed the costs of a receipt recorded without them, and when. */
  costsCompleted: { by: string; at: Date } | null;
  /** The products sent back to the Supplier from it, oldest first in Device time. */
  returns: SupplierReturn[];
  /** The reasoned void that cancels it, or null while it stands. */
  voided: PurchaseVoid | null;
};

/** Units of one Product leaving Stock, with the serials of those that have one. */
export type UnitsOut = {
  productId: string;
  quantity: number;
  serials: string[];
};

/** Products from a Purchase sent back to its Supplier. */
export type SupplierReturn = {
  /** The id of the event that recorded it. */
  id: string;
  by: string;
  at: Date;
  lines: UnitsOut[];
};

/** A Purchase's reasoned void, recorded beside it: the Purchase is never deleted. */
export type PurchaseVoid = {
  /** The void's own Business Event. */
  id: string;
  reason: string;
  by: string;
  at: Date;
  /** The units it took out of Stock: those not returned before it. */
  lines: UnitsOut[];
};

/** The Administrator's costs for a Purchase recorded without them. */
export type CompleteCostsInput = {
  purchaseId: string;
  /** When the Payable is due, as a Bogota date "YYYY-MM-DD"; null for none. */
  dueDate: string | null;
  /** One per Product received, each with its unit cost in whole pesos. */
  lines: {
    productId: string;
    unitCost: number;
    /** A new Reference Price, when the Administrator updates it here. */
    referencePrice?: number | null;
  }[];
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

export type CompleteCostsError =
  | { kind: "AdministratorOnly" }
  | { kind: "PurchaseNotFound" }
  | { kind: "PurchaseVoided" }
  /** It was recorded with its costs, or they were completed already. */
  | { kind: "CostsAlreadyComplete" }
  /** Every Product received needs a unit cost above zero. */
  | { kind: "UnitCostMissing" }
  /** A cost for a Product the Purchase did not receive. */
  | { kind: "ProductNotFound" }
  | { kind: "PriceNotPositivePesos" }
  | { kind: "DueDateInvalid" };

type PurchaseCostsCompleted = {
  purchaseId: string;
  dueDate: string | null;
  lines: { productId: string; unitCost: Pesos }[];
};

/** A line as received: a Seller's receipt carries no cost. */
type LineWithOptionalCost = Omit<PurchaseLineInput, "unitCost"> & {
  unitCost: number | null;
};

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
  return appendPurchase(ports, actor, input);
}

/**
 * Any User records the products and quantities received, without costs.
 * Stock rises at once, as with any Purchase; the Purchase stays pending
 * costs, with no Payable, until the Administrator completes it.
 */
export async function recordPurchaseWithoutCosts(
  ports: Ports,
  actor: Actor,
  input: PurchaseWithoutCostsInput,
): Promise<
  { ok: true; purchase: Purchase } | { ok: false; error: RecordPurchaseError }
> {
  return appendPurchase(ports, actor, {
    supplierId: input.supplierId,
    dueDate: null,
    lines: input.lines.map(({ product, quantity, serials }) => ({
      product,
      quantity,
      ...(serials ? { serials } : {}),
      unitCost: null,
      referencePrice: null,
    })),
  });
}

/** Records a Purchase, with its costs or without them. */
async function appendPurchase(
  ports: Ports,
  actor: Actor,
  input: Omit<PurchaseInput, "lines"> & { lines: LineWithOptionalCost[] },
): Promise<
  { ok: true; purchase: Purchase } | { ok: false; error: RecordPurchaseError }
> {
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
  const checkedLines: (LineWithOptionalCost & {
    serials: string[];
    unitCost: Pesos | null;
  })[] = [];
  for (const line of lines) {
    const { product, quantity, unitCost, referencePrice } = line;
    if (!Number.isSafeInteger(quantity) || quantity <= 0)
      return { ok: false, error: { kind: "QuantityNotWholeNumber" } };
    if (unitCost !== null && (!isPesos(unitCost) || unitCost <= 0))
      return { ok: false, error: { kind: "UnitCostMissing" } };
    if (!isOptionalPrice(referencePrice))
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
      // Only the Administrator makes a Product Serialized.
      if (product.serialized && actor.role !== "administrator")
        return { ok: false, error: { kind: "AdministratorOnly" } };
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
  return {
    ok: true,
    purchase: newPurchase(event, payload, undefined, {
      returns: [],
      voided: null,
    }),
  };
}

/**
 * The Administrator completes a Purchase recorded without costs: each
 * Product's unit cost, the Payable's optional due date, and any Reference
 * Price she updates as she does. Stock is untouched: it rose on arrival.
 */
export async function completePurchaseCosts(
  ports: Ports,
  actor: Actor,
  input: CompleteCostsInput,
): Promise<{ ok: true } | { ok: false; error: CompleteCostsError }> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const purchase = (await listPurchases(ports)).find(
    (candidate) => candidate.id === input.purchaseId,
  );
  if (!purchase) return { ok: false, error: { kind: "PurchaseNotFound" } };
  if (purchase.voided) return { ok: false, error: { kind: "PurchaseVoided" } };
  if (!purchase.pendingCosts)
    return { ok: false, error: { kind: "CostsAlreadyComplete" } };
  const { dueDate } = input;
  if (dueDate !== null && !isDate(dueDate))
    return { ok: false, error: { kind: "DueDateInvalid" } };
  const received = new Set(purchase.lines.map((line) => line.productId));
  const costs = new Map<string, Pesos>();
  for (const { productId, unitCost, referencePrice } of input.lines) {
    if (!received.has(productId))
      return { ok: false, error: { kind: "ProductNotFound" } };
    if (!isPesos(unitCost) || unitCost <= 0)
      return { ok: false, error: { kind: "UnitCostMissing" } };
    if (!isOptionalPrice(referencePrice))
      return { ok: false, error: { kind: "PriceNotPositivePesos" } };
    costs.set(productId, unitCost);
  }
  const lines: PurchaseCostsCompleted["lines"] = [];
  for (const { productId } of purchase.lines) {
    const unitCost = costs.get(productId);
    if (unitCost === undefined)
      return { ok: false, error: { kind: "UnitCostMissing" } };
    lines.push({ productId, unitCost });
  }

  const products = new Map(
    (await listProducts(ports)).map((product) => [product.id, product]),
  );
  for (const { productId, referencePrice } of input.lines)
    if (
      referencePrice !== undefined &&
      referencePrice !== null &&
      referencePrice !== (products.get(productId)?.referencePrice ?? null)
    )
      // oxlint-disable-next-line eslint/no-await-in-loop -- one write at a time
      await setReferencePrice(ports, actor, {
        productId,
        price: referencePrice,
      });
  const payload: PurchaseCostsCompleted = {
    purchaseId: purchase.id,
    dueDate,
    lines,
  };
  await append(ports, actor, PURCHASE_COSTS_COMPLETED, payload);
  return { ok: true };
}

/**
 * Every Purchase, newest first in Device time, with any costs completed, its
 * Supplier Returns, and its void, voided ones included.
 */
export async function listPurchases({
  events,
}: Pick<Ports, "events">): Promise<Purchase[]> {
  const [recorded, completed, returned, voidEvents] = await Promise.all([
    events.ofType(PURCHASE_RECORDED),
    events.ofType(PURCHASE_COSTS_COMPLETED),
    events.ofType(SUPPLIER_RETURN_RECORDED),
    events.ofType(PURCHASE_VOIDED),
  ]);
  const corrections = new Map<string, BusinessEvent[]>();
  for (const event of [...returned, ...voidEvents]) {
    const { purchaseId } =
      event.type === PURCHASE_VOIDED
        ? purchaseVoided(event)
        : supplierReturnRecorded(event);
    corrections.set(purchaseId, [
      ...(corrections.get(purchaseId) ?? []),
      event,
    ]);
  }
  // The first completion in Device time stands; another Device's later one,
  // made before it learned of the first, changes nothing.
  const completions = new Map<string, BusinessEvent>();
  for (const event of completed.toSorted(inDeviceTime)) {
    const { purchaseId } = purchaseCostsCompleted(event);
    if (!completions.has(purchaseId)) completions.set(purchaseId, event);
  }
  return recorded
    .toSorted(inDeviceTime)
    .toReversed()
    .map((event) => {
      const payload = purchaseRecorded(event);
      return newPurchase(
        event,
        payload,
        completions.get(event.id),
        corrected(payload.lines, corrections.get(event.id) ?? []),
      );
    });
}

/**
 * A Purchase's Supplier Returns and void, folded in Device time over the
 * units it received. Devices offline may record more than is left: a return
 * takes out only units the Purchase still has, a void the units not yet
 * returned, and only the earliest void stands; a return recorded after it
 * takes nothing out.
 */
function corrected(
  received: readonly PurchaseLine[],
  events: readonly BusinessEvent[],
): Pick<Purchase, "returns" | "voided"> {
  const left = new Map(
    received.map(({ productId, quantity, serials }) => [
      productId,
      { quantity, serials: new Set(serials) },
    ]),
  );
  const takeOut = (lines: readonly UnitsOut[]) =>
    lines.flatMap(({ productId, quantity, serials }) => {
      const units = left.get(productId);
      const taken = Math.min(quantity, units?.quantity ?? 0);
      if (!units || taken === 0) return [];
      const named = serials
        .filter((serial) => units.serials.has(serial))
        .slice(0, taken);
      units.quantity -= taken;
      for (const serial of named) units.serials.delete(serial);
      return [{ productId, quantity: taken, serials: named }];
    });
  const returns: SupplierReturn[] = [];
  let voided: PurchaseVoid | null = null;
  for (const event of events.toSorted(inDeviceTime)) {
    const at = { id: event.id, by: event.userId, at: event.deviceTime };
    if (event.type === PURCHASE_VOIDED) {
      if (voided) continue;
      voided = {
        ...at,
        reason: purchaseVoided(event).reason,
        lines: takeOut(
          [...left].map(([productId, { quantity, serials }]) => ({
            productId,
            quantity,
            serials: [...serials],
          })),
        ),
      };
    } else
      returns.push({
        ...at,
        lines: voided ? [] : takeOut(supplierReturnRecorded(event).lines),
      });
  }
  return { returns, voided };
}

/** Each Product's unit cost in its latest Purchase with a known cost, voided ones aside. */
export function lastUnitCosts(purchases: readonly Purchase[]) {
  const costs = new Map<string, Pesos>();
  const newestFirst = purchases.toSorted(
    (a, b) =>
      b.recordedAt.getTime() - a.recordedAt.getTime() ||
      b.id.localeCompare(a.id),
  );
  for (const purchase of newestFirst.filter(({ voided }) => !voided))
    for (const { productId, unitCost } of purchase.lines)
      if (unitCost !== null && !costs.has(productId))
        costs.set(productId, unitCost);
  return costs;
}

/**
 * What each Supplier Return and standing void took out of Stock, by the id of
 * the event that recorded it, for the Stock ledger.
 */
export function removedUnits(purchases: readonly Purchase[]) {
  const removed = new Map<string, UnitsOut[]>();
  for (const { returns, voided } of purchases) {
    for (const { id, lines } of returns) removed.set(id, lines);
    if (voided) removed.set(voided.id, voided.lines);
  }
  return removed;
}

/** What units sent back from a Purchase cost, at its unit costs. */
export function returnValue(
  purchase: Purchase,
  lines: readonly { productId: string; quantity: number }[],
): Pesos {
  const costs = new Map(
    purchase.lines.map(({ productId, unitCost }) => [productId, unitCost ?? 0]),
  );
  return pesos(
    lines.reduce(
      (sum, { productId, quantity }) =>
        sum + quantity * (costs.get(productId) ?? 0),
      0,
    ),
  );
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
  completionEvent: BusinessEvent | undefined,
  { returns, voided }: Pick<Purchase, "returns" | "voided">,
): Purchase {
  const recordedPending = payload.lines.some((line) => line.unitCost === null);
  const completion =
    recordedPending && completionEvent
      ? purchaseCostsCompleted(completionEvent)
      : undefined;
  const costs = new Map(
    completion?.lines.map(({ productId, unitCost }) => [productId, unitCost]),
  );
  const lines = payload.lines.map((line) => ({
    ...line,
    unitCost: line.unitCost ?? costs.get(line.productId) ?? null,
  }));
  const pendingCosts = lines.some((line) => line.unitCost === null);
  return {
    id: event.id,
    supplierId: payload.supplierId,
    recordedBy: event.userId,
    recordedAt: event.deviceTime,
    dueDate: completion ? completion.dueDate : payload.dueDate,
    lines,
    total: pendingCosts
      ? null
      : pesos(
          lines.reduce(
            (sum, line) => sum + line.quantity * (line.unitCost ?? 0),
            0,
          ),
        ),
    pendingCosts,
    costsCompleted:
      completionEvent && completion && !pendingCosts
        ? { by: completionEvent.userId, at: completionEvent.deviceTime }
        : null,
    returns,
    voided,
  };
}

/** No new Reference Price, or one of whole pesos above zero. */
function isOptionalPrice(price: number | null | undefined) {
  return price === undefined || price === null || (isPesos(price) && price > 0);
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
    (value.unitCost === null || isPesos(value.unitCost)) &&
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

function purchaseCostsCompleted(event: BusinessEvent): PurchaseCostsCompleted {
  const { payload } = event;
  if (
    isObject(payload) &&
    typeof payload.purchaseId === "string" &&
    (payload.dueDate === null || typeof payload.dueDate === "string") &&
    Array.isArray(payload.lines) &&
    payload.lines.every(
      (line) =>
        isObject(line) &&
        typeof line.productId === "string" &&
        isPesos(line.unitCost),
    )
  )
    return {
      purchaseId: payload.purchaseId,
      dueDate: payload.dueDate,
      lines: payload.lines.map(({ productId, unitCost }) => ({
        productId,
        unitCost,
      })),
    };
  return invalid(event);
}

/** What a Supplier Return records: the Purchase and the units sent back. */
export type SupplierReturnRecorded = { purchaseId: string; lines: UnitsOut[] };

/**
 * What a Purchase's void records, beside `corrects`: its reason and the units
 * not yet returned as its Device knew them. The Purchase folds what it
 * actually takes out, with returns other Devices recorded before it.
 */
export type PurchaseVoided = { reason: string; lines: UnitsOut[] };

function isUnitsOut(value: unknown): value is UnitsOut {
  return (
    isObject(value) &&
    typeof value.productId === "string" &&
    Number.isSafeInteger(value.quantity) &&
    Array.isArray(value.serials) &&
    value.serials.every((serial) => typeof serial === "string")
  );
}

function unitsOut(lines: UnitsOut[]): UnitsOut[] {
  return lines.map(({ productId, quantity, serials }) => ({
    productId,
    quantity,
    serials,
  }));
}

function supplierReturnRecorded(event: BusinessEvent): SupplierReturnRecorded {
  const { payload } = event;
  if (
    isObject(payload) &&
    typeof payload.purchaseId === "string" &&
    Array.isArray(payload.lines) &&
    payload.lines.every(isUnitsOut)
  )
    return { purchaseId: payload.purchaseId, lines: unitsOut(payload.lines) };
  return invalid(event);
}

function purchaseVoided(event: BusinessEvent) {
  const { payload } = event;
  if (
    event.corrects !== null &&
    isObject(payload) &&
    typeof payload.reason === "string" &&
    Array.isArray(payload.lines) &&
    payload.lines.every(isUnitsOut)
  )
    return {
      purchaseId: event.corrects,
      reason: payload.reason,
      lines: unitsOut(payload.lines),
    };
  return invalid(event);
}
