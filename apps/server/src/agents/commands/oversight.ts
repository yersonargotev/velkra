import { z } from "zod";

import {
  activityHistory,
  filterActivity,
  reviewList,
} from "@velkra/core/oversight";

import { bogotaDate, listed, noInput, read } from "./command";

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
];
