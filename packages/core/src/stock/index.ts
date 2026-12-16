/**
 * Stock: the quantity of each Product the Store has available to sell, known
 * or unknown, and the serials of its units. So far nothing counts or receives
 * Products, so every Product is an Uncounted Product: its Stock is unknown,
 * never zero, it stays sellable, and none of its units has a known serial.
 */
import { listProducts } from "../catalog";
import type { Ports } from "../events";

export type ProductStock = {
  productId: string;
  /** Null while the Product is an Uncounted Product. */
  quantity: number | null;
  /** The serials of its units in Stock, as far as they are known. */
  serials: string[];
};

/** The Stock of every Product, in the catalog's order. */
export async function listStock({
  events,
}: Pick<Ports, "events">): Promise<ProductStock[]> {
  return (await listProducts({ events })).map((product) => ({
    productId: product.id,
    quantity: null,
    serials: [],
  }));
}
