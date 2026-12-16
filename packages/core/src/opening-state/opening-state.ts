/**
 * The Opening State: the cash, active Layaways, Opening Payables, open
 * Supplier Advances, and Stock counted so far with which the Store starts
 * using Velkra. The Administrator records it and confirms it once; no Stock
 * needs counting first, and every Product not counted by then stays an
 * Uncounted Product. It orchestrates the other domains once: Products named
 * in its Layaways are created on the fly, uncounted; its Layaways, Payables,
 * Supplier Advances, and optional unit costs become theirs; and its cash
 * opens the first Daily Close. Afterwards it is corrected only through
 * ordinary corrections.
 */
import { isRecord } from "../cash";
import { createProduct, listProducts, type Product } from "../catalog";
import { type Customer, listCustomers } from "../customers";
import type { Actor, BusinessEvent, Ports } from "../events";
import {
  holdLapsed,
  OPENING_LAYAWAY_RECORDED,
  type OpeningLayawayRecorded,
} from "../layaways";
import { isPesos, type Pesos } from "../money";
import {
  listSuppliers,
  OPENING_COSTS_RECORDED,
  OPENING_PAYABLE_RECORDED,
  OPENING_SUPPLIER_ADVANCE_RECORDED,
  type OpeningCostLine,
  type OpeningCostsRecorded,
  type OpeningPayableRecorded,
  type OpeningSupplierAdvanceRecorded,
} from "../purchasing";
import { countingProgress, listStock } from "../stock";

export const OPENING_STATE_CONFIRMED = "OpeningStateConfirmed";

/** One product of a Layaway active when the Store started. */
export type OpeningLayawayLineInput = {
  /**
   * A Product the Store has, by its id, or one new to the catalog, by its
   * name, created on the fly as an Uncounted Product.
   */
  product: { id: string } | { name: string };
  /** Whole units, at least one. */
  quantity: number;
  /** The unit price agreed and held for the Customer, in whole pesos. */
  heldPrice: number;
};

/** A Layaway active when the Store started. */
export type OpeningLayawayInput = {
  /** A Customer with an identity document. */
  customerId: string;
  lines: OpeningLayawayLineInput[];
  /** The last date its prices are held, as agreed, as "YYYY-MM-DD". */
  holdUntil: string;
  /** What the Customer paid on it before, in whole pesos, up to its total. */
  paid: number;
};

export type OpeningStateInput = {
  /** The cash counted in the Register, in whole pesos. */
  openingCash: number;
  layaways: OpeningLayawayInput[];
  /** Opening Payables: what the Store owes each Supplier, without Purchase lines. */
  payables: {
    supplierId: string;
    balance: number;
    /** As a Bogota date "YYYY-MM-DD"; null for none. */
    dueDate: string | null;
  }[];
  /** Supplier Advances each Supplier holds, not yet applied. */
  advances: { supplierId: string; amount: number }[];
  /** An optional unit cost for any Product counted so far, at most one each. */
  unitCosts: { productId: string; unitCost: number }[];
};

export type OpeningLayawayProblem =
  | "CustomerNotFound"
  | "CustomerAnonymized"
  /** A Layaway's Customer needs an identity document on record. */
  | "IdentityDocumentMissing"
  | "NoLines"
  | "QuantityNotWholeNumber"
  | "PriceNotPositivePesos"
  | "ProductNotFound"
  /** A Product created on the fly needs its name. */
  | "NameMissing"
  | "HoldDateInvalid"
  /** Only active Layaways come in: its hold date has already passed. */
  | "HoldDatePassed"
  | "PaidNotPesos"
  /** What was paid goes beyond what the lines add up to. */
  | "PaidBeyondTotal";

export type ConfirmOpeningStateError =
  | { kind: "AdministratorOnly" }
  /** The Opening State is confirmed once; ordinary corrections fix it after. */
  | { kind: "AlreadyConfirmed" }
  | { kind: "CashNotPesos" }
  /** The Layaway at `index` of the input. */
  | { kind: "Layaway"; index: number; problem: OpeningLayawayProblem }
  | {
      kind: "Payable";
      index: number;
      problem:
        "SupplierNotFound" | "BalanceNotPositivePesos" | "DueDateInvalid";
    }
  | {
      kind: "Advance";
      index: number;
      problem: "SupplierNotFound" | "AmountNotPositivePesos";
    }
  | {
      kind: "UnitCost";
      productId: string;
      /** A unit cost is for Stock already counted, once per Product. */
      problem:
        "ProductNotCounted" | "UnitCostNotPositivePesos" | "CostRepeated";
    };

type OpeningStateConfirmed = {
  openingCash: Pesos;
  /** Products with a known Stock when it was confirmed. */
  counted: number;
  /** Uncounted Products then, those created on the fly included. */
  uncounted: number;
  layaways: number;
  payables: number;
  advances: number;
  /** Products given a unit cost. */
  unitCosts: number;
};

/** The confirmed Opening State, with what it brought. */
export type OpeningState = OpeningStateConfirmed & {
  id: string;
  confirmedAt: Date;
  confirmedBy: string;
};

/**
 * Every confirmation of the Opening State, oldest first in Device time. There
 * is one, unless two Devices confirmed it offline: everything each recorded
 * stands, and the Review List flags the later one.
 */
export async function listOpeningStates({
  events,
}: Pick<Ports, "events">): Promise<OpeningState[]> {
  return (await events.ofType(OPENING_STATE_CONFIRMED))
    .toSorted(
      (a, b) =>
        a.deviceTime.getTime() - b.deviceTime.getTime() ||
        a.id.localeCompare(b.id),
    )
    .map((event) =>
      Object.assign(openingStateConfirmed(event), {
        id: event.id,
        confirmedAt: event.deviceTime,
        confirmedBy: event.userId,
      }),
    );
}

/**
 * The Opening State the Administrator confirmed, or null before she does.
 * Should two Devices confirm one offline, the first in Device time is it.
 */
export async function openingState(
  ports: Pick<Ports, "events">,
): Promise<OpeningState | null> {
  return (await listOpeningStates(ports))[0] ?? null;
}

/**
 * The Administrator confirms the Opening State, once: everything in it is
 * checked first, and nothing is recorded when anything is wrong. Then each
 * Product named on the fly is created, uncounted; each Layaway, Opening
 * Payable, Supplier Advance, and unit cost is recorded in its domain; and
 * the confirmation, with the cash, seals it.
 */
export async function confirmOpeningState(
  ports: Ports,
  actor: Actor,
  input: OpeningStateInput,
): Promise<
  | { ok: true; openingState: OpeningState }
  | { ok: false; error: ConfirmOpeningStateError }
> {
  const fail = (error: ConfirmOpeningStateError) =>
    ({ ok: false, error }) as const;
  if (actor.role !== "administrator")
    return fail({ kind: "AdministratorOnly" });
  if (await openingState(ports)) return fail({ kind: "AlreadyConfirmed" });
  if (!isPesos(input.openingCash) || input.openingCash < 0)
    return fail({ kind: "CashNotPesos" });

  const [products, customers, suppliers, stock] = await Promise.all([
    listProducts(ports),
    listCustomers(ports),
    listSuppliers(ports),
    listStock(ports),
  ]);
  const productsById = new Map(
    products.map((product) => [product.id, product]),
  );
  const customersById = new Map(
    customers.map((customer) => [customer.id, customer]),
  );
  const supplierIds = new Set(suppliers.map(({ id }) => id));

  const layaways: CheckedLayaway[] = [];
  for (const [index, layaway] of input.layaways.entries()) {
    const checked = checkLayaway(
      layaway,
      productsById,
      customersById,
      ports.clock.now(),
    );
    if (!checked.ok)
      return fail({ kind: "Layaway", index, problem: checked.problem });
    layaways.push(checked.layaway);
  }
  const payables: OpeningPayableRecorded[] = [];
  for (const [
    index,
    { supplierId, balance, dueDate },
  ] of input.payables.entries()) {
    if (!supplierIds.has(supplierId))
      return fail({ kind: "Payable", index, problem: "SupplierNotFound" });
    if (!isPesos(balance) || balance <= 0)
      return fail({
        kind: "Payable",
        index,
        problem: "BalanceNotPositivePesos",
      });
    if (dueDate !== null && !isDate(dueDate))
      return fail({ kind: "Payable", index, problem: "DueDateInvalid" });
    payables.push({ supplierId, balance, dueDate });
  }
  const advances: OpeningSupplierAdvanceRecorded[] = [];
  for (const [index, { supplierId, amount }] of input.advances.entries()) {
    if (!supplierIds.has(supplierId))
      return fail({ kind: "Advance", index, problem: "SupplierNotFound" });
    if (!isPesos(amount) || amount <= 0)
      return fail({
        kind: "Advance",
        index,
        problem: "AmountNotPositivePesos",
      });
    advances.push({ supplierId, amount });
  }
  const stockById = new Map(stock.map((s) => [s.productId, s]));
  const costLines: OpeningCostLine[] = [];
  for (const { productId, unitCost } of input.unitCosts) {
    const counted = stockById.get(productId);
    if (counted?.quantity === null || counted === undefined)
      return fail({
        kind: "UnitCost",
        productId,
        problem: "ProductNotCounted",
      });
    if (!isPesos(unitCost) || unitCost <= 0)
      return fail({
        kind: "UnitCost",
        productId,
        problem: "UnitCostNotPositivePesos",
      });
    if (costLines.some((line) => line.productId === productId))
      return fail({ kind: "UnitCost", productId, problem: "CostRepeated" });
    costLines.push({
      productId,
      quantity: Math.max(0, counted.quantity),
      unitCost,
      serials: counted.serials,
    });
  }

  // Everything checks out: now it is recorded, Products on the fly first.
  const created = new Map<string, string>();
  const productIdOf = async (product: OpeningLayawayLineInput["product"]) => {
    if ("id" in product) return product.id;
    const name = product.name.trim();
    const key = name.toLocaleLowerCase("es");
    const known = created.get(key);
    if (known) return known;
    const made = await createProduct(ports, actor, {
      name,
      brand: "",
      reference: "",
      color: "",
      categoryId: null,
      attributes: [],
      photo: null,
      serialized: null,
      referencePrice: null,
    });
    if (!made.ok) throw new Error(`Product not created: ${made.error.kind}`);
    created.set(key, made.product.id);
    return made.product.id;
  };
  for (const layaway of layaways) {
    const lines = [];
    for (const { product, quantity, heldPrice } of layaway.lines) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one write at a time
      const productId = await productIdOf(product);
      // A Product created on the fly has no Reference Price yet: its held
      // price stands in for it, so the line shows no Discount.
      const referencePrice: Pesos =
        productsById.get(productId)?.referencePrice ?? heldPrice;
      lines.push({ productId, quantity, referencePrice, heldPrice });
    }
    const payload: OpeningLayawayRecorded = {
      customerId: layaway.customerId,
      lines,
      holdUntil: layaway.holdUntil,
      paid: layaway.paid,
    };
    // oxlint-disable-next-line eslint/no-await-in-loop -- one write at a time
    await append(ports, actor, "layaways", OPENING_LAYAWAY_RECORDED, payload);
  }
  for (const payload of payables)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one write at a time
    await append(ports, actor, "purchasing", OPENING_PAYABLE_RECORDED, payload);
  for (const payload of advances)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one write at a time
    await append(
      ports,
      actor,
      "purchasing",
      OPENING_SUPPLIER_ADVANCE_RECORDED,
      payload,
    );
  if (costLines.length > 0) {
    const payload: OpeningCostsRecorded = { lines: costLines };
    await append(ports, actor, "purchasing", OPENING_COSTS_RECORDED, payload);
  }
  const progress = await countingProgress(ports);
  const payload: OpeningStateConfirmed = {
    openingCash: input.openingCash,
    counted: progress.counted,
    uncounted: progress.total - progress.counted,
    layaways: input.layaways.length,
    payables: input.payables.length,
    advances: input.advances.length,
    unitCosts: costLines.length,
  };
  const event = await append(
    ports,
    actor,
    "opening-state",
    OPENING_STATE_CONFIRMED,
    payload,
  );
  return {
    ok: true,
    openingState: {
      ...payload,
      id: event.id,
      confirmedAt: event.deviceTime,
      confirmedBy: event.userId,
    },
  };
}

/** One of the Opening State's Layaways, checked. */
type CheckedLayaway = {
  customerId: string;
  lines: {
    product: OpeningLayawayLineInput["product"];
    quantity: number;
    heldPrice: Pesos;
  }[];
  holdUntil: string;
  paid: Pesos;
};

/** One of the Opening State's Layaways as checked, or what is wrong with it. */
function checkLayaway(
  layaway: OpeningLayawayInput,
  products: ReadonlyMap<string, Product>,
  customers: ReadonlyMap<string, Customer>,
  now: Date,
):
  | { ok: true; layaway: CheckedLayaway }
  | { ok: false; problem: OpeningLayawayProblem } {
  const fail = (problem: OpeningLayawayProblem) =>
    ({ ok: false, problem }) as const;
  const customer = customers.get(layaway.customerId);
  if (!customer) return fail("CustomerNotFound");
  if (customer.anonymized) return fail("CustomerAnonymized");
  if (!customer.details?.identityDocument)
    return fail("IdentityDocumentMissing");
  if (layaway.lines.length === 0) return fail("NoLines");
  const lines: CheckedLayaway["lines"] = [];
  for (const { product, quantity, heldPrice } of layaway.lines) {
    if (!Number.isSafeInteger(quantity) || quantity < 1)
      return fail("QuantityNotWholeNumber");
    if (!isPesos(heldPrice) || heldPrice <= 0)
      return fail("PriceNotPositivePesos");
    if ("id" in product && !products.has(product.id))
      return fail("ProductNotFound");
    if ("name" in product && !product.name.trim()) return fail("NameMissing");
    lines.push({ product, quantity, heldPrice });
  }
  if (!isDate(layaway.holdUntil)) return fail("HoldDateInvalid");
  if (holdLapsed(layaway.holdUntil, now)) return fail("HoldDatePassed");
  const { paid } = layaway;
  if (!isPesos(paid) || paid < 0) return fail("PaidNotPesos");
  const total = lines.reduce((sum, l) => sum + l.quantity * l.heldPrice, 0);
  if (paid > total) return fail("PaidBeyondTotal");
  return {
    ok: true,
    layaway: {
      customerId: layaway.customerId,
      lines,
      holdUntil: layaway.holdUntil,
      paid,
    },
  };
}

/** Records one Business Event of the Opening State, in the domain that owns it. */
function append(
  { events, clock, ids }: Ports,
  actor: Actor,
  domain: string,
  type: string,
  payload: unknown,
) {
  return events.append({
    id: ids.next(),
    type,
    domain,
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: clock.now(),
    authorization: null,
  });
}

/** A calendar date as "YYYY-MM-DD" that exists, such as "2027-01-15". */
function isDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(Date.parse(value)).toISOString().startsWith(value)
  );
}

const COUNTS = [
  "counted",
  "uncounted",
  "layaways",
  "payables",
  "advances",
  "unitCosts",
] as const;

function openingStateConfirmed(event: BusinessEvent): OpeningStateConfirmed {
  const { payload } = event;
  // Payloads arrive through sync from other Devices, so they are checked.
  if (
    isRecord(payload) &&
    isPesos(payload.openingCash) &&
    COUNTS.every((count) => Number.isSafeInteger(payload[count]))
  )
    return {
      openingCash: payload.openingCash,
      counted: Number(payload.counted),
      uncounted: Number(payload.uncounted),
      layaways: Number(payload.layaways),
      payables: Number(payload.payables),
      advances: Number(payload.advances),
      unitCosts: Number(payload.unitCosts),
    };
  throw new Error(`Business Event ${event.id} is not a valid Opening State.`);
}
