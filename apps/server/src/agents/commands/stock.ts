import {
  countingProgress,
  listStock,
  listStockCounts,
} from "@velkra/core/stock";

import { listed, noInput, read } from "./command";

export const STOCK = [
  read({
    domain: "stock",
    does: "list",
    title: "Stock",
    description:
      "Each Product's Stock: null for an Uncounted Product, the record that took it below zero while negative, and the serials of its units in Stock.",
    input: noInput,
    run: async ({ ports }) => listed("stock", await listStock(ports)),
  }),
  read({
    domain: "stock",
    does: "list_counts",
    title: "Stock Counts",
    description:
      "Every Stock Count, oldest first, with each line's count and whether its Stock Adjustment was proposed, applied, superseded, or discarded.",
    input: noInput,
    run: async ({ ports }) => listed("counts", await listStockCounts(ports)),
  }),
  read({
    domain: "stock",
    does: "counting_progress",
    title: "Counting progress",
    description:
      "How many Products have a known Stock, and the Uncounted Products sold or received most, which matter most to count next.",
    input: noInput,
    run: async ({ ports }) => ({
      ok: true,
      value: await countingProgress(ports),
    }),
  }),
];
