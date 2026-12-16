/**
 * The Stock ledger: every Stock Count and Stock Adjustment, read from the
 * Business Events and folded in Device time into each Product's Stock.
 * Sales, Purchases, Supplier Returns, and Purchase voids join the fold as
 * movements: a count applied after them still adds what they moved since it
 * was noted. A Sale takes known Stock down, below zero too, a Purchase raises
 * it, and a Supplier Return or a void takes its units back out; all leave an Uncounted
 * Product unknown, but a Product first created in a Purchase starts with the
 * Stock received. A Sale Reversal returns a line's units to Stock, as a
 * movement, only when they came back sellable, as does the line a Product
 * Change replaces, whose new product is a Sale. A Serialized Product's units
 * in Stock keep their serials, as the count that set its Stock recorded them,
 * plus the serials received or returned and less the serials sold since.
 */
import { isStoredSerials, listProducts } from "../catalog";
import type { BusinessEvent, Ports } from "../events";
import {
  listPurchases,
  PURCHASE_RECORDED,
  PURCHASE_VOIDED,
  receivedUnits,
  removedUnits,
  SUPPLIER_RETURN_RECORDED,
  type UnitsOut,
} from "../purchasing";
import {
  replacedUnits,
  reversedUnits,
  SALE_RECORDED,
  SALE_REVERSED,
  soldUnits,
} from "../sales";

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
   * Stock to the count plus what Sales and Purchases moved since the line was
   * noted.
   */
  | { state: "proposed"; movedSinceNoted: number }
  /** Confirmed: the Stock it set. */
  | { state: "applied"; stock: number }
  /** Confirmed after a count noted later had set Stock, so it changed nothing. */
  | { state: "superseded" }
  /** The Administrator discarded it, and why; Stock did not change. */
  | { state: "discarded"; reason: string; by: string; at: Date };

export type StockCountLine = {
  productId: string;
  counted: number;
  /** The serials of the units counted; the rest are pending. */
  serials: string[];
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
  /** When the count that set its Stock was noted; null until one did. */
  countedAt: Date | null;
  /** What Sales and Purchases moved, and when, once they are recorded, with the serials they moved. */
  movements: { at: Date; delta: number; serials: string[] }[];
  /** Units Sales and Purchases moved while it was an Uncounted Product. */
  movedWhileUncounted: number;
  /** The known serials of its units in Stock. */
  serials: Set<string>;
};

export type CountLinePayload = {
  productId: string;
  counted: number;
  /** A Serialized Product's known serials, at most one per unit counted. */
  serials: string[];
  recorded: number | null;
  /** The known serials of its units in Stock when the line was noted. */
  recordedSerials: string[];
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
  units: number;
  reason: string;
};

/** What the ledger is folded from, read once. */
export type LedgerSource = {
  productIds: string[];
  /** The Products whose units are identified by their serials. */
  serializedIds: Set<string>;
  counts: BusinessEvent[];
  /** Confirmations, discards, adjustments, Sales, Sale Reversals, Purchases, Supplier Returns, and voids, oldest first in Device time. */
  timeline: BusinessEvent[];
  /** What each Supplier Return and standing void took out, by its event's id. */
  removed: ReadonlyMap<string, UnitsOut[]>;
};

export async function readLedgerSource({
  events,
}: Pick<Ports, "events">): Promise<LedgerSource> {
  const [
    products,
    counts,
    confirmed,
    discarded,
    adjusted,
    sold,
    reversed,
    received,
    returned,
    voided,
    purchases,
  ] = await Promise.all([
    listProducts({ events }),
    events.ofType(STOCK_COUNT_RECORDED),
    events.ofType(STOCK_COUNT_CONFIRMED),
    events.ofType(STOCK_COUNT_LINE_DISCARDED),
    events.ofType(STOCK_ADJUSTED),
    events.ofType(SALE_RECORDED),
    events.ofType(SALE_REVERSED),
    events.ofType(PURCHASE_RECORDED),
    events.ofType(SUPPLIER_RETURN_RECORDED),
    events.ofType(PURCHASE_VOIDED),
    listPurchases({ events }),
  ]);
  return {
    productIds: products.map((product) => product.id),
    serializedIds: new Set(
      products.filter((product) => product.serialized).map(({ id }) => id),
    ),
    counts,
    // Devices share no other clock. Counts are read first, so clock skew
    // cannot put a confirmation before the count it confirms.
    timeline: [
      ...confirmed,
      ...discarded,
      ...adjusted,
      ...sold,
      ...reversed,
      ...received,
      ...returned,
      ...voided,
    ].toSorted(inDeviceTime),
    removed: removedUnits(purchases),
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
        countedAt: null,
        movements: [],
        movedWhileUncounted: 0,
        serials: new Set(),
      },
    ]),
  );
  const counts = new Map<string, StockCount>();
  // Sale Lines already reversed: two Devices offline may reverse one twice.
  const reversedLines = new Set<string>();
  for (const event of source.counts)
    if (!until || event.deviceTime <= until)
      counts.set(event.id, newCount(event));

  // A movement out: known Stock goes down, never refusing the record, and an
  // Uncounted Product stays unknown until it is counted.
  const takeOut = (
    event: BusinessEvent,
    units: readonly {
      productId: string;
      quantity: number;
      serials: string[];
    }[],
  ) => {
    for (const { productId, quantity, serials } of units) {
      const product = stock.get(productId);
      if (!product) continue;
      product.movements.push({
        at: event.deviceTime,
        delta: -quantity,
        serials,
      });
      for (const serial of serials) product.serials.delete(serial);
      if (product.quantity === null) product.movedWhileUncounted += quantity;
      else setQuantity(product, product.quantity - quantity, event);
    }
  };

  // A movement back in, for the units of a line a Sale Reversal or a Product
  // Change undid that came back sellable.
  const bringBack = (
    event: BusinessEvent,
    units: ReturnType<typeof reversedUnits>,
  ) => {
    for (const unit of units) {
      const key = `${unit.saleId}:${unit.line}`;
      const product = stock.get(unit.productId);
      if (reversedLines.has(key) || !product) continue;
      reversedLines.add(key);
      if (!unit.restock) continue;
      product.movements.push({
        at: event.deviceTime,
        delta: unit.quantity,
        serials: unit.serials,
      });
      for (const serial of unit.serials) product.serials.add(serial);
      if (product.quantity === null)
        product.movedWhileUncounted += unit.quantity;
      else setQuantity(product, product.quantity + unit.quantity, event);
    }
  };

  for (const event of source.timeline) {
    if (until && event.deviceTime > until) break;
    if (event.type === SALE_RECORDED) {
      bringBack(event, replacedUnits(event));
      takeOut(event, soldUnits(event));
    } else if (event.type === SALE_REVERSED)
      bringBack(event, reversedUnits(event));
    else if (
      event.type === SUPPLIER_RETURN_RECORDED ||
      event.type === PURCHASE_VOIDED
    )
      // As its Purchase folds it: a void that does not stand takes nothing.
      takeOut(event, source.removed.get(event.id) ?? []);
    else if (event.type === PURCHASE_RECORDED) {
      // A movement: known Stock goes up. A Product first created in this
      // Purchase, with nothing moved before, starts with the Stock received;
      // any other Uncounted Product stays unknown until it is counted.
      for (const { productId, quantity, serials, newProduct } of receivedUnits(
        event,
      )) {
        const product = stock.get(productId);
        if (!product) continue;
        const bornHere =
          newProduct &&
          product.quantity === null &&
          product.movements.length === 0;
        product.movements.push({
          at: event.deviceTime,
          delta: quantity,
          serials,
        });
        for (const serial of serials) product.serials.add(serial);
        if (bornHere) setQuantity(product, quantity, event);
        else if (product.quantity === null)
          product.movedWhileUncounted += quantity;
        else setQuantity(product, product.quantity + quantity, event);
      }
    } else if (event.type === STOCK_ADJUSTED) {
      // A correction of recorded Stock, not a movement: a count noted before
      // it and applied after it replaces it.
      const { productId, units } = stockAdjusted(event);
      const product = stock.get(productId);
      if (product && product.quantity !== null)
        setQuantity(product, product.quantity + units, event);
    } else if (event.type === STOCK_COUNT_CONFIRMED) {
      const count = counts.get(stockCountConfirmed(event).countId);
      if (!count || count.confirmed) continue;
      for (const line of count.lines) {
        const product = stock.get(line.productId);
        if (line.status.state !== "proposed" || !product) continue;
        // The count noted last is the latest physical truth.
        if (product.countedAt && product.countedAt >= line.notedAt) {
          line.status = { state: "superseded" };
          continue;
        }
        const quantity = line.counted + movedSince(product, line.notedAt);
        setQuantity(product, quantity, event);
        product.countedAt = line.notedAt;
        // The units counted, then the serials received and sold since.
        product.serials = new Set(line.serials);
        for (const movement of product.movements)
          if (movement.at > line.notedAt)
            for (const serial of movement.serials)
              if (movement.delta > 0) product.serials.add(serial);
              else product.serials.delete(serial);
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

/** The count's lines still awaiting the Administrator's confirmation or discard. */
export function proposedLines(count: StockCount) {
  return count.lines.filter((line) => line.status.state === "proposed");
}

/**
 * Whether a line proposes a Stock Adjustment: it differs from recorded
 * Stock, or there was none, or it names a serial Stock did not know.
 */
export function proposesAdjustment(line: {
  counted: number;
  recorded: number | null;
  serials: string[];
  recordedSerials: string[];
}) {
  return (
    line.recorded === null ||
    line.counted !== line.recorded ||
    line.serials.some((serial) => !line.recordedSerials.includes(serial))
  );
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

/** What Sales, Purchases, and their returns and voids moved after `time`, among the records folded so far. */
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
      serials: line.serials,
      recorded: line.recorded,
      notedAt: new Date(line.notedAt),
      status: proposesAdjustment(line)
        ? { state: "proposed", movedSinceNoted: 0 }
        : { state: "matched" },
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

/** A line as stored: counts recorded before serials were kept have none. */
type StoredCountLine = Omit<CountLinePayload, "serials" | "recordedSerials"> & {
  serials?: string[];
  recordedSerials?: string[];
};

function isCountLine(value: unknown): value is StoredCountLine {
  return (
    isObject(value) &&
    typeof value.productId === "string" &&
    Number.isInteger(value.counted) &&
    isStoredSerials(value.serials) &&
    isStoredSerials(value.recordedSerials) &&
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
    return {
      lines: payload.lines.map(
        ({
          productId,
          counted,
          serials,
          recorded,
          recordedSerials,
          notedAt,
        }) => ({
          productId,
          counted,
          serials: serials ?? [],
          recorded,
          recordedSerials: recordedSerials ?? [],
          notedAt,
        }),
      ),
    };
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
    typeof payload.units === "number" &&
    Number.isInteger(payload.units) &&
    typeof payload.reason === "string"
  )
    return {
      productId: payload.productId,
      units: payload.units,
      reason: payload.reason,
    };
  return invalid(event);
}
