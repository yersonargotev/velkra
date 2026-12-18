import { z } from "zod";

import {
  listCashMovements,
  listExpenseCategories,
  listExpenses,
  listTransferAccounts,
  recordCashMovement,
  recordExpense,
  voidCashMovement,
  voidExpense,
} from "@velkra/core/cash";
import { reverseCashMovement } from "@velkra/core/daily-close";

import { listed, noInput, read, write, WRITE_NOTE } from "./command";

const amount = z.number().describe("How much, in whole pesos above zero.");
const reason = z
  .string()
  .describe("Why, as the Administrator would write it on the phone.");
const method = (what: string) =>
  z
    .union([
      z.literal("cash"),
      z.strictObject({
        transferAccountId: z
          .string()
          .describe(
            "An active Transfer Account's id, from `cash_list_transfer_accounts`.",
          ),
      }),
    ])
    .describe(
      `${what}: \`cash\`, or a Transfer Account as \`{"transferAccountId":"..."}\`.`,
    );
const note = z
  .string()
  .default("")
  .describe(
    "A note, as the phone's description field takes it; none when left out.",
  );

/** A Cash Movement's write: its kind's own fields, recorded as the phone records it, without an evidence photo. */
function movement<Shape extends z.ZodRawShape>(command: {
  does: string;
  title: string;
  description: string;
  shape: Shape;
  input: (
    fields: z.output<z.ZodObject<Shape>>,
  ) => Parameters<typeof recordCashMovement>[2];
}) {
  return write({
    domain: "cash",
    does: command.does,
    title: command.title,
    description: `${command.description} Its id is the id of the CashMovementRecorded event it answers; the next Daily Close counts it.${WRITE_NOTE}`,
    input: z.strictObject(command.shape),
    run: async ({ ports, actor }, fields) => {
      const recorded = await recordCashMovement(
        ports,
        actor,
        command.input(fields),
      );
      return recorded.ok ? { ok: true } : recorded;
    },
  });
}

const WRITES = [
  write({
    domain: "cash",
    does: "record_expense",
    title: "Record an Expense",
    description: `Records an Expense in an active Expense Category, paid in cash or from an active Transfer Account. As on the phone, an Expense above the Expense Threshold is recorded and flagged in the Review List, never refused. Its id is the id of the ExpenseRecorded event it answers.${WRITE_NOTE}`,
    input: z.strictObject({
      expenseCategoryId: z
        .string()
        .describe(
          "An active Expense Category's id, from `cash_list_expense_categories`.",
        ),
      amount,
      description: z.string().describe("What it was for."),
      paidWith: method("How it was paid"),
    }),
    run: async ({ ports, actor }, input) => {
      const recorded = await recordExpense(ports, actor, input);
      return recorded.ok ? { ok: true } : recorded;
    },
  }),
  write({
    domain: "cash",
    does: "void_expense",
    title: "Void an Expense",
    description: `Voids an Expense with a reason, as before its Daily Close on the phone: it stays, marked voided, and moves no money. Once a confirmed Daily Close covered it, reverse it with \`cash_reverse\` instead.${WRITE_NOTE}`,
    destructive: true,
    input: z.strictObject({
      expenseId: z
        .string()
        .describe("The Expense's id: the id of the event that recorded it."),
      reason,
    }),
    run: async ({ ports, actor }, input) => {
      const voided = await voidExpense(ports, actor, input);
      return voided.ok ? { ok: true } : voided;
    },
  }),
  movement({
    does: "record_worker_payment",
    title: "Record a Worker Payment",
    description: "Records money paid to a worker out of the Register.",
    shape: {
      worker: z.string().describe("Who was paid."),
      amount,
      paidWith: method("How it was paid"),
      description: note,
    },
    input: (fields) => ({
      kind: "workerPayment",
      ...fields,
      evidencePhoto: null,
    }),
  }),
  movement({
    does: "record_owner_withdrawal",
    title: "Record an Owner Withdrawal",
    description: "Records money the owner took out of the Register.",
    shape: {
      amount,
      paidWith: method("Where it left from"),
      description: note,
    },
    input: (fields) => ({
      kind: "ownerWithdrawal",
      ...fields,
      evidencePhoto: null,
    }),
  }),
  movement({
    does: "record_owner_contribution",
    title: "Record an Owner Contribution",
    description: "Records money the owner put into the Register.",
    shape: {
      amount,
      receivedIn: method("Where it went in"),
      description: note,
    },
    input: (fields) => ({
      kind: "ownerContribution",
      ...fields,
      evidencePhoto: null,
    }),
  }),
  movement({
    does: "record_internal_transfer",
    title: "Record an Internal Transfer",
    description:
      "Records money moved from one payment method of the Register to another, as cash deposited into a bank account.",
    shape: {
      amount,
      from: method("Where it left from"),
      to: method("Where it went in, another than `from`"),
      description: note,
    },
    input: (fields) => ({
      kind: "internalTransfer",
      ...fields,
      evidencePhoto: null,
    }),
  }),
  movement({
    does: "record_other_income",
    title: "Record Other Income",
    description:
      "Records money that came into the Register from anything but a Sale, as a refund a Supplier handed back.",
    shape: {
      amount,
      receivedIn: method("Where it went in"),
      description: z.string().describe("Where the money came from."),
    },
    input: (fields) => ({
      kind: "otherIncome",
      ...fields,
      evidencePhoto: null,
    }),
  }),
  write({
    domain: "cash",
    does: "void_cash_movement",
    title: "Void a Cash Movement",
    description: `Voids a Cash Movement the Administrator recorded, with a reason, as before its Daily Close on the phone: it stays, marked voided, and moves no money. Once a confirmed Daily Close covered it, reverse it with \`cash_reverse\` instead.${WRITE_NOTE}`,
    destructive: true,
    input: z.strictObject({
      cashMovementId: z
        .string()
        .describe(
          "The Cash Movement's id: the id of the event that recorded it.",
        ),
      reason,
    }),
    run: ({ ports, actor }, input) => voidCashMovement(ports, actor, input),
  }),
  write({
    domain: "cash",
    does: "reverse",
    title: "Reverse an Expense or a Cash Movement",
    description: `Reverses, with a reason, an Expense or a Cash Movement a confirmed Daily Close covered, as the Administrator does from that close on the phone. The close never changes: the reversal gives the money back to the method it moved, in the next Daily Close. One no close covers yet is voided instead.${WRITE_NOTE}`,
    destructive: true,
    input: z.strictObject({
      recordId: z
        .string()
        .describe(
          "The Expense's or Cash Movement's id: the id of the event that recorded it.",
        ),
      reason,
    }),
    run: ({ ports, actor }, { recordId, reason: why }) =>
      reverseCashMovement(ports, actor, {
        cashMovementId: recordId,
        reason: why,
      }),
  }),
];

export const CASH = [
  read({
    domain: "cash",
    does: "list_expenses",
    title: "Expenses",
    description:
      "Every Expense with its Expense Category, amount, and payment method, and its void or reversal.",
    input: noInput,
    run: async ({ ports }) => listed("expenses", await listExpenses(ports)),
  }),
  read({
    domain: "cash",
    does: "list_cash_movements",
    title: "Cash Movements",
    description:
      "Every Worker Payment, Owner Withdrawal, Owner Contribution, Internal Transfer, and Other Income, with its void or reversal.",
    input: noInput,
    run: async ({ ports }) =>
      listed("cashMovements", await listCashMovements(ports)),
  }),
  read({
    domain: "cash",
    does: "list_transfer_accounts",
    title: "Transfer Accounts",
    description:
      "Every Transfer Account, active or not, in the order they were created.",
    input: noInput,
    run: async ({ ports }) =>
      listed("transferAccounts", await listTransferAccounts(ports)),
  }),
  read({
    domain: "cash",
    does: "list_expense_categories",
    title: "Expense Categories",
    description:
      "Every Expense Category, active or not: the Store's starting ones first, then in the order they were created.",
    input: noInput,
    run: async ({ ports }) =>
      listed("expenseCategories", await listExpenseCategories(ports)),
  }),
  ...WRITES,
];
