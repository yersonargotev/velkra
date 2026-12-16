/**
 * The Stock commands. Any User counts any subset of Products; a Seller's
 * count is blind and its differences await the Administrator, whose own
 * counts apply at once. She alone records a reasoned Stock Adjustment.
 */
import { serialOf } from "../catalog";
import type { Actor, Ports } from "../events";
import {
  type CountLinePayload,
  fold,
  proposedLines,
  proposesAdjustment,
  readLedgerSource,
  STOCK_ADJUSTED,
  STOCK_COUNT_CONFIRMED,
  STOCK_COUNT_LINE_DISCARDED,
  STOCK_COUNT_RECORDED,
  type StockAdjusted,
  type StockCountConfirmed,
  type StockCountLineDiscarded,
  type StockCountRecorded,
} from "./ledger";

type AdministratorOnly = { kind: "AdministratorOnly" };
type ProductNotFound = { kind: "ProductNotFound" };
type StockCountNotFound = { kind: "StockCountNotFound" };
type ReasonMissing = { kind: "ReasonMissing" };

export type RecordStockCountError =
  | { kind: "NothingCounted" }
  | { kind: "CountNotWholeNumber" }
  | { kind: "ProductCountedTwice" }
  | ProductNotFound
  /** A Product counted by quantity takes no serials. */
  | { kind: "ProductNotSerialized"; productId: string }
  | { kind: "MoreSerialsThanUnits"; productId: string }
  | { kind: "SerialRepeated"; serial: string };
export type ConfirmStockCountError =
  AdministratorOnly | StockCountNotFound | { kind: "NothingToConfirm" };
export type DiscardCountLineError =
  | AdministratorOnly
  | ReasonMissing
  | StockCountNotFound
  | { kind: "LineNotProposed" };
export type AdjustStockError =
  | AdministratorOnly
  | ReasonMissing
  | ProductNotFound
  /** Units must be a whole number other than zero. */
  | { kind: "UnitsNotWholeNumber" }
  /** An Uncounted Product has no Stock to adjust: count it instead. */
  | { kind: "ProductUncounted" };

/** One counted Product: how many there are, and when the User noted it. */
export type CountLineInput = {
  productId: string;
  counted: number;
  /**
   * A Serialized Product's serials, at most one per unit; a unit without
   * one, or with a blank one, stays pending until it is sold.
   */
  serials?: readonly string[];
  notedAt: Date;
};

/**
 * Any User records a count of any subset of Products. Each line keeps the
 * Stock recorded when it was noted, which a Seller never sees; each
 * difference is a proposed Stock Adjustment. The Administrator's own count
 * is confirmed as she records it, so its adjustments apply at once.
 * `adjustments` counts the lines that differ.
 */
export async function recordStockCount(
  ports: Ports,
  actor: Actor,
  input: { lines: CountLineInput[] },
): Promise<
  | { ok: true; countId: string; adjustments: number }
  | { ok: false; error: RecordStockCountError }
> {
  const { lines } = input;
  if (lines.length === 0)
    return { ok: false, error: { kind: "NothingCounted" } };
  if (
    lines.some(({ counted }) => !Number.isSafeInteger(counted) || counted < 0)
  )
    return { ok: false, error: { kind: "CountNotWholeNumber" } };
  if (new Set(lines.map(({ productId }) => productId)).size !== lines.length)
    return { ok: false, error: { kind: "ProductCountedTwice" } };
  const source = await readLedgerSource(ports);
  if (lines.some(({ productId }) => !source.productIds.includes(productId)))
    return { ok: false, error: { kind: "ProductNotFound" } };
  const serialsOf = new Map<string, string[]>();
  for (const { productId, counted, serials: typed = [] } of lines) {
    const serials = typed.map(serialOf).filter(Boolean);
    if (serials.length > 0 && !source.serializedIds.has(productId))
      return { ok: false, error: { kind: "ProductNotSerialized", productId } };
    if (serials.length > counted)
      return { ok: false, error: { kind: "MoreSerialsThanUnits", productId } };
    const repeated = serials.find((serial, i) => serials.indexOf(serial) < i);
    if (repeated !== undefined)
      return { ok: false, error: { kind: "SerialRepeated", serial: repeated } };
    serialsOf.set(productId, serials);
  }

  const now = ports.clock.now();
  const payload: StockCountRecorded = {
    lines: lines.map(({ productId, counted, notedAt }): CountLinePayload => {
      // A line is never noted after it is recorded.
      const noted = notedAt < now ? notedAt : now;
      return {
        productId,
        counted,
        serials: serialsOf.get(productId) ?? [],
        recorded: fold(source, noted).stock.get(productId)?.quantity ?? null,
        notedAt: noted.toISOString(),
      };
    }),
  };
  const countId = await append(ports, actor, STOCK_COUNT_RECORDED, payload);
  const adjustments = payload.lines.filter(proposesAdjustment).length;
  if (actor.role === "administrator" && adjustments > 0) {
    const confirmed: StockCountConfirmed = { countId };
    await append(ports, actor, STOCK_COUNT_CONFIRMED, confirmed);
  }
  return { ok: true, countId, adjustments };
}

/**
 * The Administrator confirms every adjustment a count still proposes. Each
 * sets Stock to the count plus what Sales and Purchases moved since the line
 * was noted; an Uncounted Product gets its first Stock. A line noted before
 * a count that already set the Product's Stock changes nothing.
 */
export async function confirmStockCount(
  ports: Ports,
  actor: Actor,
  input: { countId: string },
): Promise<
  { ok: true; applied: number } | { ok: false; error: ConfirmStockCountError }
> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const count = fold(await readLedgerSource(ports)).counts.get(input.countId);
  if (!count) return { ok: false, error: { kind: "StockCountNotFound" } };
  const applied = proposedLines(count).length;
  if (applied === 0) return { ok: false, error: { kind: "NothingToConfirm" } };

  const payload: StockCountConfirmed = { countId: count.id };
  await append(ports, actor, STOCK_COUNT_CONFIRMED, payload);
  return { ok: true, applied };
}

/** The Administrator discards one proposed adjustment, with a reason; Stock does not change. */
export async function discardCountLine(
  ports: Ports,
  actor: Actor,
  input: { countId: string; productId: string; reason: string },
): Promise<{ ok: true } | { ok: false; error: DiscardCountLineError }> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const reason = input.reason.trim();
  if (!reason) return { ok: false, error: { kind: "ReasonMissing" } };
  const count = fold(await readLedgerSource(ports)).counts.get(input.countId);
  if (!count) return { ok: false, error: { kind: "StockCountNotFound" } };
  if (!proposedLines(count).some((line) => line.productId === input.productId))
    return { ok: false, error: { kind: "LineNotProposed" } };

  const payload: StockCountLineDiscarded = {
    countId: count.id,
    productId: input.productId,
    reason,
  };
  await append(ports, actor, STOCK_COUNT_LINE_DISCARDED, payload, count.id);
  return { ok: true };
}

/**
 * The Administrator corrects a Product's recorded Stock by a number of units,
 * with a reason, as for a damaged or missing unit. `stock` is the result.
 */
export async function adjustStock(
  ports: Ports,
  actor: Actor,
  input: { productId: string; units: number; reason: string },
): Promise<
  { ok: true; stock: number } | { ok: false; error: AdjustStockError }
> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const { units } = input;
  if (!Number.isSafeInteger(units) || units === 0)
    return { ok: false, error: { kind: "UnitsNotWholeNumber" } };
  const reason = input.reason.trim();
  if (!reason) return { ok: false, error: { kind: "ReasonMissing" } };
  const product = fold(await readLedgerSource(ports)).stock.get(
    input.productId,
  );
  if (!product) return { ok: false, error: { kind: "ProductNotFound" } };
  if (product.quantity === null)
    return { ok: false, error: { kind: "ProductUncounted" } };

  const payload: StockAdjusted = {
    productId: input.productId,
    units,
    reason,
  };
  await append(ports, actor, STOCK_ADJUSTED, payload);
  return { ok: true, stock: product.quantity + units };
}

/** Records a Stock Business Event by `actor`, now, and returns its id. */
async function append(
  { events, clock, ids }: Ports,
  actor: Actor,
  type: string,
  payload: unknown,
  corrects: string | null = null,
) {
  const event = await events.append({
    id: ids.next(),
    type,
    domain: "stock",
    payload,
    corrects,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: clock.now(),
    authorization: null,
  });
  return event.id;
}
