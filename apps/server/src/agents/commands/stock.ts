import { z } from "zod";

import {
  adjustStock,
  confirmStockCount,
  countingProgress,
  discardCountLine,
  listStock,
  listStockCounts,
  recordStockCount,
} from "@velkra/core/stock";

import { listed, noInput, read, write } from "./command";

const productId = z.string().describe("The Product's id.");
const countId = z
  .string()
  .describe("The Stock Count's id: the id of the event that recorded it.");
const reason = z
  .string()
  .describe("Why, as the Administrator would write it on the phone.");

const WRITE_NOTE =
  " Records Business Events as the Administrator, with the Agent Connection as their Device.";

const WRITES = [
  write({
    domain: "stock",
    does: "record_count",
    title: "Record a Stock Count",
    description: `Records the Administrator's count of any subset of Products. As her counts on the phone do, it applies at once: each line that differs from the Stock recorded when it was noted sets the Product's Stock, and an Uncounted Product gets its first Stock. Its id is the id of the StockCountRecorded event it answers; a StockCountConfirmed event follows when any line differs.${WRITE_NOTE}`,
    input: z.strictObject({
      lines: z
        .array(
          z.strictObject({
            productId,
            counted: z
              .number()
              .describe(
                "How many units were counted: a whole number, 0 or more.",
              ),
            serials: z
              .array(z.string())
              .default([])
              .describe(
                "A Serialized Product's serials, at most one per unit; a unit without one stays pending until it is sold.",
              ),
            notedAt: z.iso
              .datetime({ offset: true })
              .optional()
              .describe(
                "When the units were counted, as an ISO 8601 time; now when left out. Sales and Purchases recorded since then are added to the count.",
              ),
          }),
        )
        .describe("One line per Product counted."),
    }),
    run: ({ ports, actor }, { lines }) =>
      recordStockCount(ports, actor, {
        lines: lines.map((line) => ({
          ...line,
          notedAt: line.notedAt ? new Date(line.notedAt) : ports.clock.now(),
        })),
      }),
  }),
  write({
    domain: "stock",
    does: "confirm_count",
    title: "Confirm a Stock Count",
    description: `Confirms every Stock Adjustment a Seller's Stock Count still proposes, as the Administrator does on the phone. Each sets the Product's Stock to the count plus what Sales and Purchases moved since its line was noted. \`stock_list_counts\` shows which lines are proposed.${WRITE_NOTE}`,
    input: z.strictObject({ countId }),
    run: ({ ports, actor }, input) => confirmStockCount(ports, actor, input),
  }),
  write({
    domain: "stock",
    does: "discard_count_line",
    title: "Discard a proposed Stock Adjustment",
    description: `Discards for good the Stock Adjustment one line of a Stock Count proposes, with a reason; the Product's Stock does not change.${WRITE_NOTE}`,
    destructive: true,
    input: z.strictObject({ countId, productId, reason }),
    run: ({ ports, actor }, input) => discardCountLine(ports, actor, input),
  }),
  write({
    domain: "stock",
    does: "adjust",
    title: "Adjust Stock",
    description: `Corrects a counted Product's Stock by a number of units, with a reason, as for a damaged or missing unit. An Uncounted Product has no Stock to adjust: count it instead.${WRITE_NOTE}`,
    input: z.strictObject({
      productId,
      units: z
        .number()
        .describe(
          "Units to add, or to remove when negative: a whole number other than zero.",
        ),
      reason,
    }),
    run: ({ ports, actor }, input) => adjustStock(ports, actor, input),
  }),
];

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
  ...WRITES,
];
