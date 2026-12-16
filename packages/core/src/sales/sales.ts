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
import { listRefundPayments, type RefundPayment } from "./refunds";

export { SALE_RECORDED };
export const FISCAL_DOCUMENT_REFERENCE_ADDED = "FiscalDocumentReferenceAdded";
export const SALE_REVERSED = "SaleReversed";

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

/**
 * The Sale Line a Product Change replaced with this Sale, and what that line
 * was paid that this Sale took as payment: its payments cover the rest.
 */
export type SaleChangeOf = {
  saleId: string;
  /** The replaced line's place in that Sale. */
  line: number;
  credit: Pesos;
};

/** A Sale Line a Sale Reversal undid, and whether its units came back to Stock. */
export type ReversedLine = {
  /** The line's place in the Sale. */
  line: number;
  /** Whether its units came back sellable and returned to Stock. */
  restocked: boolean;
};

/**
 * The Administrator's reasoned undoing of some or all of a Sale's lines,
 * recorded beside the Sale, or of one line a Product Change replaced.
 */
export type SaleReversal = {
  id: string;
  reason: string;
  lines: ReversedLine[];
  /**
   * The Sale a Product Change made of the replaced line, whose id this
   * reversal shares; null for a Sale Reversal.
   */
  changedTo: string | null;
  /**
   * What it owes the Customer: its lines at their agreed prices, less what a
   * Product Change's new Sale took of them. Nothing for a Sale from a
   * Layaway, whose Installments stay on the Layaway.
   */
  refund: Pesos;
  /** The Refund handed over for it; null while it is pending or owes nothing. */
  refundPaid: RefundPayment | null;
  recordedAt: Date;
  recordedBy: string;
  deviceId: string;
};

export type Sale = {
  id: string;
  /** The Customer who bought it; null for a walk-in Sale. */
  customerId: string | null;
  lines: SaleLine[];
  /**
   * None for a Sale from a Layaway, which its Installments paid; for a
   * Product Change's Sale, what the replaced line's credit left to pay.
   */
  payments: SalePayment[];
  /**
   * The Layaway converted into this Sale, whose Installments paid it, so it
   * brings no money into the Register; null for any other Sale.
   */
  layawayId: string | null;
  /** The line a Product Change replaced with this Sale; null for any other Sale. */
  changeOf: SaleChangeOf | null;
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
  /** Its Sale Reversals, oldest first in Device time; none for most Sales. */
  reversals: SaleReversal[];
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

export type SaleLinePayload = {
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
export type SaleRecorded = {
  /** Absent on Sales recorded before Customers joined Sales. */
  customerId?: string | null;
  lines: SaleLinePayload[];
  payments: StoredPayment[];
  receiptSeq: number;
  /** Only on a Sale from a Layaway. */
  layawayId?: string;
  /** Only on a Product Change's Sale. */
  changeOf?: SaleChanged;
  /** Why a Product Change's Sale replaced the line; only on one. */
  reason?: string;
};
/**
 * The Sale Line a Product Change replaced, with its units, so Stock reads
 * them without the Sale, and whether they came back sellable.
 */
export type SaleChanged = SaleReversedLine & { saleId: string };
type FiscalDocumentReferenceAdded = { saleId: string; reference: string };
export type SaleReversedLine = {
  line: number;
  /** The line's units, so Stock reads them without the Sale. */
  productId: string;
  quantity: number;
  serials: string[];
  restock: boolean;
};
/** A Sale Reversal's payload, as reverseSale records it. */
export type SaleReversed = {
  saleId: string;
  reason: string;
  lines: SaleReversedLine[];
};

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
export async function productCosts(ports: Pick<Ports, "events">) {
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
 * none was sold by a Sale this Device knows, unless a Sale Reversal undid it
 * or it is the line a Product Change replaces, given as `replaced`.
 */
export async function serialChecker(
  ports: Pick<Ports, "events">,
  replaced?: { saleId: string; line: number },
) {
  const sold = new Set(
    (await listSales(ports)).flatMap((sale) => {
      const undone = reversedLines(sale);
      if (sale.id === replaced?.saleId) undone.add(replaced.line);
      return sale.lines
        .filter((_, index) => !undone.has(index))
        .flatMap((line) =>
          line.serials.map((serial) => unitKey(line.productId, serial)),
        );
    }),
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
  const sale = (await listSales(ports)).find(({ id }) => id === input.saleId);
  if (!sale) return { ok: false, error: { kind: "SaleNotFound" } };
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
  return { ok: true, sale: { ...sale, fiscalDocumentReference: reference } };
}

/**
 * Every Sale, oldest first, with its Sale Reversals and their Refunds,
 * naming its Transfer Accounts as they are named now.
 */
export async function listSales(ports: Pick<Ports, "events">): Promise<Sale[]> {
  const [events, accounts, references, reversed, refunds] = await Promise.all([
    ports.events.ofType(SALE_RECORDED),
    accountsById(ports),
    fiscalDocumentReferences(ports),
    ports.events.ofType(SALE_REVERSED),
    listRefundPayments(ports),
  ]);
  const costs = await completedCosts(ports, events);
  const sales = events.map((event) =>
    toSale(event, accounts, references.get(event.id) ?? null, costs),
  );
  // A Sale Reversal undoes its lines; a Product Change's Sale, the line it replaced.
  const undoings: Undoing[] = [
    ...reversed.map((event) => {
      const { saleId, reason, lines } = saleReversed(event);
      return undoing(event, {
        saleId,
        reason,
        lines,
        changedTo: null,
        credit: 0,
      });
    }),
    ...events.flatMap((event, i) => {
      const changeOf = saleRecorded(event).changeOf;
      return changeOf
        ? [
            undoing(event, {
              saleId: changeOf.saleId,
              reason: changeOf.reason,
              lines: [changeOf],
              changedTo: event.id,
              credit: sales[i]?.changeOf?.credit ?? 0,
            }),
          ]
        : [];
    }),
  ];
  const reversalsOf = new Map<string, Undoing[]>();
  // Devices share no other clock; reversals fall into place by when they were made.
  for (const item of undoings.toSorted(
    (a, b) =>
      a.recordedAt.getTime() - b.recordedAt.getTime() ||
      a.id.localeCompare(b.id),
  ))
    reversalsOf.set(item.saleId, [
      ...(reversalsOf.get(item.saleId) ?? []),
      item,
    ]);
  // Two Devices offline may each pay the same Refund: the first one paid it.
  const paidFor = new Map<string, RefundPayment>();
  for (const refund of refunds)
    if (!paidFor.has(refund.owedBy)) paidFor.set(refund.owedBy, refund);
  for (const sale of sales)
    sale.reversals = saleReversals(
      sale,
      reversalsOf.get(sale.id) ?? [],
      paidFor,
    );
  return sales;
}

/** Something that undoes Sale Lines: a Sale Reversal, or a Product Change's Sale. */
type Undoing = {
  id: string;
  saleId: string;
  reason: string;
  lines: { line: number; restock: boolean }[];
  /** The Product Change's Sale; null for a Sale Reversal. */
  changedTo: string | null;
  /** What a Product Change's Sale took of what the line was paid. */
  credit: number;
  recordedAt: Date;
  recordedBy: string;
  deviceId: string;
};

function undoing(
  event: BusinessEvent,
  what: Pick<Undoing, "saleId" | "reason" | "changedTo" | "credit"> & {
    lines: readonly { line: number; restock: boolean }[];
  },
): Undoing {
  return {
    id: event.id,
    saleId: what.saleId,
    reason: what.reason,
    lines: what.lines.map(({ line, restock }) => ({ line, restock })),
    changedTo: what.changedTo,
    credit: what.credit,
    recordedAt: event.deviceTime,
    recordedBy: event.userId,
    deviceId: event.deviceId,
  };
}

/**
 * A Sale's reversals as they stand: a line two Devices offline both reversed
 * counts once, for the first, and a reversal left with no line is dropped.
 */
function saleReversals(
  sale: Sale,
  undoings: readonly Undoing[],
  paidFor: ReadonlyMap<string, RefundPayment>,
): SaleReversal[] {
  const undone = new Set<number>();
  const reversals: SaleReversal[] = [];
  for (const item of undoings) {
    const { id, reason, lines, changedTo, credit } = item;
    const undoneNow: ReversedLine[] = [];
    let refund = 0;
    for (const { line, restock } of lines) {
      const saleLine = sale.lines[line];
      if (!saleLine || undone.has(line)) continue;
      undone.add(line);
      undoneNow.push({ line, restocked: restock });
      refund += saleLine.quantity * saleLine.unitPrice;
    }
    if (undoneNow.length === 0) continue;
    const owed =
      sale.layawayId === null ? pesos(Math.max(0, refund - credit)) : pesos(0);
    reversals.push({
      id,
      reason,
      lines: undoneNow,
      changedTo,
      refund: owed,
      refundPaid: owed > 0 ? (paidFor.get(id) ?? null) : null,
      recordedAt: item.recordedAt,
      recordedBy: item.recordedBy,
      deviceId: item.deviceId,
    });
  }
  return reversals;
}

/** The places of the Sale's lines its Sale Reversals undid. */
export function reversedLines(sale: Pick<Sale, "reversals">) {
  return new Set(
    sale.reversals.flatMap((reversal) =>
      reversal.lines.map(({ line }) => line),
    ),
  );
}

/** Whether the Sale Reversal still owes its Customer a Refund. */
export function refundPending(
  reversal: Pick<SaleReversal, "refund" | "refundPaid">,
) {
  return reversal.refund > 0 && reversal.refundPaid === null;
}

/** Whether Sale Reversals undid every line of the Sale. */
export function wholeSaleReversed(sale: Pick<Sale, "lines" | "reversals">) {
  return reversedLines(sale).size === sale.lines.length;
}

/** The Sale's lines no Sale Reversal undid. */
export function standingLines(sale: Pick<Sale, "lines" | "reversals">) {
  const undone = reversedLines(sale);
  return sale.lines.filter((_, line) => !undone.has(line));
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

/**
 * The units a Sale Reversal's Business Event undid, by their Sale and line,
 * and whether they returned to Stock. A line two Devices offline both
 * reversed appears in both; Stock counts it once.
 */
export function reversedUnits(event: BusinessEvent): {
  saleId: string;
  line: number;
  productId: string;
  quantity: number;
  serials: string[];
  restock: boolean;
}[] {
  const { saleId, lines } = saleReversed(event);
  return lines.map(({ line, productId, quantity, serials, restock }) => ({
    saleId,
    line,
    productId,
    quantity,
    serials,
    restock,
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
 * Devices offline can record: one for each Sale after the first. A line a
 * Sale Reversal undid no longer sells its units.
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
    for (const { productId, serials } of standingLines(sale))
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
  const { customerId, lines, payments, receiptSeq, layawayId, changeOf } =
    saleRecorded(event);
  const total = pesos(saleTotal(lines));
  const paid = payments.reduce((sum, { amount }) => sum + amount, 0);
  return {
    id: event.id,
    customerId,
    // Each line is a fresh copy, without its stored cost.
    lines: lines.map(({ cost, ...line }) =>
      Object.assign(line, {
        productCost: lineCost(cost, line.productId, costs),
      }),
    ),
    payments: payments.map((payment) =>
      namedPayment(payment, accounts, event.id),
    ),
    layawayId,
    changeOf: changeOf && {
      saleId: changeOf.saleId,
      line: changeOf.line,
      credit: pesos(Math.max(0, total - paid)),
    },
    total,
    receiptSeq,
    fiscalDocumentReference,
    recordedAt: event.deviceTime,
    recordedBy: event.userId,
    deviceId: event.deviceId,
    authorization: event.authorization,
    // listSales adds them; a Sale just recorded has none.
    reversals: [],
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
  changeOf: (SaleChanged & { reason: string }) | null;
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
    (payload.layawayId === undefined ||
      typeof payload.layawayId === "string") &&
    (payload.changeOf === undefined ||
      (isSaleChanged(payload.changeOf) && typeof payload.reason === "string"))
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
      changeOf:
        payload.changeOf && typeof payload.reason === "string"
          ? { ...storedChange(payload.changeOf), reason: payload.reason }
          : null,
    };
  throw new Error(`Business Event ${event.id} is not a valid Sale.`);
}

function isSaleChanged(value: unknown): value is SaleChanged {
  return (
    isRecord(value) && typeof value.saleId === "string" && isReversedLine(value)
  );
}

/** A Product Change as read, without anything else a payload might carry. */
function storedChange({
  saleId,
  line,
  productId,
  quantity,
  serials,
  restock,
}: SaleChanged): SaleChanged {
  return { saleId, line, productId, quantity, serials, restock };
}

/**
 * The units of the Sale Line a Product Change's Sale replaced, by its Sale
 * and line, and whether they returned to Stock; none for any other Sale. A
 * line a Sale Reversal also undid appears in both; Stock counts it once.
 */
export function replacedUnits(
  event: BusinessEvent,
): ReturnType<typeof reversedUnits> {
  const { changeOf } = saleRecorded(event);
  return changeOf
    ? [
        {
          saleId: changeOf.saleId,
          line: changeOf.line,
          productId: changeOf.productId,
          quantity: changeOf.quantity,
          serials: changeOf.serials,
          restock: changeOf.restock,
        },
      ]
    : [];
}

function isReversedLine(value: unknown): value is SaleReversedLine {
  return (
    isRecord(value) &&
    Number.isSafeInteger(value.line) &&
    typeof value.productId === "string" &&
    Number.isSafeInteger(value.quantity) &&
    Array.isArray(value.serials) &&
    value.serials.every((serial) => typeof serial === "string") &&
    typeof value.restock === "boolean"
  );
}

function saleReversed(event: BusinessEvent): SaleReversed {
  const { payload } = event;
  if (
    isRecord(payload) &&
    typeof payload.saleId === "string" &&
    typeof payload.reason === "string" &&
    Array.isArray(payload.lines) &&
    payload.lines.every(isReversedLine)
  )
    return {
      saleId: payload.saleId,
      reason: payload.reason,
      lines: payload.lines.map(
        ({ line, productId, quantity, serials, restock }) => ({
          line,
          productId,
          quantity,
          serials,
          restock,
        }),
      ),
    };
  throw new Error(`Business Event ${event.id} is not a valid Sale Reversal.`);
}
