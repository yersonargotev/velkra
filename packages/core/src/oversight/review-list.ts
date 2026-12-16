/**
 * The Review List: the Administrator's single list of records flagged for her
 * attention, each of which she marks as reviewed without changing the record.
 */
import { listAllUsers, listRevokedDevices } from "../access";
import { type Expense, listExpenses, type Named } from "../cash";
import { listProducts, type Product } from "../catalog";
import { listDailyCloses } from "../daily-close";
import type { Actor, BusinessEvent, Ports } from "../events";
import { type Layaway, listLayaways } from "../layaways";
import { isPesos, type Pesos } from "../money";
import { listOpeningStates } from "../opening-state";
import { listPurchases, type Purchase } from "../purchasing";
import {
  listRefundPayments,
  listSales,
  refundPending,
  type Sale,
  serialsSoldTwice,
} from "../sales";
import {
  listStock,
  listStockCounts,
  proposedLines,
  type StockCount,
} from "../stock";

const EXPENSE_THRESHOLD_SET = "ExpenseThresholdSet";
const REVIEW_ITEM_REVIEWED = "ReviewItemReviewed";

/** Why a record is on the Review List. */
export type ReviewFlag =
  | { reason: "ExpenseAboveThreshold"; threshold: Pesos }
  | { reason: "ExpenseVoidedBySeller"; voidReason: string }
  | { reason: "ProductWithoutReferencePrice" }
  /** A Purchase a Seller received without costs, until the Administrator completes them. */
  | { reason: "PurchasePendingCosts" }
  /** A Seller's Stock Count with adjustments awaiting confirmation. */
  | { reason: "StockCountToConfirm"; adjustments: number }
  /** A Product whose Stock fell below zero, flagged on the record that took it there. */
  | { reason: "NegativeStock"; quantity: number }
  /**
   * A Sale of a unit whose serial an earlier Sale already sold, as two
   * Devices offline can.
   */
  | { reason: "SerialSoldTwice"; serial: string; earlierSaleId: string }
  /**
   * A Daily Close whose counted cash or a confirmed Transfer Account differs
   * from what was expected, with the closer's explanation.
   */
  | {
      reason: "CashDiscrepancy";
      discrepancies: { method: "cash" | Named; amount: number }[];
      explanation: string;
    }
  /**
   * Money owed back to a Customer, by a Sale Reversal or a Layaway paid
   * beyond its total, until the Administrator records the Refund paid.
   */
  | { reason: "RefundPending"; amount: Pesos }
  /**
   * A Sale Reversal's Refund paid again, as two Devices offline can: the
   * money left the Register twice.
   */
  | { reason: "RefundPaidTwice"; amount: Pesos }
  /**
   * A later confirmation of the Opening State, as two Devices offline can.
   * What each recorded stands; the first in Device time gives the cash.
   */
  | { reason: "OpeningStateConfirmedTwice"; firstId: string }
  | { reason: "RecordedAfterUserRemoved"; removedAt: Date }
  | {
      reason: "RecordedAfterDeviceRevoked";
      receiptPrefix: string;
      revokedAt: Date;
    };

/** The flagged record: one Business Event, with who recorded it, where, and when. */
export type FlaggedRecord = {
  eventId: string;
  type: string;
  recordedAt: Date;
  recordedBy: string;
  /** The User's name, removed Users included; null for a User this Device never received. */
  recordedByName: string | null;
  deviceId: string;
};

export type ReviewItem = {
  /** One per flag and record, so each flag is reviewed on its own. */
  id: string;
  flag: ReviewFlag;
  record: FlaggedRecord;
  /** The Expense the record is or voids; null for any other record. */
  expense: Expense | null;
  /** The Product the item concerns, or the record created; null for any other record. */
  product: Product | null;
  /** The Stock Count the record is; null for any other record. */
  stockCount: StockCount | null;
  /** The Sale the record is or reverses; null for any other record. */
  sale: Sale | null;
  /** The Layaway the record is; null for any other record. */
  layaway: Layaway | null;
  /** The Purchase the record is; null for any other record. */
  purchase: Purchase | null;
  /** Who marked the item reviewed, and when; null while it awaits her. */
  reviewed: { by: string; at: Date } | null;
};

/** Only an Administrator may run the command. */
type AdministratorOnly = { kind: "AdministratorOnly" };

export type SetExpenseThresholdError =
  AdministratorOnly | { kind: "AmountNotPositivePesos" };

export type MarkReviewedError =
  | AdministratorOnly
  | { kind: "ReviewItemNotFound" }
  | { kind: "AlreadyReviewed" }
  /** A Product without a Reference Price leaves the list once she sets one. */
  | { kind: "SetReferencePriceInstead" }
  /** A Stock Count leaves the list once its adjustments are confirmed or discarded. */
  | { kind: "ConfirmOrDiscardCountInstead" }
  /** Negative Stock leaves the list once a count or an adjustment raises it. */
  | { kind: "CountOrAdjustStockInstead" }
  /** A Purchase pending costs leaves the list once she completes its costs. */
  | { kind: "CompleteCostsInstead" }
  /** A pending Refund leaves the list once she records it paid. */
  | { kind: "PayRefundInstead" };

type ExpenseThresholdSet = { amount: Pesos };
type ReviewItemReviewed = { itemId: string };

/**
 * The Administrator sets the Expense threshold: Expenses recorded from then on
 * above it are flagged for her review, never refused.
 */
export async function setExpenseThreshold(
  { events, clock, ids }: Ports,
  actor: Actor,
  input: { amount: number },
): Promise<{ ok: true } | { ok: false; error: SetExpenseThresholdError }> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const { amount } = input;
  if (!isPesos(amount) || amount <= 0)
    return { ok: false, error: { kind: "AmountNotPositivePesos" } };

  const payload: ExpenseThresholdSet = { amount };
  await events.append({
    id: ids.next(),
    type: EXPENSE_THRESHOLD_SET,
    domain: "oversight",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: clock.now(),
    authorization: null,
  });
  return { ok: true };
}

/** The Expense threshold in effect now, or null until the Administrator sets one. */
export async function expenseThreshold({
  events,
}: Pick<Ports, "events">): Promise<Pesos | null> {
  return (await thresholds(events)).at(-1)?.amount ?? null;
}

/**
 * Every flagged record, oldest first, reviewed or not:
 * - an Expense above the threshold in effect when it was recorded;
 * - a Seller's void of an Expense;
 * - a Product without a Reference Price, until the Administrator sets one;
 * - a Purchase received without costs, until she completes them;
 * - a Stock Count with adjustments awaiting her, until she confirms or
 *   discards them;
 * - a Product with negative Stock, until a count or an adjustment raises it;
 * - a Sale of a serial an earlier Sale sold;
 * - a Refund a Sale Reversal or a Layaway owes, until it is paid, and a Sale
 *   Reversal's Refund paid twice;
 * - a Daily Close with any Cash Discrepancy;
 * - a later confirmation of the Opening State;
 * - anything a removed User recorded from their removal on, or a revoked
 *   Device from its revocation on, before learning of it at its next sync.
 */
export async function reviewList({
  events,
}: Pick<Ports, "events">): Promise<ReviewItem[]> {
  const [
    all,
    users,
    revokedDevices,
    expenses,
    products,
    stock,
    counts,
    sales,
    refunds,
    purchases,
    layaways,
    closes,
    openingStates,
    limits,
    reviews,
  ] = await Promise.all([
    events.all(),
    listAllUsers({ events }),
    listRevokedDevices({ events }),
    listExpenses({ events }),
    listProducts({ events }),
    listStock({ events }),
    listStockCounts({ events }),
    listSales({ events }),
    listRefundPayments({ events }),
    listPurchases({ events }),
    listLayaways({ events }),
    listDailyCloses({ events }),
    listOpeningStates({ events }),
    thresholds(events),
    events.ofType(REVIEW_ITEM_REVIEWED),
  ]);
  const usersById = new Map(users.map((user) => [user.id, user]));
  const revoked = new Map(revokedDevices.map((d) => [d.deviceId, d]));
  const eventsById = new Map(all.map((event) => [event.id, event]));
  // The Expense each record is or voids.
  const expenseOf = new Map<string, Expense>();
  for (const expense of expenses) {
    expenseOf.set(expense.id, expense);
    if (expense.voided) expenseOf.set(expense.voided.id, expense);
  }
  // A Product's id is the id of the event that created it.
  const productOf = new Map(products.map((product) => [product.id, product]));
  // The Sale each record is or reverses.
  const saleOf = new Map<string, Sale>();
  for (const sale of sales) {
    saleOf.set(sale.id, sale);
    for (const reversal of sale.reversals) saleOf.set(reversal.id, sale);
  }
  const layawayOf = new Map(layaways.map((layaway) => [layaway.id, layaway]));
  const purchaseOf = new Map(
    purchases.map((purchase) => [purchase.id, purchase]),
  );
  const reviewed = new Map<string, { by: string; at: Date }>();
  for (const event of reviews) {
    const { itemId } = reviewItemReviewed(event);
    if (!reviewed.has(itemId))
      reviewed.set(itemId, { by: event.userId, at: event.deviceTime });
  }

  const items: ReviewItem[] = [];
  const flag = (
    eventId: string,
    reviewFlag: ReviewFlag,
    about: { product?: Product; stockCount?: StockCount; sale?: Sale } = {},
  ) => {
    const event = eventsById.get(eventId);
    if (!event) return;
    // One record can take several Products' Stock below zero, and one Sale
    // can sell several serials sold before.
    const subject =
      reviewFlag.reason === "SerialSoldTwice" && about.product
        ? `:${about.product.id}:${reviewFlag.serial}`
        : reviewFlag.reason === "NegativeStock" && about.product
          ? `:${about.product.id}`
          : "";
    const id = `${reviewFlag.reason}:${eventId}${subject}`;
    items.push({
      id,
      flag: reviewFlag,
      record: {
        eventId,
        type: event.type,
        recordedAt: event.deviceTime,
        recordedBy: event.userId,
        recordedByName: usersById.get(event.userId)?.name ?? null,
        deviceId: event.deviceId,
      },
      expense: expenseOf.get(eventId) ?? null,
      product: about.product ?? productOf.get(eventId) ?? null,
      stockCount: about.stockCount ?? null,
      sale: about.sale ?? saleOf.get(eventId) ?? null,
      layaway: layawayOf.get(eventId) ?? null,
      purchase: purchaseOf.get(eventId) ?? null,
      reviewed: reviewed.get(id) ?? null,
    });
  };

  for (const expense of expenses) {
    const threshold = thresholdAt(limits, expense.recordedAt);
    if (threshold !== null && expense.amount > threshold)
      flag(expense.id, { reason: "ExpenseAboveThreshold", threshold });
    const { voided } = expense;
    if (voided && usersById.get(voided.voidedBy)?.role === "seller")
      flag(voided.id, {
        reason: "ExpenseVoidedBySeller",
        voidReason: voided.reason,
      });
  }
  for (const product of products)
    if (product.referencePrice === null)
      flag(product.id, { reason: "ProductWithoutReferencePrice" });
  for (const purchase of purchases)
    if (purchase.pendingCosts && !purchase.voided)
      flag(purchase.id, { reason: "PurchasePendingCosts" });
  for (const count of counts) {
    const adjustments = proposedLines(count).length;
    if (adjustments > 0)
      flag(
        count.id,
        { reason: "StockCountToConfirm", adjustments },
        { stockCount: count },
      );
  }
  for (const { productId, quantity, negativeSince } of stock) {
    const product = productOf.get(productId);
    if (negativeSince && quantity !== null && product)
      flag(negativeSince, { reason: "NegativeStock", quantity }, { product });
  }
  for (const { serial, productId, sale, earlier } of serialsSoldTwice(sales)) {
    const product = productOf.get(productId);
    if (product)
      flag(
        sale.id,
        { reason: "SerialSoldTwice", serial, earlierSaleId: earlier.id },
        { product },
      );
  }
  // A Product Change's pending Refund shares its new Sale's id, but the Sale
  // whose line it replaced owes it.
  for (const sale of sales)
    for (const reversal of sale.reversals)
      if (refundPending(reversal))
        flag(
          reversal.id,
          { reason: "RefundPending", amount: reversal.refund },
          { sale },
        );
  // The first payment of a Sale Reversal's Refund paid it; any other paid it again.
  const reversalOf = new Map(
    sales.flatMap((sale) =>
      sale.reversals.map(
        (reversal) => [reversal.id, { sale, reversal }] as const,
      ),
    ),
  );
  for (const refund of refunds) {
    const owed = reversalOf.get(refund.owedBy);
    if (!owed || owed.reversal.refundPaid?.id === refund.id) continue;
    saleOf.set(refund.id, owed.sale);
    flag(refund.id, { reason: "RefundPaidTwice", amount: refund.amount });
  }
  for (const layaway of layaways)
    if (layaway.pendingRefund > 0)
      flag(layaway.id, {
        reason: "RefundPending",
        amount: layaway.pendingRefund,
      });
  for (const close of closes) {
    const discrepancies = close.counts
      .filter(({ discrepancy }) => discrepancy !== 0)
      .map(({ method, discrepancy }) => ({ method, amount: discrepancy }));
    if (discrepancies.length > 0)
      flag(close.id, {
        reason: "CashDiscrepancy",
        discrepancies,
        explanation: close.explanation ?? "",
      });
  }
  const [firstOpening, ...laterOpenings] = openingStates;
  for (const later of laterOpenings)
    if (firstOpening)
      flag(later.id, {
        reason: "OpeningStateConfirmedTwice",
        firstId: firstOpening.id,
      });
  for (const event of all) {
    const removedAt = usersById.get(event.userId)?.removedAt;
    if (removedAt && event.deviceTime >= removedAt)
      flag(event.id, { reason: "RecordedAfterUserRemoved", removedAt });
    const device = revoked.get(event.deviceId);
    if (device && event.deviceTime >= device.revokedAt)
      flag(event.id, {
        reason: "RecordedAfterDeviceRevoked",
        receiptPrefix: device.receiptPrefix,
        revokedAt: device.revokedAt,
      });
  }
  return items.toSorted(
    (a, b) =>
      a.record.recordedAt.getTime() - b.record.recordedAt.getTime() ||
      a.id.localeCompare(b.id),
  );
}

/** The Administrator marks an item reviewed. The flagged record never changes. */
export async function markReviewed(
  ports: Ports,
  actor: Actor,
  input: { itemId: string },
): Promise<{ ok: true } | { ok: false; error: MarkReviewedError }> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const item = (await reviewList(ports)).find(
    (listed) => listed.id === input.itemId,
  );
  if (!item) return { ok: false, error: { kind: "ReviewItemNotFound" } };
  if (item.reviewed) return { ok: false, error: { kind: "AlreadyReviewed" } };
  if (item.flag.reason === "ProductWithoutReferencePrice")
    return { ok: false, error: { kind: "SetReferencePriceInstead" } };
  if (item.flag.reason === "StockCountToConfirm")
    return { ok: false, error: { kind: "ConfirmOrDiscardCountInstead" } };
  if (item.flag.reason === "NegativeStock")
    return { ok: false, error: { kind: "CountOrAdjustStockInstead" } };
  if (item.flag.reason === "PurchasePendingCosts")
    return { ok: false, error: { kind: "CompleteCostsInstead" } };
  if (item.flag.reason === "RefundPending")
    return { ok: false, error: { kind: "PayRefundInstead" } };

  const payload: ReviewItemReviewed = { itemId: item.id };
  await ports.events.append({
    id: ports.ids.next(),
    type: REVIEW_ITEM_REVIEWED,
    domain: "oversight",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: ports.clock.now(),
    authorization: null,
  });
  return { ok: true };
}

/** Every threshold the Administrator set, oldest first. */
async function thresholds(events: Ports["events"]) {
  return (await events.ofType(EXPENSE_THRESHOLD_SET)).map((event) => ({
    amount: expenseThresholdSet(event).amount,
    setAt: event.deviceTime,
  }));
}

/** The threshold in effect at `time`: the last one set by then. */
function thresholdAt(limits: { amount: Pesos; setAt: Date }[], time: Date) {
  return limits.findLast((limit) => limit.setAt <= time)?.amount ?? null;
}

function expenseThresholdSet(event: BusinessEvent): ExpenseThresholdSet {
  const { payload } = event;
  // Payloads arrive through sync from other Devices, so they are checked.
  if (
    typeof payload === "object" &&
    payload !== null &&
    "amount" in payload &&
    isPesos(payload.amount)
  )
    return { amount: payload.amount };
  throw new Error(
    `Business Event ${event.id} is not a valid Expense threshold.`,
  );
}

function reviewItemReviewed(event: BusinessEvent): ReviewItemReviewed {
  const { payload } = event;
  if (
    typeof payload === "object" &&
    payload !== null &&
    "itemId" in payload &&
    typeof payload.itemId === "string"
  )
    return { itemId: payload.itemId };
  throw new Error(`Business Event ${event.id} is not a valid review mark.`);
}
