/**
 * The Stock ledger: every Stock Count and Stock Adjustment, read from the
 * Business Events and folded in Device time into each Product's Stock.
 * Sales and Purchases join the fold as movements once they are recorded.
 */
import { listProducts } from "../catalog";
import type { BusinessEvent, Ports } from "../events";

export const STOCK_COUNT_RECORDED = "StockCountRecorded";
export const STOCK_COUNT_CONFIRMED = "StockCountConfirmed";
export const STOCK_COUNT_LINE_DISCARDED = "StockCountLineDiscarded";
export const STOCK_ADJUSTED = "StockAdjusted";

/** Where a counted line stands. */
export type CountLineStatus =
  /** The count equals the Stock recorded when it was noted: nothing to adjust. */
  | { state: "matched" }
  /**
   * A proposed Stock Adjustment awaiting the Administrator. Confirming it sets
   * Stock to the count plus what moved since the line was noted.
   */
  | { state: "proposed"; movedSinceNoted: number }
  /** Confirmed: the Stock it set. */
  | { state: "applied"; stock: number }
  /** The Administrator discarded it, and why; Stock did not change. */
  | { state: "discarded"; reason: string; by: string; at: Date };

export type StockCountLine = {
  productId: string;
  counted: number;
  /** The Stock recorded when the line was noted; null for an Uncounted Product. */
  recorded: number | null;
  notedAt: Date;
  status: CountLineStatus;
};

/** A physical count of any subset of Products. */
export type StockCount = {
  /** The id of the event that recorded it. */
  id: string;
  recordedBy: string;
  recordedAt: Date;
  lines: StockCountLine[];
  /** Who confirmed its adjustments, and when; null until someone does. */
  confirmed: { by: string; at: Date } | null;
};

/** One Product's place in the ledger. */
export type ProductLedger = {
  /** Null while the Product is an Uncounted Product. */
  quantity: number | null;
  /** While Stock is negative, the record that took it below zero. */
  negativeSince: string | null;
  /** Units moved while it was an Uncounted Product, as Sales and Purchases move them. */
  movedWhileUncounted: number;
  movements: { at: Date; delta: number }[];
};

export type CountLinePayload = {
  productId: string;
  counted: number;
  recorded: number | null;
  /** ISO 8601. */
  notedAt: string;
};
export type StockCountRecorded = { lines: CountLinePayload[] };
export type StockCountConfirmed = { countId: string };
export type StockCountLineDiscarded = {
  countId: string;
  productId: string;
  reason: string;
};
export type StockAdjusted = {
  productId: string;
  /** Units added, or removed when negative. */
  quantity: number;
  reason: string;
};

/** What the ledger is folded from, read once. */
export type LedgerSource = {
  productIds: string[];
  counts: BusinessEvent[];
  /** Confirmations, discards, and adjustments, oldest first in Device time. */
  timeline: BusinessEvent[];
};

export async function readLedgerSource({
  events,
}: Pick<Ports, "events">): Promise<LedgerSource> {
  const [products, counts, confirmed, discarded, adjusted] = await Promise.all([
    listProducts({ events }),
    events.ofType(STOCK_COUNT_RECORDED),
    events.ofType(STOCK_COUNT_CONFIRMED),
    events.ofType(STOCK_COUNT_LINE_DISCARDED),
    events.ofType(STOCK_ADJUSTED),
  ]);
  return {
    productIds: products.map((product) => product.id),
    counts,
    // Devices share no other clock. Counts are read first, so clock skew
    // cannot put a confirmation before the count it confirms.
    timeline: [...confirmed, ...discarded, ...adjusted].toSorted(inDeviceTime),
  };
}

/**
 * Each Product's Stock and every Stock Count, as the records up to `until`
 * made them; all of them without `until`.
 */
export function fold(source: LedgerSource, until?: Date) {
  const stock = new Map<string, ProductLedger>(
    source.productIds.map((id) => [
      id,
      {
        quantity: null,
        negativeSince: null,
        movedWhileUncounted: 0,
        movements: [],
      },
    ]),
  );
  const counts = new Map<string, StockCount>();
  for (const event of source.counts)
    if (!until || event.deviceTime <= until)
      counts.set(event.id, newCount(event));

  for (const event of source.timeline) {
    if (until && event.deviceTime > until) break;
    if (event.type === STOCK_ADJUSTED) {
      const { productId, quantity } = stockAdjusted(event);
      const product = stock.get(productId);
      if (product) move(product, quantity, event);
    } else if (event.type === STOCK_COUNT_CONFIRMED) {
      const count = counts.get(stockCountConfirmed(event).countId);
      if (!count || count.confirmed) continue;
      for (const line of count.lines) {
        const product = stock.get(line.productId);
        if (line.status.state !== "proposed" || !product) continue;
        const quantity = line.counted + movedSince(product, line.notedAt);
        setQuantity(product, quantity, event);
        line.status = { state: "applied", stock: quantity };
      }
      count.confirmed = { by: event.userId, at: event.deviceTime };
    } else {
      const { countId, productId, reason } = stockCountLineDiscarded(event);
      const line = counts
        .get(countId)
        ?.lines.find(
          (candidate) =>
            candidate.productId === productId &&
            candidate.status.state === "proposed",
        );
      if (line)
        line.status = {
          state: "discarded",
          reason,
          by: event.userId,
          at: event.deviceTime,
        };
    }
  }

  for (const count of counts.values())
    for (const line of count.lines) {
      const product = stock.get(line.productId);
      if (line.status.state === "proposed" && product)
        line.status.movedSinceNoted = movedSince(product, line.notedAt);
    }
  return { stock, counts };
}

/** What a proposed line awaits: the lines still to confirm or discard. */
export function proposedLines(count: StockCount) {
  return count.lines.filter((line) => line.status.state === "proposed");
}

function move(product: ProductLedger, delta: number, event: BusinessEvent) {
  product.movements.push({ at: event.deviceTime, delta });
  if (product.quantity === null) product.movedWhileUncounted += Math.abs(delta);
  else setQuantity(product, product.quantity + delta, event);
}

function setQuantity(
  product: ProductLedger,
  quantity: number,
  event: BusinessEvent,
) {
  if (quantity >= 0) product.negativeSince = null;
  else if (product.quantity === null || product.quantity >= 0)
    product.negativeSince = event.id;
  product.quantity = quantity;
}

/** What moved the Product's Stock after `time`, among the records folded so far. */
function movedSince(product: ProductLedger, time: Date) {
  return product.movements
    .filter((movement) => movement.at > time)
    .reduce((sum, movement) => sum + movement.delta, 0);
}

function newCount(event: BusinessEvent): StockCount {
  return {
    id: event.id,
    recordedBy: event.userId,
    recordedAt: event.deviceTime,
    lines: stockCountRecorded(event).lines.map((line) => ({
      productId: line.productId,
      counted: line.counted,
      recorded: line.recorded,
      notedAt: new Date(line.notedAt),
      status:
        line.recorded !== null && line.counted === line.recorded
          ? { state: "matched" }
          : { state: "proposed", movedSinceNoted: 0 },
    })),
    confirmed: null,
  };
}

/** Oldest first in Device time. */
function inDeviceTime(a: BusinessEvent, b: BusinessEvent) {
  return (
    a.deviceTime.getTime() - b.deviceTime.getTime() || a.id.localeCompare(b.id)
  );
}

// Payloads arrive through sync from other Devices, so they are checked.
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function invalid(event: BusinessEvent): never {
  throw new Error(`Business Event ${event.id} is not a valid ${event.type}.`);
}

function isCountLine(value: unknown): value is CountLinePayload {
  return (
    isObject(value) &&
    typeof value.productId === "string" &&
    Number.isInteger(value.counted) &&
    (value.recorded === null || Number.isInteger(value.recorded)) &&
    typeof value.notedAt === "string"
  );
}

function stockCountRecorded(event: BusinessEvent): StockCountRecorded {
  const { payload } = event;
  if (
    isObject(payload) &&
    Array.isArray(payload.lines) &&
    payload.lines.every(isCountLine)
  )
    return { lines: payload.lines };
  return invalid(event);
}

function stockCountConfirmed(event: BusinessEvent): StockCountConfirmed {
  const { payload } = event;
  if (isObject(payload) && typeof payload.countId === "string")
    return { countId: payload.countId };
  return invalid(event);
}

function stockCountLineDiscarded(
  event: BusinessEvent,
): StockCountLineDiscarded {
  const { payload } = event;
  if (
    isObject(payload) &&
    typeof payload.countId === "string" &&
    typeof payload.productId === "string" &&
    typeof payload.reason === "string"
  )
    return {
      countId: payload.countId,
      productId: payload.productId,
      reason: payload.reason,
    };
  return invalid(event);
}

function stockAdjusted(event: BusinessEvent): StockAdjusted {
  const { payload } = event;
  if (
    isObject(payload) &&
    typeof payload.productId === "string" &&
    typeof payload.quantity === "number" &&
    Number.isInteger(payload.quantity) &&
    typeof payload.reason === "string"
  )
    return {
      productId: payload.productId,
      quantity: payload.quantity,
      reason: payload.reason,
    };
  return invalid(event);
}
