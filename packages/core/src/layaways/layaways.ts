/**
 * Layaways: a Customer with an identity document agrees prices for one or
 * more products, held for five months, and pays Installments of any amount
 * until the Layaway is paid in full. A Layaway reserves no Stock. Once its
 * hold ends, a Renewal sets a new hold date and possibly new prices; at any
 * time, a Product Change replaces a line at the new product's Reference
 * Price. Once paid in full, it converts into a Sale its Installments paid;
 * reversing that Sale returns it to Paid in full, its Installments intact.
 * Money paid beyond its total is a pending Refund until the Administrator
 * hands it back. Only she cancels a Layaway, with a reason: everything paid
 * on it is then a pending Refund. Its state is derived from its records and
 * hold date, never stored. The Opening State brings the Layaways active when
 * the Store started, with their hold dates and what was paid on them before.
 */
import { accountsById, isRecord, type PaymentMethod } from "../cash";
import { listProducts } from "../catalog";
import { listCustomers } from "../customers";
import type { Actor, Authorization, BusinessEvent, Ports } from "../events";
import { isPesos, type Pesos } from "../money";
import { INSTALLMENT_RECORDED, nextReceiptSeq } from "../receipts";
import {
  appendRefundPayment,
  checkPayments,
  discountAuthorization,
  type DiscountBeyondLimit,
  isStoredPayment,
  listRefundPayments,
  listSales,
  namedPayment,
  type PaymentError,
  recordLayawaySale,
  type RecordLayawaySaleError,
  type RefundPayment,
  type Sale,
  type SalePayment,
  type SalePaymentInput,
  type StoredPayment,
  storePayments,
  wholeSaleReversed,
} from "../sales";

export const LAYAWAY_OPENED = "LayawayOpened";
export const LAYAWAY_RENEWED = "LayawayRenewed";
export const LAYAWAY_PRODUCT_CHANGED = "LayawayProductChanged";
export const LAYAWAY_CANCELLED = "LayawayCancelled";
export const OPENING_LAYAWAY_RECORDED = "OpeningLayawayRecorded";
export { INSTALLMENT_RECORDED };

/** How long a Layaway holds its prices, in calendar months. */
export const HOLD_MONTHS = 5;

export type LayawayLineInput = {
  productId: string;
  /** Whole units, at least one. */
  quantity: number;
  /** The unit price agreed and held for the Customer, in whole pesos. */
  heldPrice: number;
};

export type OpenLayawayInput = {
  /** A Customer with an identity document. */
  customerId: string;
  lines: LayawayLineInput[];
};

/** One product within a Layaway, with the price held for it. */
export type LayawayLine = {
  productId: string;
  quantity: number;
  /** The Product's Reference Price when the Layaway was opened. */
  referencePrice: Pesos;
  /** The unit price held, above or below the Reference Price. */
  heldPrice: Pesos;
};

/** A partial payment toward a Layaway, with its Installment Receipt's figures. */
export type Installment = {
  id: string;
  layawayId: string;
  payments: SalePayment[];
  /** What the payments add up to. */
  amount: Pesos;
  /** Everything paid on the Layaway up to and including this Installment. */
  totalPaid: Pesos;
  /** What remained to pay after it. */
  balance: Pesos;
  /**
   * Its Installment Receipt's place in its Device's receipt sequence, which
   * Sales Receipts share. Read it with `receiptNumber` from receipts.
   */
  receiptSeq: number;
  recordedAt: Date;
  recordedBy: string;
  deviceId: string;
};

/**
 * A change to a Layaway after it opened, kept in its history: a Renewal,
 * which sets a new hold date and possibly new prices, a Product Change,
 * which replaces one line, or the Sale Reversal of the Sale it converted
 * into, which returns it to Paid in full.
 */
export type LayawayChange =
  | {
      kind: "renewal";
      id: string;
      recordedAt: Date;
      recordedBy: string;
      previousHoldUntil: string;
      holdUntil: string;
      previousLines: LayawayLine[];
      lines: LayawayLine[];
      /** An Administrator's Authorization of a Discount beyond the Discount Limit, if one was needed. */
      authorization: Authorization | null;
    }
  | {
      kind: "productChange";
      id: string;
      recordedAt: Date;
      recordedBy: string;
      /** The replaced line's place among the Layaway's lines. */
      lineIndex: number;
      from: LayawayLine;
      /** The new product, held at its Reference Price. */
      to: LayawayLine;
    }
  | {
      kind: "saleReversed";
      /** The Sale Reversal. */
      id: string;
      recordedAt: Date;
      recordedBy: string;
      saleId: string;
      reason: string;
    }
  | {
      kind: "cancellation";
      id: string;
      recordedAt: Date;
      recordedBy: string;
      reason: string;
    };

export type Layaway = {
  id: string;
  customerId: string;
  /** The lines as last agreed. */
  lines: LayawayLine[];
  /** What the lines add up to at their held prices. */
  total: Pesos;
  /** The last date its prices are held, in America/Bogota, as `2027-05-16`. */
  holdUntil: string;
  /** Oldest first, in Device time. */
  installments: Installment[];
  /** Renewals, Product Changes, and reversed conversions, oldest first, in Device time. */
  changes: LayawayChange[];
  /** What its Installments paid, less the Refunds handed back. */
  paid: Pesos;
  /** What remains to pay: zero once paid in full. */
  balance: Pesos;
  /**
   * What was paid beyond the total, as a Product Change to a cheaper product
   * leaves it: owed back to the Customer until a Refund hands it over.
   */
  pendingRefund: Pesos;
  /** The Refunds handed back, oldest first, in Device time. */
  refunds: RefundPayment[];
  /** The Sale it was converted into, which completed it; null until then, or once that Sale is reversed. */
  saleId: string | null;
  /**
   * The Administrator's cancellation, which owes back everything paid; null
   * while it stands. A conversion another Device recorded first outranks it.
   */
  cancelled: { id: string; reason: string; at: Date; by: string } | null;
  /**
   * What was paid on it before the Store used Velkra, for a Layaway the
   * Opening State brought: it has no Installment Receipt, and no Daily Close
   * counts it. Null for a Layaway opened in Velkra.
   */
  openingPaid: Pesos | null;
  openedAt: Date;
  openedBy: string;
  deviceId: string;
  /** An Administrator's Authorization of a Discount beyond the Discount Limit, if one was needed. */
  authorization: Authorization | null;
};

/**
 * Where a Layaway stands: within its hold, past it, paid in full, completed
 * by its conversion into a Sale, or cancelled by the Administrator. An
 * Expired Layaway still takes Installments, which do not restart its hold.
 */
export type LayawayState =
  "active" | "expired" | "paidInFull" | "completed" | "cancelled";

export type OpenLayawayError =
  | { kind: "NoLines" }
  | { kind: "QuantityNotWholeNumber" }
  | { kind: "PriceNotPositivePesos" }
  | { kind: "ProductNotFound" }
  /** A product is held only once the Administrator sets its Reference Price. */
  | { kind: "ReferencePriceMissing"; productId: string }
  | { kind: "CustomerRequired" }
  | { kind: "CustomerNotFound" }
  | { kind: "CustomerAnonymized" }
  /** A Layaway's Customer needs an identity document on record. */
  | { kind: "IdentityDocumentMissing" }
  | DiscountBeyondLimit;

export type RenewLayawayError =
  | { kind: "LayawayNotFound" }
  /** Only a Layaway whose hold has ended, with a balance, is renewed. */
  | { kind: "LayawayNotExpired" }
  /** One price for each of the Layaway's lines, in order. */
  | { kind: "LinesDoNotMatch" }
  | { kind: "PriceNotPositivePesos" }
  | { kind: "ProductNotFound" }
  | { kind: "ReferencePriceMissing"; productId: string }
  | DiscountBeyondLimit;

export type ChangeLayawayProductError =
  | { kind: "LayawayNotFound" }
  | { kind: "LineNotFound" }
  | { kind: "QuantityNotWholeNumber" }
  | { kind: "ProductNotFound" }
  /** The new product is held at its Reference Price, which it needs. */
  | { kind: "ReferencePriceMissing"; productId: string }
  /** A Product Change replaces a line with a different product. */
  | { kind: "SameProduct" }
  /** A Layaway converted into a Sale changes no more. */
  | { kind: "LayawayCompleted" }
  /** A cancelled Layaway changes no more. */
  | { kind: "LayawayCancelled" };

export type CancelLayawayError =
  /** Only the Administrator cancels a Layaway: its money leaves the Register. */
  | { kind: "AdministratorOnly" }
  | { kind: "LayawayNotFound" }
  | { kind: "ReasonMissing" }
  /** A Layaway converted into a Sale is reversed through its Sale first. */
  | { kind: "LayawayCompleted" }
  | { kind: "LayawayCancelled" };

export type ConvertLayawayError =
  | { kind: "LayawayNotFound" }
  | { kind: "LayawayCancelled" }
  /** Only a Layaway paid in full converts: no new money enters. */
  | { kind: "LayawayNotPaidInFull" }
  /** It converts once. */
  | { kind: "LayawayCompleted" }
  /** One entry for each of the Layaway's lines, in order. */
  | { kind: "LinesDoNotMatch" }
  | RecordLayawaySaleError;

/** How one Layaway Line is handed over when the Layaway converts. */
export type ConversionLineInput = {
  /** A Serialized Product's serial for each unit; none for any other. */
  serials?: readonly string[];
  /** Paid already, handed over later; otherwise picked up now. */
  pendingDelivery?: boolean;
};

export type PayLayawayRefundError =
  /** Only the Administrator hands money back. */
  | { kind: "AdministratorOnly" }
  | { kind: "LayawayNotFound" }
  /** Nothing was paid beyond its total. */
  | { kind: "NoRefundPending" }
  | { kind: "TransferAccountUnavailable" };

export type RecordInstallmentError =
  | { kind: "LayawayNotFound" }
  /** A cancelled Layaway takes no more money. */
  | { kind: "LayawayCancelled" }
  /** Nothing remains to pay. */
  | { kind: "LayawayPaidInFull" }
  /** An Installment pays at most what remains. */
  | { kind: "InstallmentExceedsBalance"; balance: Pesos }
  | PaymentError;

type LayawayOpened = {
  customerId: string;
  lines: LayawayLine[];
  holdUntil: string;
};

/**
 * A Layaway active when the Store started, as the Opening State records it:
 * its hold date as agreed then, and what was paid on it before.
 */
export type OpeningLayawayRecorded = LayawayOpened & { paid: Pesos };
type LayawayRenewed = {
  layawayId: string;
  lines: LayawayLine[];
  holdUntil: string;
};
type LayawayProductChanged = {
  layawayId: string;
  lineIndex: number;
  line: LayawayLine;
};
type LayawayCancelled = { layawayId: string; reason: string };
type InstallmentRecorded = {
  layawayId: string;
  payments: StoredPayment[];
  receiptSeq: number;
};

const bogotaDate = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "America/Bogota",
});

/** A time's date in America/Bogota, as `2026-12-15`. */
function dateOf(time: Date) {
  return bogotaDate.format(time);
}

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * The last day a Layaway opened at `openedAt` holds its prices: the same
 * Bogota date five months later, or that month's last day when it is shorter.
 */
export function holdUntilDate(openedAt: Date) {
  const [year, month, day] = dateOf(openedAt).split("-").map(Number);
  const months = (month ?? 1) - 1 + HOLD_MONTHS;
  const heldYear = (year ?? 0) + Math.floor(months / 12);
  const heldMonth = months % 12;
  const lastDay = new Date(Date.UTC(heldYear, heldMonth + 1, 0)).getUTCDate();
  return `${heldYear}-${pad(heldMonth + 1)}-${pad(Math.min(day ?? 1, lastDay))}`;
}

/** Whether a hold until `holdUntil` has lapsed at `now`, by Bogota date. */
export function holdLapsed(holdUntil: string, now: Date) {
  return dateOf(now) > holdUntil;
}

/**
 * Where the Layaway stands at `now`: its conversion outranks being paid in
 * full, which outranks its hold.
 */
export function layawayState(layaway: Layaway, now: Date): LayawayState {
  if (layaway.saleId !== null) return "completed";
  if (layaway.cancelled) return "cancelled";
  if (layaway.balance <= 0) return "paidInFull";
  return holdLapsed(layaway.holdUntil, now) ? "expired" : "active";
}

/** What the lines add up to at their held prices. */
export function layawayTotal(
  lines: readonly { quantity: number; heldPrice: number }[],
) {
  return lines.reduce((sum, line) => sum + line.quantity * line.heldPrice, 0);
}

/** A sum of pesos, which stays whole pesos. */
function pesos(amount: number): Pesos {
  if (!isPesos(amount)) throw new Error(`${amount} is not whole pesos.`);
  return amount;
}

/**
 * Opens a Layaway for a Customer with an identity document, holding each
 * line's price for five months, or rejects it without recording anything.
 * It takes no money and reserves no Stock: Installments pay it.
 */
export async function openLayaway(
  ports: Ports,
  actor: Actor,
  input: OpenLayawayInput,
): Promise<
  { ok: true; layaway: Layaway } | { ok: false; error: OpenLayawayError }
> {
  const { lines } = input;
  if (lines.length === 0) return { ok: false, error: { kind: "NoLines" } };
  if (
    lines.some(
      ({ quantity }) => !Number.isSafeInteger(quantity) || quantity < 1,
    )
  )
    return { ok: false, error: { kind: "QuantityNotWholeNumber" } };
  const products = new Map(
    (await listProducts(ports)).map((product) => [product.id, product]),
  );
  const held: LayawayLine[] = [];
  for (const { productId, quantity, heldPrice } of lines) {
    if (!isPesos(heldPrice) || heldPrice <= 0)
      return { ok: false, error: { kind: "PriceNotPositivePesos" } };
    const product = products.get(productId);
    if (!product) return { ok: false, error: { kind: "ProductNotFound" } };
    const { referencePrice } = product;
    if (referencePrice === null)
      return { ok: false, error: { kind: "ReferencePriceMissing", productId } };
    held.push({ productId, quantity, referencePrice, heldPrice });
  }

  const customerId = input.customerId.trim();
  if (!customerId) return { ok: false, error: { kind: "CustomerRequired" } };
  const customer = (await listCustomers(ports)).find(
    ({ id }) => id === customerId,
  );
  if (!customer) return { ok: false, error: { kind: "CustomerNotFound" } };
  if (customer.anonymized)
    return { ok: false, error: { kind: "CustomerAnonymized" } };
  if (!customer.details?.identityDocument)
    return { ok: false, error: { kind: "IdentityDocumentMissing" } };

  const approved = await discountAuthorization(ports, actor, unitPrices(held));
  if (!approved.ok) return approved;

  const deviceTime = ports.clock.now();
  const payload: LayawayOpened = {
    customerId,
    lines: held,
    holdUntil: holdUntilDate(deviceTime),
  };
  const event = await ports.events.append({
    id: ports.ids.next(),
    type: LAYAWAY_OPENED,
    domain: "layaways",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime,
    authorization: approved.authorization,
  });
  return { ok: true, layaway: newLayaway(event) };
}

/**
 * Records an Installment of any amount up to the balance, paid in cash and
 * any Transfer Accounts, with its numbered Installment Receipt. An Expired
 * Layaway still takes it; its hold date stays as it was.
 */
export async function recordInstallment(
  ports: Ports,
  actor: Actor,
  input: { layawayId: string; payments: SalePaymentInput[] },
): Promise<
  | { ok: true; layaway: Layaway; installment: Installment }
  | { ok: false; error: RecordInstallmentError }
> {
  const [layaways, accounts] = await Promise.all([
    listLayaways(ports),
    accountsById(ports),
  ]);
  const layaway = layaways.find(({ id }) => id === input.layawayId);
  if (!layaway) return { ok: false, error: { kind: "LayawayNotFound" } };
  if (layaway.cancelled)
    return { ok: false, error: { kind: "LayawayCancelled" } };
  if (layaway.balance <= 0)
    return { ok: false, error: { kind: "LayawayPaidInFull" } };
  const checked = checkPayments(input.payments, accounts);
  if (!checked.ok) return checked;
  if (checked.checked.paid > layaway.balance)
    return {
      ok: false,
      error: { kind: "InstallmentExceedsBalance", balance: layaway.balance },
    };

  const payload: InstallmentRecorded = {
    layawayId: layaway.id,
    payments: await storePayments(ports, actor, checked.checked),
    receiptSeq: await nextReceiptSeq(ports, actor.deviceId),
  };
  const event = await ports.events.append({
    id: ports.ids.next(),
    type: INSTALLMENT_RECORDED,
    domain: "layaways",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: ports.clock.now(),
    authorization: null,
  });
  const paid = (await listLayaways(ports)).find(({ id }) => id === layaway.id);
  const installment = paid?.installments.find(({ id }) => id === event.id);
  if (!paid || !installment) throw new Error("The Installment was not stored.");
  return { ok: true, layaway: paid, installment };
}

/**
 * Renews an Expired Layaway: the same Layaway, its Installments and history
 * kept, holds each line at a new price, beside the Product's Reference Price
 * now, for five months from today. A Seller's Discount beyond the Discount
 * Limit needs an Authorization, as when it opened.
 */
export async function renewLayaway(
  ports: Ports,
  actor: Actor,
  input: { layawayId: string; lines: { heldPrice: number }[] },
): Promise<
  { ok: true; layaway: Layaway } | { ok: false; error: RenewLayawayError }
> {
  const layaway = await findLayaway(ports, input.layawayId);
  if (!layaway) return { ok: false, error: { kind: "LayawayNotFound" } };
  const deviceTime = ports.clock.now();
  if (layawayState(layaway, deviceTime) !== "expired")
    return { ok: false, error: { kind: "LayawayNotExpired" } };
  if (input.lines.length !== layaway.lines.length)
    return { ok: false, error: { kind: "LinesDoNotMatch" } };
  const products = new Map(
    (await listProducts(ports)).map((product) => [product.id, product]),
  );
  const lines: LayawayLine[] = [];
  for (const [i, { productId, quantity }] of layaway.lines.entries()) {
    const heldPrice = input.lines[i]?.heldPrice ?? 0;
    if (!isPesos(heldPrice) || heldPrice <= 0)
      return { ok: false, error: { kind: "PriceNotPositivePesos" } };
    const product = products.get(productId);
    if (!product) return { ok: false, error: { kind: "ProductNotFound" } };
    const { referencePrice } = product;
    if (referencePrice === null)
      return { ok: false, error: { kind: "ReferencePriceMissing", productId } };
    lines.push({ productId, quantity, referencePrice, heldPrice });
  }
  const approved = await discountAuthorization(ports, actor, unitPrices(lines));
  if (!approved.ok) return approved;

  const payload: LayawayRenewed = {
    layawayId: layaway.id,
    lines,
    holdUntil: holdUntilDate(deviceTime),
  };
  await ports.events.append({
    id: ports.ids.next(),
    type: LAYAWAY_RENEWED,
    domain: "layaways",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime,
    authorization: approved.authorization,
  });
  return { ok: true, layaway: await stored(ports, layaway.id) };
}

/**
 * Replaces one of a Layaway's lines with a different product, held at its
 * Reference Price, so no Authorization is needed. Any User makes it, at any
 * time, and the hold date stays. The money paid stays on the Layaway; what
 * it exceeds the new total by becomes a pending Refund.
 */
export async function changeLayawayProduct(
  ports: Ports,
  actor: Actor,
  input: {
    layawayId: string;
    lineIndex: number;
    productId: string;
    /** Whole units of the new product, at least one. */
    quantity: number;
  },
): Promise<
  | { ok: true; layaway: Layaway }
  | { ok: false; error: ChangeLayawayProductError }
> {
  const layaway = await findLayaway(ports, input.layawayId);
  if (!layaway) return { ok: false, error: { kind: "LayawayNotFound" } };
  if (layaway.saleId !== null)
    return { ok: false, error: { kind: "LayawayCompleted" } };
  if (layaway.cancelled)
    return { ok: false, error: { kind: "LayawayCancelled" } };
  const { lineIndex, productId, quantity } = input;
  const from = layaway.lines[lineIndex];
  if (!from) return { ok: false, error: { kind: "LineNotFound" } };
  if (!Number.isSafeInteger(quantity) || quantity < 1)
    return { ok: false, error: { kind: "QuantityNotWholeNumber" } };
  const product = (await listProducts(ports)).find(
    ({ id }) => id === productId,
  );
  if (!product) return { ok: false, error: { kind: "ProductNotFound" } };
  const { referencePrice } = product;
  if (referencePrice === null)
    return { ok: false, error: { kind: "ReferencePriceMissing", productId } };
  if (productId === from.productId)
    return { ok: false, error: { kind: "SameProduct" } };

  const payload: LayawayProductChanged = {
    layawayId: layaway.id,
    lineIndex,
    line: { productId, quantity, referencePrice, heldPrice: referencePrice },
  };
  await ports.events.append({
    id: ports.ids.next(),
    type: LAYAWAY_PRODUCT_CHANGED,
    domain: "layaways",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: ports.clock.now(),
    authorization: null,
  });
  return { ok: true, layaway: await stored(ports, layaway.id) };
}

/**
 * Converts a Layaway paid in full into a Sale at its held prices, which its
 * Installments paid: no new money enters the Register. Each line is picked
 * up now or left as a Pending Delivery, and Stock never blocks it. The
 * Layaway is then Completed.
 */
export async function convertLayaway(
  ports: Ports,
  actor: Actor,
  input: { layawayId: string; lines: readonly ConversionLineInput[] },
): Promise<
  | { ok: true; layaway: Layaway; sale: Sale }
  | { ok: false; error: ConvertLayawayError }
> {
  const layaway = await findLayaway(ports, input.layawayId);
  if (!layaway) return { ok: false, error: { kind: "LayawayNotFound" } };
  if (layaway.saleId !== null)
    return { ok: false, error: { kind: "LayawayCompleted" } };
  if (layaway.cancelled)
    return { ok: false, error: { kind: "LayawayCancelled" } };
  if (layaway.balance > 0)
    return { ok: false, error: { kind: "LayawayNotPaidInFull" } };
  if (input.lines.length !== layaway.lines.length)
    return { ok: false, error: { kind: "LinesDoNotMatch" } };
  const recorded = await recordLayawaySale(ports, actor, {
    layawayId: layaway.id,
    customerId: layaway.customerId,
    lines: layaway.lines.map((line, i) => ({
      productId: line.productId,
      quantity: line.quantity,
      referencePrice: line.referencePrice,
      unitPrice: line.heldPrice,
      serials: input.lines[i]?.serials,
      pendingDelivery: input.lines[i]?.pendingDelivery,
    })),
  });
  if (!recorded.ok) return recorded;
  return {
    ok: true,
    layaway: await stored(ports, layaway.id),
    sale: recorded.sale,
  };
}

/**
 * The Administrator cancels a Layaway that has not converted into a Sale,
 * with a reason: everything paid on it, 100 %, is owed back to the Customer
 * as a pending Refund until she records it paid. It takes no more
 * Installments or changes.
 */
export async function cancelLayaway(
  ports: Ports,
  actor: Actor,
  input: { layawayId: string; reason: string },
): Promise<
  { ok: true; layaway: Layaway } | { ok: false; error: CancelLayawayError }
> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const layaway = await findLayaway(ports, input.layawayId);
  if (!layaway) return { ok: false, error: { kind: "LayawayNotFound" } };
  if (layaway.saleId !== null)
    return { ok: false, error: { kind: "LayawayCompleted" } };
  if (layaway.cancelled)
    return { ok: false, error: { kind: "LayawayCancelled" } };
  const reason = input.reason.trim();
  if (!reason) return { ok: false, error: { kind: "ReasonMissing" } };

  const payload: LayawayCancelled = { layawayId: layaway.id, reason };
  await ports.events.append({
    id: ports.ids.next(),
    type: LAYAWAY_CANCELLED,
    domain: "layaways",
    payload,
    corrects: layaway.id,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: ports.clock.now(),
    authorization: null,
  });
  return { ok: true, layaway: await stored(ports, layaway.id) };
}

/**
 * Hands the Customer back, all at once, what was paid on the Layaway beyond
 * its total, or all of it once cancelled, from cash or one active Transfer Account: only now does the
 * money leave the Register.
 */
export async function payLayawayRefund(
  ports: Ports,
  actor: Actor,
  input: { layawayId: string; method: PaymentMethod },
): Promise<
  | { ok: true; layaway: Layaway; refund: RefundPayment }
  | { ok: false; error: PayLayawayRefundError }
> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const layaway = await findLayaway(ports, input.layawayId);
  if (!layaway) return { ok: false, error: { kind: "LayawayNotFound" } };
  if (layaway.pendingRefund <= 0)
    return { ok: false, error: { kind: "NoRefundPending" } };
  const paid = await appendRefundPayment(ports, actor, {
    owedBy: layaway.id,
    amount: layaway.pendingRefund,
    method: input.method,
  });
  if (!paid.ok) return paid;
  return {
    ok: true,
    layaway: await stored(ports, layaway.id),
    refund: paid.refund,
  };
}

/** Lines as the Discount Limit reads them: each held price as a unit price. */
function unitPrices(lines: readonly LayawayLine[]) {
  return lines.map(({ productId, referencePrice, heldPrice }) => ({
    productId,
    referencePrice,
    unitPrice: heldPrice,
  }));
}

/** One Layaway by its id, if this Device knows it. */
async function findLayaway(ports: Pick<Ports, "events">, layawayId: string) {
  return (await listLayaways(ports)).find(({ id }) => id === layawayId);
}

/** A Layaway as just recorded. */
async function stored(ports: Pick<Ports, "events">, layawayId: string) {
  const layaway = await findLayaway(ports, layawayId);
  if (!layaway) throw new Error("The Layaway was not stored.");
  return layaway;
}

/**
 * Every Layaway, oldest first, with its Installments, Renewals, Product
 * Changes, and Refunds in Device time, what is paid, what remains, any
 * pending Refund, and the Sale that completed it, naming Transfer Accounts as
 * they are named now.
 */
export async function listLayaways(
  ports: Pick<Ports, "events">,
): Promise<Layaway[]> {
  const [
    opened,
    brought,
    recorded,
    renewed,
    changed,
    cancelled,
    sales,
    refunds,
    accounts,
  ] = await Promise.all([
    ports.events.ofType(LAYAWAY_OPENED),
    ports.events.ofType(OPENING_LAYAWAY_RECORDED),
    ports.events.ofType(INSTALLMENT_RECORDED),
    ports.events.ofType(LAYAWAY_RENEWED),
    ports.events.ofType(LAYAWAY_PRODUCT_CHANGED),
    ports.events.ofType(LAYAWAY_CANCELLED),
    listSales(ports),
    listRefundPayments(ports),
    accountsById(ports),
  ]);
  const layaways = new Map(
    [...opened, ...brought].map((event) => [event.id, newLayaway(event)]),
  );
  // Devices share no other clock; records made offline elsewhere fall into
  // place by when they were made.
  const inDeviceTime: (
    | { at: Date; id: string; event: BusinessEvent }
    | { at: Date; id: string; refund: RefundPayment }
  )[] = [
    ...[...recorded, ...renewed, ...changed, ...cancelled].map((event) => ({
      at: event.deviceTime,
      id: event.id,
      event,
    })),
    ...refunds.map((refund) => ({
      at: refund.recordedAt,
      id: refund.id,
      refund,
    })),
  ].toSorted(
    (a, b) => a.at.getTime() - b.at.getTime() || a.id.localeCompare(b.id),
  );
  for (const record of inDeviceTime) {
    if ("refund" in record) {
      const { refund } = record;
      const layaway = layaways.get(refund.owedBy);
      if (!layaway) continue;
      layaway.refunds.push(refund);
      layaway.paid = pesos(layaway.paid - refund.amount);
      settle(layaway);
      continue;
    }
    const { event } = record;
    if (event.type === LAYAWAY_RENEWED) {
      const renewal = layawayRenewed(event);
      const layaway = layaways.get(renewal.layawayId);
      if (!layaway) continue;
      // A Product Change another Device made before this Renewal, synced
      // since, keeps its line: the Renewal priced the line it knew.
      const lines = layaway.lines.map((current, i) => {
        const priced = renewal.lines[i];
        return priced &&
          priced.productId === current.productId &&
          priced.quantity === current.quantity
          ? priced
          : current;
      });
      const { holdUntil } = renewal;
      layaway.changes.push({
        kind: "renewal",
        id: event.id,
        recordedAt: event.deviceTime,
        recordedBy: event.userId,
        previousHoldUntil: layaway.holdUntil,
        holdUntil,
        previousLines: layaway.lines,
        lines,
        authorization: event.authorization,
      });
      layaway.lines = lines;
      layaway.holdUntil = holdUntil;
      settle(layaway);
      continue;
    }
    if (event.type === LAYAWAY_CANCELLED) {
      const { layawayId, reason } = layawayCancelled(event);
      const layaway = layaways.get(layawayId);
      // Two Devices offline may each cancel it: the first cancellation stands.
      if (!layaway || layaway.cancelled) continue;
      layaway.cancelled = {
        id: event.id,
        reason,
        at: event.deviceTime,
        by: event.userId,
      };
      layaway.changes.push({
        kind: "cancellation",
        id: event.id,
        recordedAt: event.deviceTime,
        recordedBy: event.userId,
        reason,
      });
      settle(layaway);
      continue;
    }
    if (event.type === LAYAWAY_PRODUCT_CHANGED) {
      const { layawayId, lineIndex, line } = layawayProductChanged(event);
      const layaway = layaways.get(layawayId);
      const from = layaway?.lines[lineIndex];
      if (!layaway || !from) continue;
      layaway.changes.push({
        kind: "productChange",
        id: event.id,
        recordedAt: event.deviceTime,
        recordedBy: event.userId,
        lineIndex,
        from,
        to: line,
      });
      layaway.lines = layaway.lines.map((current, i) =>
        i === lineIndex ? line : current,
      );
      settle(layaway);
      continue;
    }
    const { layawayId, payments, receiptSeq } = installmentRecorded(event);
    const layaway = layaways.get(layawayId);
    if (!layaway) continue;
    const amount = pesos(payments.reduce((sum, p) => sum + p.amount, 0));
    layaway.paid = pesos(layaway.paid + amount);
    settle(layaway);
    layaway.installments.push({
      id: event.id,
      layawayId,
      payments: payments.map((payment) =>
        namedPayment(payment, accounts, event.id),
      ),
      amount,
      totalPaid: layaway.paid,
      balance: layaway.balance,
      receiptSeq,
      recordedAt: event.deviceTime,
      recordedBy: event.userId,
      deviceId: event.deviceId,
    });
  }
  // Two Devices offline may each convert it: the first Sale completes it. A
  // Sale Reversal of that Sale returns it to Paid in full, to convert again.
  const conversions = sales
    .filter((sale) => sale.layawayId !== null)
    .toSorted(
      (a, b) =>
        a.recordedAt.getTime() - b.recordedAt.getTime() ||
        a.id.localeCompare(b.id),
    );
  for (const sale of conversions) {
    const layaway = layaways.get(sale.layawayId ?? "");
    if (!layaway) continue;
    for (const reversal of sale.reversals)
      layaway.changes.push({
        kind: "saleReversed",
        id: reversal.id,
        recordedAt: reversal.recordedAt,
        recordedBy: reversal.recordedBy,
        saleId: sale.id,
        reason: reversal.reason,
      });
    if (layaway.saleId === null && !wholeSaleReversed(sale))
      layaway.saleId = sale.id;
  }
  for (const layaway of layaways.values()) {
    settle(layaway);
    layaway.changes.sort(
      (a, b) =>
        a.recordedAt.getTime() - b.recordedAt.getTime() ||
        a.id.localeCompare(b.id),
    );
  }
  return [...layaways.values()];
}

/**
 * Recomputes what the Layaway's lines add up to, what remains to pay, and
 * what was paid beyond it, as a Product Change or two Devices each taking the
 * last Installment offline can leave. Once cancelled, nothing remains to pay
 * and everything paid is owed back, unless a conversion completed it.
 */
function settle(layaway: Layaway) {
  layaway.total = pesos(layawayTotal(layaway.lines));
  const owesAll = layaway.cancelled !== null && layaway.saleId === null;
  layaway.balance = owesAll
    ? pesos(0)
    : pesos(Math.max(0, layaway.total - layaway.paid));
  layaway.pendingRefund = owesAll
    ? pesos(Math.max(0, layaway.paid))
    : pesos(Math.max(0, layaway.paid - layaway.total));
}

function newLayaway(event: BusinessEvent): Layaway {
  const { customerId, lines, holdUntil } = layawayOpened(event);
  const openingPaid =
    event.type === OPENING_LAYAWAY_RECORDED ? openingPaidOf(event) : null;
  const layaway: Layaway = {
    id: event.id,
    customerId,
    lines,
    total: pesos(0),
    holdUntil,
    installments: [],
    changes: [],
    paid: openingPaid ?? pesos(0),
    balance: pesos(0),
    pendingRefund: pesos(0),
    refunds: [],
    saleId: null,
    cancelled: null,
    openingPaid,
    openedAt: event.deviceTime,
    openedBy: event.userId,
    deviceId: event.deviceId,
    authorization: event.authorization,
  };
  settle(layaway);
  return layaway;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Payloads arrive through sync from other Devices, so they are checked.
function isLine(value: unknown): value is LayawayLine {
  return (
    isRecord(value) &&
    typeof value.productId === "string" &&
    Number.isSafeInteger(value.quantity) &&
    isPesos(value.referencePrice) &&
    isPesos(value.heldPrice)
  );
}

/** A line as read, without anything else a payload might carry. */
function storedLine({
  productId,
  quantity,
  referencePrice,
  heldPrice,
}: LayawayLine): LayawayLine {
  return { productId, quantity, referencePrice, heldPrice };
}

function layawayOpened(event: BusinessEvent): LayawayOpened {
  const { payload } = event;
  if (
    isRecord(payload) &&
    typeof payload.customerId === "string" &&
    Array.isArray(payload.lines) &&
    payload.lines.every(isLine) &&
    typeof payload.holdUntil === "string" &&
    DATE.test(payload.holdUntil)
  )
    return {
      customerId: payload.customerId,
      lines: payload.lines.map(storedLine),
      holdUntil: payload.holdUntil,
    };
  throw new Error(`Business Event ${event.id} is not a valid Layaway.`);
}

function openingPaidOf(event: BusinessEvent): Pesos {
  const { payload } = event;
  if (isRecord(payload) && isPesos(payload.paid) && payload.paid >= 0)
    return payload.paid;
  throw new Error(
    `Business Event ${event.id} is not a valid Opening State Layaway.`,
  );
}

function layawayRenewed(event: BusinessEvent): LayawayRenewed {
  const { payload } = event;
  if (
    isRecord(payload) &&
    typeof payload.layawayId === "string" &&
    Array.isArray(payload.lines) &&
    payload.lines.every(isLine) &&
    typeof payload.holdUntil === "string" &&
    DATE.test(payload.holdUntil)
  )
    return {
      layawayId: payload.layawayId,
      lines: payload.lines.map(storedLine),
      holdUntil: payload.holdUntil,
    };
  throw new Error(`Business Event ${event.id} is not a valid Layaway Renewal.`);
}

function layawayProductChanged(event: BusinessEvent): LayawayProductChanged {
  const { payload } = event;
  if (
    isRecord(payload) &&
    typeof payload.layawayId === "string" &&
    Number.isSafeInteger(payload.lineIndex) &&
    isLine(payload.line)
  )
    return {
      layawayId: payload.layawayId,
      lineIndex: Number(payload.lineIndex),
      line: storedLine(payload.line),
    };
  throw new Error(
    `Business Event ${event.id} is not a valid Layaway Product Change.`,
  );
}

function layawayCancelled(event: BusinessEvent): LayawayCancelled {
  const { payload } = event;
  if (
    isRecord(payload) &&
    typeof payload.layawayId === "string" &&
    typeof payload.reason === "string"
  )
    return { layawayId: payload.layawayId, reason: payload.reason };
  throw new Error(
    `Business Event ${event.id} is not a valid Layaway cancellation.`,
  );
}

function installmentRecorded(event: BusinessEvent): InstallmentRecorded {
  const { payload } = event;
  if (
    isRecord(payload) &&
    typeof payload.layawayId === "string" &&
    Array.isArray(payload.payments) &&
    payload.payments.every(isStoredPayment) &&
    Number.isSafeInteger(payload.receiptSeq)
  )
    return {
      layawayId: payload.layawayId,
      payments: payload.payments.map(({ method, amount, evidencePhotoId }) => ({
        method,
        amount,
        evidencePhotoId,
      })),
      receiptSeq: Number(payload.receiptSeq),
    };
  throw new Error(`Business Event ${event.id} is not a valid Installment.`);
}
