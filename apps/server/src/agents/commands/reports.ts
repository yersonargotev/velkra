import { z } from "zod";

import type { Actor, Ports } from "@velkra/core/events";
import {
  dailyClosesReport,
  layawaysReport,
  payablesReport,
  pendingDeliveriesReport,
  periodReport,
  stockReport,
} from "@velkra/core/reports";

import { bogotaDate, noInput, read, type Refusal, reported } from "./command";

/** A standing Report: where the Store stands now. */
function standing(
  does: string,
  title: string,
  description: string,
  report: (
    ports: Pick<Ports, "events" | "clock">,
    actor: Actor,
  ) => Promise<{ ok: true; report: unknown } | { ok: false; error: Refusal }>,
) {
  return read({
    domain: "reports",
    does,
    title,
    description,
    input: noInput,
    run: async ({ ports, actor }) => reported(await report(ports, actor)),
  });
}

export const REPORTS = [
  read({
    domain: "reports",
    does: "period",
    title: "Period Reports",
    description:
      "Sales (total, count, Discounts), Estimated Margin per day or month, per Product, and per Category, Expenses by Expense Category, and Cash Movements by kind, over a period of Bogota dates, both included.",
    input: z.strictObject({
      from: bogotaDate.describe("The period's first Bogota date, included."),
      to: bogotaDate.describe("The period's last Bogota date, included."),
    }),
    run: async ({ ports, actor }, period) =>
      reported(await periodReport(ports, actor, period)),
  }),
  standing(
    "payables",
    "Payables report",
    "What the Store owes each Supplier now, by due date, with the Supplier Advances they hold.",
    payablesReport,
  ),
  standing(
    "layaways",
    "Layaways report",
    "The Layaways still being paid, with what each Customer has paid and still owes.",
    layawaysReport,
  ),
  standing(
    "pending_deliveries",
    "Pending Deliveries report",
    "The units sold and not yet handed over, by age.",
    pendingDeliveriesReport,
  ),
  standing(
    "stock",
    "Stock report",
    "Each Product's Stock now, with its Uncounted and negative Products.",
    stockReport,
  ),
  standing(
    "daily_closes",
    "Daily Closes report",
    "The past Daily Closes, newest first.",
    dailyClosesReport,
  ),
];
