/**
 * Sales: a Seller or the Administrator records the Sale Lines agreed with the
 * Customer, each at its agreed unit price beside the Product's Reference
 * Price, and the payments that settle it exactly, in cash and any Transfer
 * Accounts; a Layaway paid in full becomes a Sale its Installments paid.
 * Stock never blocks a Sale: it only moves Stock (see stock).
 */
import { accountsById, isRecord } from "../cash";
import {
  isStoredSerials,
  listProducts,
  normalizeSerial,
  unitSerials,
  type UnitSerialsError,
} from "../catalog";
import { listCustomers } from "../customers";
import type { Actor, Authorization, BusinessEvent, Ports } from "../events";
import { isPesos, type Pesos } from "../money";
import { listOpeningCosts, listPurchases } from "../purchasing";
import { nextReceiptSeq, SALE_RECORDED } from "../receipts";
import { discountAuthorization } from "./discount-limit";
import {
  checkPayments,
  isStoredPayment,
  namedPayment,
  type PaymentError,
  type SalePayment,
  type SalePaymentInput,
  type StoredPayment,
  storePayments,
} from "./payments";
import {
  isStoredCost,
  lineCost,
  lineCoster,
  type PurchaseCosts,
  purchaseCosts,
  type StoredCost,
} from "./product-cost";

export { SALE_RECORDED };
export const FISCAL_DOCUMENT_REFERENCE_ADDED = "FiscalDocumentReferenceAdded";

/** The longest Fiscal Document Reference, in characters. */
export const FISCAL_DOCUMENT_REFERENCE_MAX = 60;

export type SaleLineInput = {
  productId: string;
  /** Whole units, at least one. */
  quantity: number;
  /** The unit price agreed with the Customer, in whole pesos. */
  unitPrice: number;
  /** A Serialized Product's serial for each unit; none for any other. */
  serials?: readonly string[];
  /** Paid now, handed over later: it stays at the Store until delivered. */
  pendingDelivery?: boolean;
};

export type SaleInput = {
  /** Required when a line is a Pending Delivery, optional otherwise. */
  customerId?: string | null;
  lines: SaleLineInput[];
  payments: SalePaymentInput[];
};

/** One Product and quantity within a Sale. */
export type SaleLine = {
  productId: string;
  quantity: number;
  /** The Product's Reference Price when the Sale was made. */
  referencePrice: Pesos;
  /** The unit price agreed with the Customer, above or below the Reference Price. */
  unitPrice: Pesos;
  /** The serial of each unit of a Serialized Product; empty for any other. */
  serials: string[];
  /** Whether its units left Stock at Sale time but stay at the Store until delivered. */
  pendingDelivery: boolean;
  /**
   * What its units cost the Store together, fixed at Sale time; null while
   * any unit's cost is unknown. Administrator-only.
   */
  productCost: Pesos | null;
};

export type Sale = {
  id: string;
  /** The Customer who bought it; null for a walk-in Sale. */
  customerId: string | null;
  lines: SaleLine[];
  /** None for a Sale from a Layaway, which its Installments paid. */
  payments: SalePayment[];
  /**
   * The Layaway converted into this Sale, whose Installments paid it, so it
   * brings no money into the Register; null for any other Sale.
   */
  layawayId: string | null;
  /** What the lines add up to, which the payments equal. */
  total: Pesos;
  /**
   * Its Sales Receipt's place in its Device's own sequence: 1, 2, 3… with no
   * gaps. Read it with `receiptNumber` and the Device's Receipt Prefix.
   */
  receiptSeq: number;
  /** The fiscal document another system issued for it, as last added. */
  fiscalDocumentReference: string | null;
  recordedAt: Date;
  recordedBy: string;
  deviceId: string;
  /** An Administrator's Authorization of a Discount beyond the Discount Limit, if one was needed. */
  authorization: Authorization | null;
};

export type RecordSaleError =
  | { kind: "NoLines" }
  | { kind: "QuantityNotWholeNumber" }
  | { kind: "PriceNotPositivePesos" }
  | { kind: "ProductNotFound" }
  /** A Product is sold only once the Administrator sets its Reference Price. */
  | { kind: "ReferencePriceMissing"; productId: string }
  /** A Pending Delivery is handed to someone: the Sale names its Customer. */
  | { kind: "CustomerRequired" }
  | { kind: "CustomerNotFound" }
  | { kind: "CustomerAnonymized" }
  /**
   * A Seller's line gives more Discount than the Discount Limit, and no
   * Administrator authorized it.
   */
  | { kind: "DiscountBeyondLimit"; limit: number; productIds: string[] }
  /** Each unit of a Serialized Product is sold with its serial. */
  | { kind: "SerialRequired"; productId: string }
  /** A serial repeated within one line, or across the Sale's lines. */
  | UnitSerialsError
  /** A Sale this Device knows already sold the unit. */
  | { kind: "SerialAlreadySold"; serial: string }
  | PaymentError
  /** The payments must exactly equal the total: no Sale is left partly paid. */
  | { kind: "PaymentsDoNotMatchTotal"; total: Pesos; paid: Pesos };

/** A Layaway paid in full, as the Sale it becomes. */
export type LayawaySaleInput = {
  layawayId: string;
  customerId: string;
  lines: {
    productId: string;
    quantity: number;
    /** The Reference Price the Layaway held its price beside. */
    referencePrice: Pesos;
    /** The Layaway's held price. */
    unitPrice: Pesos;
    /** A Serialized Product's serial for each unit; none for any other. */
    serials?: readonly string[];
    /** Paid already, handed over later. */
    pendingDelivery?: boolean;
  }[];
};

/** Why the serials typed for a Sale's units are refused. */
type SaleSerialError =
  | { kind: "SerialRequired"; productId: string }
  | UnitSerialsError
  | { kind: "SerialAlreadySold"; serial: string };

export type RecordLayawaySaleError =
  { kind: "ProductNotFound" } | SaleSerialError;

export type RecordSaleResult =
  { ok: true; sale: Sale } | { ok: false; error: RecordSaleError };

type SaleLinePayload = {
  productId: string;
  quantity: number;
  referencePrice: Pesos;
  unitPrice: Pesos;
  serials: string[];
  /** Absent on Sales recorded before Pending Deliveries existed. */
  pendingDelivery?: boolean;
  /** Absent on Sales recorded before Product Cost was fixed on them. */
  cost?: StoredCost;
};
type SaleRecorded = {
  /** Absent on Sales recorded before Customers joined Sales. */
  customerId?: string | null;
  lines: SaleLinePayload[];
  payments: StoredPayment[];
  receiptSeq: number;
  /** Only on a Sale from a Layaway. */
  layawayId?: string;
};
type FiscalDocumentReferenceAdded = { saleId: string; reference: string };

export type FiscalDocumentReferenceInput = {
  saleId: string;
  /** As typed: an electronic invoice number, for example. */
  reference: string;
};

export type AddFiscalDocumentReferenceError =
  | { kind: "SaleNotFound" }
  | { kind: "ReferenceEmpty" }
  | { kind: "ReferenceTooLong" };

export type AddFiscalDocumentReferenceResult =
  | { ok: true; sale: Sale }
  | { ok: false; error: AddFiscalDocumentReferenceError };

/** What the lines add up to: each quantity at its agreed unit price. */
export function saleTotal(
  lines: readonly { quantity: number; unitPrice: number }[],
) {
  return lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
}

/**
 * A line's Discount as a percentage of its Reference Price: 10 for a unit
 * agreed at 90 % of it, 0 at the Reference Price, and negative above it.
 */
export function discountPercent(referencePrice: number, unitPrice: number) {
  return ((referencePrice - unitPrice) * 100) / referencePrice;
}

/** A sum of pesos, which stays whole pesos. */
function pesos(amount: number): Pesos {
  if (!isPesos(amount)) throw new Error(`${amount} is not whole pesos.`);
  return amount;
}

/**
 * Records a Sale whose payments exactly equal its total, or rejects it
 * without recording anything. Stock never refuses a Sale, but each unit of
 * a Serialized Product needs its serial, and a serial this Device knows was
 * sold is not sold again.
 */
export async function recordSale(
  ports: Ports,
  actor: Actor,
  input: SaleInput,
): Promise<RecordSaleResult> {
  const { lines, payments } = input;
  if (lines.length === 0) return { ok: false, error: { kind: "NoLines" } };
  if (
    lines.some(
      ({ quantity }) => !Number.isSafeInteger(quantity) || quantity < 1,
    )
  )
    return { ok: false, error: { kind: "QuantityNotWholeNumber" } };
  const [products, accounts, serialsOf, costs] = await Promise.all([
    listProducts(ports),
    accountsById(ports),
    serialChecker(ports),
    productCosts(ports),
  ]);
  const byId = new Map(products.map((p) => [p.id, p]));
  const saleLines: SaleLinePayload[] = [];
  for (const line of lines) {
    const { productId, quantity, unitPrice } = line;
    if (!isPesos(unitPrice) || unitPrice <= 0)
      return { ok: false, error: { kind: "PriceNotPositivePesos" } };
    const product = byId.get(productId);
    if (!product) return { ok: false, error: { kind: "ProductNotFound" } };
    const { referencePrice } = product;
    if (referencePrice === null)
      return { ok: false, error: { kind: "ReferencePriceMissing", productId } };
    const checked = serialsOf(product, quantity, line.serials);
    if (!checked.ok) return checked;
    const { serials } = checked;
    saleLines.push({
      productId,
      quantity,
      referencePrice,
      unitPrice,
      serials,
      pendingDelivery: line.pendingDelivery === true,
      cost: costs.costLine({ productId, quantity, serials }),
    });
  }
  const customerId = input.customerId ?? null;
  if (customerId === null) {
    if (saleLines.some((line) => line.pendingDelivery))
      return { ok: false, error: { kind: "CustomerRequired" } };
  } else {
    const customer = (await listCustomers(ports)).find(
      ({ id }) => id === customerId,
    );
    if (!customer) return { ok: false, error: { kind: "CustomerNotFound" } };
    if (customer.anonymized)
      return { ok: false, error: { kind: "CustomerAnonymized" } };
  }
  const approved = await discountAuthorization(ports, actor, saleLines);
  if (!approved.ok) return approved;

  const checked = checkPayments(payments, accounts);
  if (!checked.ok) return checked;
  const total = pesos(saleTotal(saleLines));
  const { paid } = checked.checked;
  if (paid !== total)
    return {
      ok: false,
      error: { kind: "PaymentsDoNotMatchTotal", total, paid },
    };

  const payload: SaleRecorded = {
    customerId,
    lines: saleLines,
    payments: await storePayments(ports, actor, checked.checked),
    receiptSeq: await nextReceiptSeq(ports, actor.deviceId),
  };
  const event = await ports.events.append({
    id: ports.ids.next(),
    type: SALE_RECORDED,
    domain: "sales",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: ports.clock.now(),
    authorization: approved.authorization,
  });
  return { ok: true, sale: toSale(event, accounts, null, costs.completed) };
}

/**
 * Records the Sale a Layaway paid in full becomes, at its held prices, with
 * no payments: its Installments paid it, so it brings no money into the
 * Register. Stock never refuses it, but each unit of a Serialized Product
 * needs its serial, as in any Sale. The layaways domain checks the Layaway.
 */
export async function recordLayawaySale(
  ports: Ports,
  actor: Actor,
  input: LayawaySaleInput,
): Promise<
  { ok: true; sale: Sale } | { ok: false; error: RecordLayawaySaleError }
> {
  const [products, accounts, serialsOf, costs] = await Promise.all([
    listProducts(ports),
    accountsById(ports),
    serialChecker(ports),
    productCosts(ports),
  ]);
  const byId = new Map(products.map((p) => [p.id, p]));
  const lines: SaleLinePayload[] = [];
  for (const line of input.lines) {
    const { productId, quantity, referencePrice, unitPrice } = line;
    const product = byId.get(productId);
    if (!product) return { ok: false, error: { kind: "ProductNotFound" } };
    const checked = serialsOf(product, quantity, line.serials);
    if (!checked.ok) return checked;
    lines.push({
      productId,
      quantity,
      referencePrice,
      unitPrice,
      serials: checked.serials,
      pendingDelivery: line.pendingDelivery === true,
      cost: costs.costLine({
        productId,
        quantity,
        serials: checked.serials,
      }),
    });
  }
  const payload: SaleRecorded = {
    customerId: input.customerId,
    lines,
    payments: [],
    receiptSeq: await nextReceiptSeq(ports, actor.deviceId),
    layawayId: input.layawayId,
  };
  const event = await ports.events.append({
    id: ports.ids.next(),
    type: SALE_RECORDED,
    domain: "sales",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: ports.clock.now(),
    authorization: null,
  });
  return { ok: true, sale: toSale(event, accounts, null, costs.completed) };
}

/**
 * Fixes the Product Cost of a new Sale's lines, one line after another, from
 * the Purchases, the Opening State's unit costs, and the Sales this Device
 * knows; `completed` reads the costs of Purchases completed since.
 */
async function productCosts(ports: Pick<Ports, "events">) {
  const [purchases, sales, openingCosts] = await Promise.all([
    listPurchases(ports),
    ports.events.ofType(SALE_RECORDED),
    listOpeningCosts(ports),
  ]);
  return {
    costLine: lineCoster(
      purchases,
      sales.map((event) => ({
        at: event.deviceTime,
        id: event.id,
        lines: saleRecorded(event).lines,
      })),
      openingCosts,
    ),
    completed: purchaseCosts(purchases),
  };
}

/**
 * Checks the serials typed for one Sale's units, one line after another: a
 * Serialized Product's units each need one, none repeats within the Sale, and
 * none was sold by a Sale this Device knows.
 */
async function serialChecker(ports: Pick<Ports, "events">) {
  const sold = new Set(
    (await ports.events.ofType(SALE_RECORDED)).flatMap((event) =>
      saleRecorded(event).lines.flatMap((line) =>
        line.serials.map((serial) => unitKey(line.productId, serial)),
      ),
    ),
  );
  const inSale = new Set<string>();
  return (
    product: { id: string; serialized: boolean },
    quantity: number,
    typed: readonly string[] | undefined,
  ):
    { ok: true; serials: string[] } | { ok: false; error: SaleSerialError } => {
    const checked = unitSerials(product, quantity, typed);
    if (!checked.ok) return checked;
    const { serials } = checked;
    const productId = product.id;
    if (product.serialized && serials.length < quantity)
      return { ok: false, error: { kind: "SerialRequired", productId } };
    for (const serial of serials) {
      const key = unitKey(productId, serial);
      if (inSale.has(key))
        return { ok: false, error: { kind: "SerialRepeated", serial } };
      if (sold.has(key))
        return { ok: false, error: { kind: "SerialAlreadySold", serial } };
      inSale.add(key);
    }
    return { ok: true, serials };
  };
}

/**
 * Notes on a Sale the fiscal document, such as an electronic invoice, that
 * another system issued for it. Any User may add one; adding another replaces
 * it, and both stay in the Sale's history. Velkra never issues one itself.
 */
export async function addFiscalDocumentReference(
  ports: Ports,
  actor: Actor,
  input: FiscalDocumentReferenceInput,
): Promise<AddFiscalDocumentReferenceResult> {
  const reference = input.reference.trim();
  if (reference === "") return { ok: false, error: { kind: "ReferenceEmpty" } };
  if (reference.length > FISCAL_DOCUMENT_REFERENCE_MAX)
    return { ok: false, error: { kind: "ReferenceTooLong" } };
  const sale = await ports.events.byId(input.saleId);
  if (sale?.type !== SALE_RECORDED)
    return { ok: false, error: { kind: "SaleNotFound" } };
  const payload: FiscalDocumentReferenceAdded = {
    saleId: sale.id,
    reference,
  };
  await ports.events.append({
    id: ports.ids.next(),
    type: FISCAL_DOCUMENT_REFERENCE_ADDED,
    domain: "sales",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: ports.clock.now(),
    authorization: null,
  });
  const [accounts, costs] = await Promise.all([
    accountsById(ports),
    completedCosts(ports, [sale]),
  ]);
  return { ok: true, sale: toSale(sale, accounts, reference, costs) };
}

/** Every Sale, oldest first, naming its Transfer Accounts as they are named now. */
export async function listSales(ports: Pick<Ports, "events">): Promise<Sale[]> {
  const [events, accounts, references] = await Promise.all([
    ports.events.ofType(SALE_RECORDED),
    accountsById(ports),
    fiscalDocumentReferences(ports),
  ]);
  const costs = await completedCosts(ports, events);
  return events.map((event) =>
    toSale(event, accounts, references.get(event.id) ?? null, costs),
  );
}

/**
 * The costs of the Purchases that Sales' lines wait for, read only when one
 * does, so listing Sales reads no Purchases in the usual case.
 */
async function completedCosts(
  ports: Pick<Ports, "events">,
  sales: readonly BusinessEvent[],
): Promise<PurchaseCosts> {
  const waiting = sales.some((event) =>
    saleRecorded(event).lines.some((line) => line.cost?.pending.length),
  );
  return waiting ? purchaseCosts(await listPurchases(ports)) : new Map();
}

/** Each Sale's Fiscal Document Reference as last added, by Sale id. */
async function fiscalDocumentReferences(ports: Pick<Ports, "events">) {
  const references = new Map<string, string>();
  for (const event of await ports.events.ofType(
    FISCAL_DOCUMENT_REFERENCE_ADDED,
  )) {
    const { payload } = event;
    if (
      !isRecord(payload) ||
      typeof payload.saleId !== "string" ||
      typeof payload.reference !== "string"
    )
      throw new Error(
        `Business Event ${event.id} is not a valid Fiscal Document Reference.`,
      );
    references.set(payload.saleId, payload.reference);
  }
  return references;
}

/**
 * The units a Sale's Business Event takes out of each Product's Stock, with
 * the serials of a Serialized Product's units.
 */
export function soldUnits(
  event: BusinessEvent,
): { productId: string; quantity: number; serials: string[] }[] {
  return saleRecorded(event).lines.map(({ productId, quantity, serials }) => ({
    productId,
    quantity,
    serials,
  }));
}

/** A sold unit, found by its serial. */
export type SoldSerial = { serial: string; productId: string; sale: Sale };

/**
 * The sold units whose serial holds what is typed, newest Sale first: what a
 * warranty claim starts from. Fewer than three characters find nothing, as
 * they would match too many serials.
 */
export function findSoldSerials(
  sales: readonly Sale[],
  query: string,
): SoldSerial[] {
  const typed = normalizeSerial(query);
  if (typed.length < 3) return [];
  return sales
    .toSorted(
      (a, b) =>
        b.recordedAt.getTime() - a.recordedAt.getTime() ||
        b.id.localeCompare(a.id),
    )
    .flatMap((sale) =>
      sale.lines.flatMap(({ productId, serials }) =>
        serials
          .filter((serial) => serial.includes(typed))
          .map((serial) => ({ serial, productId, sale })),
      ),
    );
}

/** A unit sold again: the later Sale, and the earlier one that sold it first. */
export type SerialSoldTwice = {
  serial: string;
  productId: string;
  sale: Sale;
  earlier: Sale;
};

/**
 * Every Sale of a unit an earlier Sale already sold, in Device time, as two
 * Devices offline can record: one for each Sale after the first.
 */
export function serialsSoldTwice(sales: readonly Sale[]): SerialSoldTwice[] {
  const first = new Map<string, Sale>();
  const twice: SerialSoldTwice[] = [];
  const inDeviceTime = sales.toSorted(
    (a, b) =>
      a.recordedAt.getTime() - b.recordedAt.getTime() ||
      a.id.localeCompare(b.id),
  );
  for (const sale of inDeviceTime)
    for (const { productId, serials } of sale.lines)
      for (const serial of serials) {
        const unit = unitKey(productId, serial);
        const earlier = first.get(unit);
        if (earlier) twice.push({ serial, productId, sale, earlier });
        else first.set(unit, sale);
      }
  return twice;
}

/** One unit of one Product: the same serial on two Products is two units. */
function unitKey(productId: string, serial: string) {
  return `${productId}\n${serial}`;
}

function toSale(
  event: BusinessEvent,
  accounts: Awaited<ReturnType<typeof accountsById>>,
  fiscalDocumentReference: string | null,
  costs: PurchaseCosts,
): Sale {
  const { customerId, lines, payments, receiptSeq, layawayId } =
    saleRecorded(event);
  return {
    id: event.id,
    customerId,
    lines: lines.map(({ cost, ...line }) => ({
      ...line,
      productCost: lineCost(cost, line.productId, costs),
    })),
    payments: payments.map((payment) =>
      namedPayment(payment, accounts, event.id),
    ),
    layawayId,
    total: pesos(saleTotal(lines)),
    receiptSeq,
    fiscalDocumentReference,
    recordedAt: event.deviceTime,
    recordedBy: event.userId,
    deviceId: event.deviceId,
    authorization: event.authorization,
  };
}

/** A line as stored: Sales recorded before serials were kept have none. */
type StoredLine = Omit<SaleLinePayload, "serials"> & { serials?: string[] };

// Payloads arrive through sync from other Devices, so they are checked.
function isLine(value: unknown): value is StoredLine {
  return (
    isRecord(value) &&
    typeof value.productId === "string" &&
    Number.isSafeInteger(value.quantity) &&
    isPesos(value.referencePrice) &&
    isPesos(value.unitPrice) &&
    isStoredSerials(value.serials) &&
    (value.pendingDelivery === undefined ||
      typeof value.pendingDelivery === "boolean") &&
    (value.cost === undefined || isStoredCost(value.cost))
  );
}

/** A Sale's Business Event as read, older payloads filled in. */
type StoredSale = {
  customerId: string | null;
  lines: (Omit<SaleLine, "productCost"> & { cost: StoredCost | null })[];
  payments: StoredPayment[];
  receiptSeq: number;
  layawayId: string | null;
};

function saleRecorded(event: BusinessEvent): StoredSale {
  const { payload } = event;
  if (
    isRecord(payload) &&
    (payload.customerId === undefined ||
      payload.customerId === null ||
      typeof payload.customerId === "string") &&
    Array.isArray(payload.lines) &&
    payload.lines.every(isLine) &&
    Array.isArray(payload.payments) &&
    payload.payments.every(isStoredPayment) &&
    Number.isSafeInteger(payload.receiptSeq) &&
    (payload.layawayId === undefined || typeof payload.layawayId === "string")
  )
    return {
      customerId: payload.customerId ?? null,
      lines: payload.lines.map(
        ({
          productId,
          quantity,
          referencePrice,
          unitPrice,
          serials,
          pendingDelivery,
          cost,
        }) => ({
          productId,
          quantity,
          referencePrice,
          unitPrice,
          serials: serials ?? [],
          pendingDelivery: pendingDelivery === true,
          cost: cost ?? null,
        }),
      ),
      payments: payload.payments.map(({ method, amount, evidencePhotoId }) => ({
        method,
        amount,
        evidencePhotoId,
      })),
      receiptSeq: Number(payload.receiptSeq),
      layawayId: payload.layawayId ?? null,
    };
  throw new Error(`Business Event ${event.id} is not a valid Sale.`);
}
