/**
 * Stock: the quantity of each Product the Store has available to sell, known
 * or unknown. A Product is an Uncounted Product, its Stock unknown rather
 * than zero and still sellable, until its first confirmed Stock Count. Stock
 * changes through confirmed counts, reasoned Stock Adjustments, Sales, which
 * take known Stock down, below zero too, and never refuse a Sale, and
 * Purchases, which raise it; a Product first created in a Purchase starts
 * with the Stock received. A Sale Reversal returns units to Stock only when
 * they came back sellable.
 * A Serialized Product's units carry their serials, which may stay pending
 * until a unit is sold.
 */
import type { Ports } from "../events";
import type { Sale } from "../sales";
import { fold, readLedgerSource, type StockCount } from "./ledger";

export {
  adjustStock,
  type AdjustStockError,
  confirmStockCount,
  type ConfirmStockCountError,
  type CountLineInput,
  discardCountLine,
  type DiscardCountLineError,
  recordStockCount,
  type RecordStockCountError,
} from "./counts";
export {
  type CountLineStatus,
  proposedLines,
  type StockCount,
  type StockCountLine,
} from "./ledger";

export type ProductStock = {
  productId: string;
  /** Null while the Product is an Uncounted Product. */
  quantity: number | null;
  /** While Stock is negative, the record that took it below zero. */
  negativeSince: string | null;
  /** The known serials of its units in Stock, sorted. */
  serials: string[];
  /** A Serialized Product's units in Stock whose serial is still pending. */
  pendingSerials: number;
};

/** The Stock of every Product, in the catalog's order. */
export async function listStock({
  events,
}: Pick<Ports, "events">): Promise<ProductStock[]> {
  const source = await readLedgerSource({ events });
  return [...fold(source).stock].map(
    ([productId, { quantity, negativeSince, serials }]) => ({
      productId,
      quantity,
      negativeSince,
      serials: [...serials].toSorted(),
      pendingSerials:
        source.serializedIds.has(productId) && quantity !== null
          ? Math.max(0, quantity - serials.size)
          : 0,
    }),
  );
}

/**
 * Each Product's unit serials, in Stock or sold, by its id: what the catalog's
 * search finds a Product by, on the phone and for agents alike.
 */
export function serialsByProduct(
  stock: readonly Pick<ProductStock, "productId" | "serials">[],
  sales: readonly Pick<Sale, "lines">[],
): Map<string, string[]> {
  const byProduct = new Map(
    stock.map(({ productId, serials }) => [productId, [...serials]]),
  );
  for (const sale of sales)
    for (const line of sale.lines)
      byProduct.get(line.productId)?.push(...line.serials);
  return byProduct;
}

/** Every Stock Count, oldest first in Device time. */
export async function listStockCounts({
  events,
}: Pick<Ports, "events">): Promise<StockCount[]> {
  const { counts } = fold(await readLedgerSource({ events }));
  return [...counts.values()].toSorted(
    (a, b) =>
      a.recordedAt.getTime() - b.recordedAt.getTime() ||
      a.id.localeCompare(b.id),
  );
}

export type CountingProgress = {
  /** Products with a known Stock. */
  counted: number;
  total: number;
  /**
   * Uncounted Products that were sold or received, most units first: counting
   * them matters most.
   */
  suggested: { productId: string; moved: number }[];
};

/** How much of the catalog is counted, and what to count next. */
export async function countingProgress({
  events,
}: Pick<Ports, "events">): Promise<CountingProgress> {
  const products = [...fold(await readLedgerSource({ events })).stock];
  return {
    counted: products.filter(([, product]) => product.quantity !== null).length,
    total: products.length,
    suggested: products
      .filter(
        ([, product]) =>
          product.quantity === null && product.movedWhileUncounted > 0,
      )
      .map(([productId, product]) => ({
        productId,
        moved: product.movedWhileUncounted,
      }))
      .toSorted((a, b) => b.moved - a.moved),
  };
}
