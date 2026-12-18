import { z } from "zod";

import {
  listCategories,
  listProducts,
  productSearch,
} from "@velkra/core/catalog";
import { listSales } from "@velkra/core/sales";
import { listStock, serialsByProduct } from "@velkra/core/stock";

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
      const found = productSearch(
        products,
        serialsByProduct(stock, sales),
      )(query);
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
