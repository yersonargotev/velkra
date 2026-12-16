/**
 * Layaways: a Customer with an identity document agrees prices for one or
 * more products, held for five months, and pays Installments of any amount
 * until the Layaway is paid in full. A Layaway reserves no Stock. Its state
 * is derived from its Installments and its hold date, never stored.
 */
import { accountsById, isRecord } from "../cash";
import { listProducts } from "../catalog";
import { listCustomers } from "../customers";
import type { Actor, Authorization, BusinessEvent, Ports } from "../events";
import { isPesos, type Pesos } from "../money";
import { INSTALLMENT_RECORDED, nextReceiptSeq } from "../receipts";
import {
  checkPayments,
  discountAuthorization,
  type DiscountBeyondLimit,
  isStoredPayment,
  namedPayment,
  type PaymentError,
  type SalePayment,
  type SalePaymentInput,
  type StoredPayment,
  storePayments,
} from "../sales";

export const LAYAWAY_OPENED = "LayawayOpened";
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

export type Layaway = {
  id: string;
  customerId: string;
  lines: LayawayLine[];
  /** What the lines add up to at their held prices. */
  total: Pesos;
  /** The last date its prices are held, in America/Bogota, as `2027-05-16`. */
  holdUntil: string;
  /** Oldest first, in Device time. */
  installments: Installment[];
  paid: Pesos;
  /** What remains to pay: zero once paid in full. */
  balance: Pesos;
  openedAt: Date;
  openedBy: string;
  deviceId: string;
  /** An Administrator's Authorization of a Discount beyond the Discount Limit, if one was needed. */
  authorization: Authorization | null;
};

/**
 * Where a Layaway stands: within its hold, past it, or paid in full. An
 * Expired Layaway still takes Installments, which do not restart its hold.
 */
export type LayawayState = "active" | "expired" | "paidInFull";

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

export type RecordInstallmentError =
  | { kind: "LayawayNotFound" }
  /** Nothing remains to pay. */
  | { kind: "LayawayPaidInFull" }
  /** An Installment pays at most what remains. */
  | { kind: "InstallmentExceedsBalance"; balance: Pesos }
  | PaymentError;

type LayawayLinePayload = LayawayLine;
type LayawayOpened = {
  customerId: string;
  lines: LayawayLinePayload[];
  holdUntil: string;
};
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

/** Where the Layaway stands at `now`: paid in full outranks its hold. */
export function layawayState(layaway: Layaway, now: Date): LayawayState {
  if (layaway.balance <= 0) return "paidInFull";
  return dateOf(now) > layaway.holdUntil ? "expired" : "active";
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
  const held: LayawayLinePayload[] = [];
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

  const approved = await discountAuthorization(
    ports,
    actor,
    held.map(({ productId, referencePrice, heldPrice }) => ({
      productId,
      referencePrice,
      unitPrice: heldPrice,
    })),
  );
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
 * Every Layaway, oldest first, with its Installments in Device time, what is
 * paid, and what remains, naming Transfer Accounts as they are named now.
 */
export async function listLayaways(
  ports: Pick<Ports, "events">,
): Promise<Layaway[]> {
  const [opened, recorded, accounts] = await Promise.all([
    ports.events.ofType(LAYAWAY_OPENED),
    ports.events.ofType(INSTALLMENT_RECORDED),
    accountsById(ports),
  ]);
  const layaways = new Map(
    opened.map((event) => [event.id, newLayaway(event)]),
  );
  // Devices share no other clock; Installments made offline elsewhere fall
  // into place by when they were made.
  const inDeviceTime = recorded.toSorted(
    (a, b) =>
      a.deviceTime.getTime() - b.deviceTime.getTime() ||
      a.id.localeCompare(b.id),
  );
  for (const event of inDeviceTime) {
    const { layawayId, payments, receiptSeq } = installmentRecorded(event);
    const layaway = layaways.get(layawayId);
    if (!layaway) continue;
    const amount = pesos(payments.reduce((sum, p) => sum + p.amount, 0));
    layaway.paid = pesos(layaway.paid + amount);
    layaway.balance = pesos(layaway.total - layaway.paid);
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
  return [...layaways.values()];
}

function newLayaway(event: BusinessEvent): Layaway {
  const { customerId, lines, holdUntil } = layawayOpened(event);
  const total = pesos(layawayTotal(lines));
  return {
    id: event.id,
    customerId,
    lines,
    total,
    holdUntil,
    installments: [],
    paid: pesos(0),
    balance: total,
    openedAt: event.deviceTime,
    openedBy: event.userId,
    deviceId: event.deviceId,
    authorization: event.authorization,
  };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Payloads arrive through sync from other Devices, so they are checked.
function isLine(value: unknown): value is LayawayLinePayload {
  return (
    isRecord(value) &&
    typeof value.productId === "string" &&
    Number.isSafeInteger(value.quantity) &&
    isPesos(value.referencePrice) &&
    isPesos(value.heldPrice)
  );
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
      lines: payload.lines.map(
        ({ productId, quantity, referencePrice, heldPrice }) => ({
          productId,
          quantity,
          referencePrice,
          heldPrice,
        }),
      ),
      holdUntil: payload.holdUntil,
    };
  throw new Error(`Business Event ${event.id} is not a valid Layaway.`);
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
