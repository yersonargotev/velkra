import { z } from "zod";

import {
  listCategories,
  listProducts,
  productSearch,
} from "@velkra/core/catalog";
import { listSales } from "@velkra/core/sales";
import { listStock } from "@velkra/core/stock";

import { listed, noInput, read } from "./command";

export const CATALOG = [
  read({
    domain: "catalog",
    does: "list_products",
    title: "Products",
    description:
      "Searches the Products as the phone's search box does: every word of the query appears, whole or in part, in a Product's name, brand, reference, color, Category, or the serial of one of its units. A blank query lists them all, by name. Answers the first `limit` found and how many were found in all.",
    input: z.strictObject({
      query: z
        .string()
        .default("")
        .describe("The words to find; blank finds every Product."),
      limit: z
        .int()
        .min(1)
        .max(500)
        .default(50)
        .describe("The most Products to answer."),
    }),
    async run({ ports }, { query, limit }) {
      const [products, stock, sales] = await Promise.all([
        listProducts(ports),
        listStock(ports),
        listSales(ports),
      ]);
      // As the phone's catalog: each Product found by its units' serials, in
      // Stock or sold.
      const serialsById = new Map(
        stock.map(({ productId, serials }) => [productId, [...serials]]),
      );
      for (const sale of sales)
        for (const line of sale.lines)
          serialsById.get(line.productId)?.push(...line.serials);
      const found = productSearch(products, serialsById)(query);
      return {
        ok: true,
        value: { products: found.slice(0, limit), found: found.length },
      };
    },
  }),
  read({
    domain: "catalog",
    does: "list_categories",
    title: "Categories",
    description:
      "Every Category, active or not, with its attributes and whether its Products are Serialized by default.",
    input: noInput,
    run: async ({ ports }) => listed("categories", await listCategories(ports)),
  }),
];
