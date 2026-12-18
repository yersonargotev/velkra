import { z } from "zod";

import {
  activityHistory,
  filterActivity,
  markReviewed,
  reviewList,
  setExpenseThreshold,
} from "@velkra/core/oversight";

import {
  bogotaDate,
  listed,
  noInput,
  read,
  write,
  WRITE_NOTE,
} from "./command";

export const OVERSIGHT = [
  read({
    domain: "oversight",
    does: "review_list",
    title: "Review List",
    description:
      "The Administrator's Review List: each record flagged for her attention, why it is flagged, and whether she has marked it reviewed.",
    input: noInput,
    run: async ({ ports }) => listed("items", await reviewList(ports)),
  }),
  write({
    domain: "oversight",
    does: "mark_reviewed",
    title: "Mark a Review List item reviewed",
    description: `Marks one Review List item reviewed, as the Administrator does on the phone: it leaves the items awaiting her, and the flagged record never changes. An item resolved by acting is refused with what to do instead: \`SetReferencePriceInstead\` (\`catalog_set_reference_price\`), \`ConfirmOrDiscardCountInstead\` (\`stock_confirm_count\` or \`stock_discard_count_line\`), \`CountOrAdjustStockInstead\` (\`stock_record_count\` or \`stock_adjust\`), \`CompleteCostsInstead\` (\`purchasing_complete_costs\`, or \`purchasing_void_purchase\`), and \`PayRefundInstead\`: a pending Refund is paid only on the phone, since agents pay no Refunds.${WRITE_NOTE}`,
    input: z.strictObject({
      itemId: z
        .string()
        .describe(
          "The item's id, as `oversight_review_list` answers it: one per flag and record.",
        ),
    }),
    run: ({ ports, actor }, input) => markReviewed(ports, actor, input),
  }),
  read({
    domain: "oversight",
    does: "activity_history",
    title: "Activity History",
    description:
      "Who recorded, corrected, or authorized each Business Event, on which Device or Agent Connection, and when, newest first. Answers the first `limit` that match every filter given, and how many matched in all.",
    input: z.strictObject({
      userId: z
        .string()
        .optional()
        .describe("Only what this User recorded, corrected, or authorized."),
      type: z
        .string()
        .optional()
        .describe("Only Business Events of this type, as ExpenseRecorded."),
      date: bogotaDate
        .optional()
        .describe("Only what was recorded on this Bogota date."),
      limit: z
        .int()
        .min(1)
        .max(1000)
        .default(100)
        .describe("The most entries to answer."),
    }),
    async run({ ports, actor }, { limit, ...filter }) {
      const history = await activityHistory(ports, actor);
      if (!history.ok) return history;
      const entries = filterActivity(history.entries, filter);
      return {
        ok: true,
        value: { entries: entries.slice(0, limit), matched: entries.length },
      };
    },
  }),
  write({
    domain: "oversight",
    does: "set_expense_threshold",
    title: "Set the Expense Threshold",
    description: `Sets the Expense Threshold, as the Administrator does on the phone: every Expense recorded from then on above it is flagged in the Review List, never refused. Expenses recorded before keep the threshold then in effect.${WRITE_NOTE}`,
    input: z.strictObject({
      amount: z.number().describe("The threshold, in whole pesos above zero."),
    }),
    run: ({ ports, actor }, input) => setExpenseThreshold(ports, actor, input),
  }),
];
