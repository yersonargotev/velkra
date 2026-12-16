/**
 * Sales: a Seller or the Administrator records the Sale Lines agreed with the
 * Customer, each at its agreed unit price beside the Product's Reference
 * Price, and the payments that settle it exactly, in cash and any Transfer
 * Accounts. Stock never blocks a Sale: it only moves Stock (see stock).
 */
import { listUsers } from "../access";
import {
  accountsById,
  isPaymentMethod,
  isRecord,
  type Named,
  namedMethod,
  type PaymentMethod,
  sameMethod,
  storedMethod,
  usable,
} from "../cash";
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
import { isPhoto, storePhoto } from "../photos";
import { listPurchases } from "../purchasing";
import { beyondDiscountLimit, discountLimit } from "./discount-limit";
import {
  isStoredCost,
  lineCost,
  lineCoster,
  type PurchaseCosts,
  purchaseCosts,
  type StoredCost,
} from "./product-cost";

export const SALE_RECORDED = "SaleRecorded";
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

export type SalePaymentInput = {
  method: PaymentMethod;
  /** Whole Colombian pesos. */
  amount: number;
  /** A compressed photo of the transfer, as a data URL; transfers only. */
  evidencePhoto: string | null;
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

export type SalePayment = {
  method: "cash" | Named;
  amount: Pesos;
  /** The transfer's evidence, read with `readPhoto` from photos. */
  evidencePhotoId: string | null;
};

export type Sale = {
  id: string;
  /** The Customer who bought it; null for a walk-in Sale. */
  customerId: string | null;
  lines: SaleLine[];
  payments: SalePayment[];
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
  | { kind: "NoPayments" }
  | { kind: "PaymentNotPositivePesos" }
  /** Each payment method pays once: cash once, each Transfer Account once. */
  | { kind: "PaymentMethodRepeated" }
  /** No Device knows the Transfer Account, or it was deactivated. */
  | { kind: "TransferAccountUnavailable" }
  /** Evidence goes with transfers only. */
  | { kind: "EvidenceOnCash" }
  | { kind: "PhotoInvalid" }
  /** The payments must exactly equal the total: no Sale is left partly paid. */
  | { kind: "PaymentsDoNotMatchTotal"; total: Pesos; paid: Pesos };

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
type SalePaymentPayload = {
  method: PaymentMethod;
  amount: Pesos;
  evidencePhotoId: string | null;
};
type SaleRecorded = {
  /** Absent on Sales recorded before Customers joined Sales. */
  customerId?: string | null;
  lines: SaleLinePayload[];
  payments: SalePaymentPayload[];
  receiptSeq: number;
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

/**
 * A Sales Receipt's number: its Device's Receipt Prefix and its place in that
 * Device's sequence, in at least six digits, as in "A-000123".
 */
export function receiptNumber(receiptPrefix: string, receiptSeq: number) {
  return `${receiptPrefix}-${String(receiptSeq).padStart(6, "0")}`;
}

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
  const [products, accounts, sales, purchases] = await Promise.all([
    listProducts(ports),
    accountsById(ports),
    ports.events.ofType(SALE_RECORDED),
    listPurchases(ports),
  ]);
  const byId = new Map(products.map((p) => [p.id, p]));
  const sold = new Set(
    sales.flatMap((event) =>
      saleRecorded(event).lines.flatMap((line) =>
        line.serials.map((serial) => unitKey(line.productId, serial)),
      ),
    ),
  );
  // Each line's Product Cost is fixed as the Sale is recorded.
  const costLine = lineCoster(
    purchases,
    sales.map((event) => ({
      at: event.deviceTime,
      id: event.id,
      lines: saleRecorded(event).lines,
    })),
  );
  const inSale = new Set<string>();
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
    const checked = unitSerials(product, quantity, line.serials);
    if (!checked.ok) return checked;
    const { serials } = checked;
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
    saleLines.push({
      productId,
      quantity,
      referencePrice,
      unitPrice,
      serials,
      pendingDelivery: line.pendingDelivery === true,
      cost: costLine({ productId, quantity, serials }),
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

  if (payments.length === 0)
    return { ok: false, error: { kind: "NoPayments" } };
  const checked: (SalePaymentInput & { amount: Pesos })[] = [];
  for (const payment of payments) {
    const { amount, method, evidencePhoto } = payment;
    if (!isPesos(amount) || amount <= 0)
      return { ok: false, error: { kind: "PaymentNotPositivePesos" } };
    if (checked.some((earlier) => sameMethod(earlier.method, method)))
      return { ok: false, error: { kind: "PaymentMethodRepeated" } };
    if (!usable(method, accounts))
      return { ok: false, error: { kind: "TransferAccountUnavailable" } };
    if (method === "cash" && evidencePhoto !== null)
      return { ok: false, error: { kind: "EvidenceOnCash" } };
    if (evidencePhoto !== null && !isPhoto(evidencePhoto))
      return { ok: false, error: { kind: "PhotoInvalid" } };
    checked.push({ ...payment, amount });
  }
  const total = pesos(saleTotal(saleLines));
  const paid = pesos(checked.reduce((sum, p) => sum + p.amount, 0));
  if (paid !== total)
    return {
      ok: false,
      error: { kind: "PaymentsDoNotMatchTotal", total, paid },
    };

  const salePayments: SalePaymentPayload[] = [];
  for (const { method, amount, evidencePhoto } of checked)
    salePayments.push({
      method: storedMethod(method),
      amount,
      evidencePhotoId:
        evidencePhoto === null
          ? null
          : // oxlint-disable-next-line eslint/no-await-in-loop -- photos are stored in order
            await storePhoto(ports, actor, evidencePhoto),
    });
  const payload: SaleRecorded = {
    customerId,
    lines: saleLines,
    payments: salePayments,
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
  return {
    ok: true,
    sale: toSale(event, accounts, null, purchaseCosts(purchases)),
  };
}

/**
 * The next number in this Device's own receipt sequence. Only this Device
 * records with its id, and it holds every event it recorded, so the sequence
 * has no gaps and no other Device's numbers can collide with it. One tab at a
 * time holds the Device's database, so no other writer takes the same number.
 */
async function nextReceiptSeq(ports: Pick<Ports, "events">, deviceId: string) {
  const sales = await ports.events.ofType(SALE_RECORDED);
  return sales.filter((sale) => sale.deviceId === deviceId).length + 1;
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
  const [accounts, purchases] = await Promise.all([
    accountsById(ports),
    listPurchases(ports),
  ]);
  return {
    ok: true,
    sale: toSale(sale, accounts, reference, purchaseCosts(purchases)),
  };
}

/**
 * A Seller's lines beyond the Discount Limit need an Administrator's
 * Authorization, which the Sale then records; the Administrator's own never do.
 */
async function discountAuthorization(
  ports: Pick<Ports, "events">,
  actor: Actor,
  lines: SaleLinePayload[],
): Promise<
  | { ok: true; authorization: Authorization | null }
  | { ok: false; error: RecordSaleError }
> {
  if (actor.role === "administrator") return { ok: true, authorization: null };
  const limit = await discountLimit(ports);
  const productIds = lines
    .filter((line) =>
      beyondDiscountLimit(line.referencePrice, line.unitPrice, limit),
    )
    .map((line) => line.productId);
  if (productIds.length === 0) return { ok: true, authorization: null };
  const reason = actor.authorization?.reason.trim();
  const authorizedBy = actor.authorization?.authorizedBy;
  const byAdministrator = (await listUsers(ports)).some(
    (user) => user.id === authorizedBy && user.role === "administrator",
  );
  if (reason && authorizedBy && byAdministrator)
    return { ok: true, authorization: { authorizedBy, reason } };
  return {
    ok: false,
    error: { kind: "DiscountBeyondLimit", limit, productIds },
  };
}

/** Every Sale, oldest first, naming its Transfer Accounts as they are named now. */
export async function listSales(ports: Pick<Ports, "events">): Promise<Sale[]> {
  const [events, accounts, references, purchases] = await Promise.all([
    ports.events.ofType(SALE_RECORDED),
    accountsById(ports),
    fiscalDocumentReferences(ports),
    listPurchases(ports),
  ]);
  const costs = purchaseCosts(purchases);
  return events.map((event) =>
    toSale(event, accounts, references.get(event.id) ?? null, costs),
  );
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
  const { customerId, lines, payments, receiptSeq } = saleRecorded(event);
  return {
    id: event.id,
    customerId,
    lines: lines.map(({ cost, ...line }) => ({
      ...line,
      productCost: lineCost(cost, line.productId, costs),
    })),
    payments: payments.map((payment) => ({
      method: namedMethod(payment.method, accounts, event.id),
      amount: payment.amount,
      evidencePhotoId: payment.evidencePhotoId,
    })),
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

function isPayment(value: unknown): value is SalePaymentPayload {
  return (
    isRecord(value) &&
    isPaymentMethod(value.method) &&
    isPesos(value.amount) &&
    (value.evidencePhotoId === null ||
      typeof value.evidencePhotoId === "string")
  );
}

/** A Sale's Business Event as read, older payloads filled in. */
type StoredSale = {
  customerId: string | null;
  lines: (Omit<SaleLine, "productCost"> & { cost: StoredCost | null })[];
  payments: SalePaymentPayload[];
  receiptSeq: number;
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
    payload.payments.every(isPayment) &&
    Number.isSafeInteger(payload.receiptSeq)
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
    };
  throw new Error(`Business Event ${event.id} is not a valid Sale.`);
}
