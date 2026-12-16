/**
 * The one search box over the catalog: it finds Products on the Device, with
 * no connection, by name, brand, reference, color, Category, or the serial of
 * one of their units. Each Product is indexed once, so every keystroke only
 * scans prepared text.
 */
import type { Product } from "./products";

/** The Products a query finds, in the order they were given. */
export type ProductSearch = (query: string) => Product[];

/** Lower case, without accents, so "Sofa" finds "Sofá" and "NEVECÓN" finds "Nevecón". */
function folded(text: string) {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/**
 * Indexes `products` for search. A query finds the Products where every word
 * typed appears, whole or in part, in any of their fields; a blank query
 * finds them all. `serials` holds each Product's unit serials, by its id.
 */
export function productSearch(
  products: readonly Product[],
  serials: ReadonlyMap<string, readonly string[]> = new Map(),
): ProductSearch {
  const index = products.map((product) => {
    const { name, brand, reference, color } = product.details;
    const fields = [
      name,
      brand,
      reference,
      color,
      product.category?.name,
      ...(serials.get(product.id) ?? []),
    ];
    return { product, text: folded(fields.filter(Boolean).join("\n")) };
  });
  return (query) => {
    const words = folded(query).split(/\s+/).filter(Boolean);
    return index
      .filter(({ text }) => words.every((word) => text.includes(word)))
      .map(({ product }) => product);
  };
}
