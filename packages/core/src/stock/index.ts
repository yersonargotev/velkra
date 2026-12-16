/**
 * Stock: the quantity of each Product the Store has available to sell, known
 * or unknown. So far nothing counts or receives Products, so every Product is
 * an Uncounted Product: its Stock is unknown, never zero, and it stays sellable.
 */
import { listProducts } from "../catalog";
import type { Ports } from "../events";

export type ProductStock = {
  productId: string;
  /** Null while the Product is an Uncounted Product. */
  quantity: number | null;
};

/** The Stock of every Product, in the catalog's order. */
export async function listStock({
  events,
}: Pick<Ports, "events">): Promise<ProductStock[]> {
  return (await listProducts({ events })).map((product) => ({
    productId: product.id,
    quantity: null,
  }));
}
