import { z } from "zod";

import {
  applySupplierAdvance,
  completePurchaseCosts,
  editSupplier,
  listPayables,
  listPurchases,
  listSupplierAdvances,
  listSupplierPayments,
  listSuppliers,
  recordPurchase,
  recordSupplier,
  recordSupplierPayment,
  recordSupplierReturn,
  voidPurchase,
} from "@velkra/core/purchasing";
import { listStock } from "@velkra/core/stock";

import { listed, noInput, read, type Refusal, write } from "./command";

const supplierId = z.string().describe("The Supplier's id.");
const purchaseId = z
  .string()
  .describe("The Purchase's id: the id of the event that recorded it.");
const payableId = z
  .string()
  .describe(
    "The Payable's id: its Purchase's id, or the id of the event that recorded an Opening Payable.",
  );
const productId = z.string().describe("The Product's id.");
const pesos = (what: string) =>
  z.number().describe(`${what}, in whole pesos above zero.`);
const dueDate = z
  .string()
  .optional()
  .describe(
    "When the Payable is due, as a Bogota date such as 2026-12-15; none when left out.",
  );
const referencePrice = z
  .number()
  .optional()
  .describe(
    "A new Reference Price for the Product, in whole pesos, when the invoice updates it; it stays as it is when left out.",
  );
const serials = (what: string) =>
  z.array(z.string()).default([]).describe(what);

const paymentSource = z
  .union([
    z.strictObject({
      kind: z.literal("register"),
      method: z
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
        .describe("`cash`, or a Transfer Account of the Register."),
    }),
    z.strictObject({
      kind: z.literal("outside"),
      paidBy: z
        .string()
        .describe(
          "Who paid, such as the owner from her own account: the Daily Close leaves it out.",
        ),
    }),
  ])
  .describe(
    'Where the money came from: `{"kind":"register","method":"cash"}` or a Transfer Account, which the next Daily Close counts, or `{"kind":"outside","paidBy":"..."}`.',
  );

const supplierDetails = {
  name: z.string().describe("The Supplier's name."),
  phone: z
    .string()
    .describe(
      "Its phone: digits, with a leading + for a number from abroad; spaces, dashes, dots, and parentheses are ignored.",
    ),
  nit: z
    .string()
    .describe('Its tax id, as the Supplier writes it, such as "900123456-7".'),
  notes: z.string().describe("Anything worth remembering about it."),
};

const reason = z
  .string()
  .describe("Why, as the Administrator would write it on the phone.");

const WRITE_NOTE =
  " Records Business Events as the Administrator, with the Agent Connection as their Device.";

/** A refusal of one of a Purchase's payments, naming which one, from 0. */
function paymentRefused(error: Refusal, payment: number): Refusal {
  return { ...error, payment };
}

const WRITES = [
  write({
    domain: "purchasing",
    does: "record_purchase",
    title: "Record a Purchase",
    description: `Records the products received from a Supplier with their unit costs, as from its invoice: Stock rises at once, and the Purchase creates a Payable for its total, due when \`dueDate\` says. A line names an existing Product by its id, or a new one by its name; a Serialized Product's units take their serials. Each of \`payments\` is then recorded as a Supplier Payment toward its Payable; what exceeds the balance is held as a Supplier Advance. The Purchase and its payments are recorded together, or none of them when one is refused.${WRITE_NOTE}`,
    input: z.strictObject({
      supplierId,
      dueDate,
      lines: z
        .array(
          z.strictObject({
            product: z
              .union([
                z.strictObject({ id: productId }),
                z.strictObject({
                  name: z.string().describe("The new Product's name."),
                  serialized: z
                    .boolean()
                    .default(false)
                    .describe("Whether each unit has its own serial."),
                }),
              ])
              .describe(
                'An existing Product, as `{"id":"..."}`, or one received for the first time, as `{"name":"...","serialized":false}`.',
              ),
            quantity: z
              .number()
              .describe("Units received: a whole number above zero."),
            unitCost: pesos("What the Store pays for each unit"),
            serials: serials(
              "A Serialized Product's serials, at most one per unit; a unit without one stays pending until it is sold.",
            ),
            referencePrice,
          }),
        )
        .describe("One line per Product received."),
      payments: z
        .array(
          z.strictObject({
            amount: pesos("What was paid"),
            source: paymentSource,
          }),
        )
        .default([])
        .describe("What was paid toward it when it arrived, if anything."),
    }),
    async run({ ports, actor }, input) {
      const recorded = await recordPurchase(ports, actor, {
        supplierId: input.supplierId,
        dueDate: input.dueDate ?? null,
        lines: input.lines.map((line) => ({
          ...line,
          referencePrice: line.referencePrice ?? null,
        })),
      });
      if (!recorded.ok) return recorded;
      for (const [index, { amount, source }] of input.payments.entries()) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- each payment sees the balance the one before left
        const paid = await recordSupplierPayment(ports, actor, {
          supplierId: input.supplierId,
          payableId: recorded.purchase.id,
          amount,
          source,
        });
        if (!paid.ok)
          return { ok: false, error: paymentRefused(paid.error, index) };
      }
      return { ok: true };
    },
  }),
  write({
    domain: "purchasing",
    does: "complete_costs",
    title: "Complete a Purchase's costs",
    description: `Completes the unit costs of a Purchase a Seller received without them, one per Product received: it leaves the Review List, and its Payable is created for its total. \`purchasing_list_purchases\` shows which are pending costs.${WRITE_NOTE}`,
    input: z.strictObject({
      purchaseId,
      dueDate,
      lines: z
        .array(
          z.strictObject({
            productId,
            unitCost: pesos("What the Store pays for each unit"),
            referencePrice,
          }),
        )
        .describe("One line per Product the Purchase received."),
    }),
    run: ({ ports, actor }, input) =>
      completePurchaseCosts(ports, actor, {
        purchaseId: input.purchaseId,
        dueDate: input.dueDate ?? null,
        lines: input.lines.map((line) => ({
          ...line,
          referencePrice: line.referencePrice ?? null,
        })),
      }),
  }),
  write({
    domain: "purchasing",
    does: "record_supplier",
    title: "Record a Supplier",
    description: `Records a new Supplier with its name and phone, and its tax id and notes when known.${WRITE_NOTE}`,
    input: z.strictObject({
      ...supplierDetails,
      nit: supplierDetails.nit.default(""),
      notes: supplierDetails.notes.default(""),
    }),
    run: ({ ports, actor }, input) => recordSupplier(ports, actor, input),
  }),
  write({
    domain: "purchasing",
    does: "edit_supplier",
    title: "Edit a Supplier",
    description: `Changes a Supplier's details: the fields given replace its own, and the rest stay; an empty tax id or notes clears them. The earlier details stay in its history.${WRITE_NOTE}`,
    input: z.strictObject({
      supplierId,
      name: supplierDetails.name.optional(),
      phone: supplierDetails.phone.optional(),
      nit: supplierDetails.nit.optional(),
      notes: supplierDetails.notes.optional(),
    }),
    async run({ ports, actor }, input) {
      const supplier = (await listSuppliers(ports)).find(
        ({ id }) => id === input.supplierId,
      );
      if (!supplier) return { ok: false, error: { kind: "SupplierNotFound" } };
      const { details } = supplier;
      return editSupplier(ports, actor, {
        supplierId: supplier.id,
        name: input.name ?? details.name,
        phone: input.phone ?? details.phone,
        nit: input.nit ?? details.nit ?? "",
        notes: input.notes ?? details.notes ?? "",
      });
    },
  }),
  write({
    domain: "purchasing",
    does: "record_supplier_payment",
    title: "Record a Supplier Payment",
    description: `Pays a Supplier toward one of its Payables, or, without \`payableId\`, as a Supplier Advance before the products arrive. What exceeds the Payable's balance is held as a Supplier Advance. A payment from the Register counts in the next Daily Close; one from outside it names who paid.${WRITE_NOTE}`,
    input: z.strictObject({
      supplierId,
      payableId: payableId
        .optional()
        .describe(
          "The Payable it pays, one of the Supplier's; leave it out for a Supplier Advance.",
        ),
      amount: pesos("What was paid"),
      source: paymentSource,
    }),
    run: ({ ports, actor }, input) =>
      recordSupplierPayment(ports, actor, {
        ...input,
        payableId: input.payableId ?? null,
      }),
  }),
  write({
    domain: "purchasing",
    does: "apply_supplier_advance",
    title: "Apply a Supplier Advance",
    description: `Applies part or all of the Supplier Advance a Supplier holds to one of its Payables, up to its balance. \`purchasing_list_supplier_advances\` shows what each Supplier holds.${WRITE_NOTE}`,
    input: z.strictObject({
      payableId,
      amount: pesos("What to apply"),
    }),
    run: ({ ports, actor }, input) => applySupplierAdvance(ports, actor, input),
  }),
  write({
    domain: "purchasing",
    does: "record_supplier_return",
    title: "Record a Supplier Return",
    description: `Sends products of a Purchase back to its Supplier: they leave Stock, and what they cost comes off its Payable. A unit received with its serial is sent back by naming it.${WRITE_NOTE}`,
    destructive: true,
    input: z.strictObject({
      purchaseId,
      lines: z
        .array(
          z.strictObject({
            productId,
            quantity: z
              .number()
              .describe("Units sent back: a whole number above zero."),
            serials: serials("The serials of the units sent back."),
          }),
        )
        .describe("Each Product sent back, at most once."),
    }),
    run: ({ ports, actor }, input) =>
      recordSupplierReturn(ports, actor, input, () => listStock(ports)),
  }),
  write({
    domain: "purchasing",
    does: "void_purchase",
    title: "Void a Purchase",
    description: `Voids a Purchase recorded by mistake, with a reason: its units not yet returned leave Stock, its Payable is cancelled, and what was paid toward it is held as the Supplier's advance. Refused when it would take a Product's known Stock below zero.${WRITE_NOTE}`,
    destructive: true,
    input: z.strictObject({ purchaseId, reason }),
    run: ({ ports, actor }, input) =>
      voidPurchase(ports, actor, input, () => listStock(ports)),
  }),
];

export const PURCHASING = [
  read({
    domain: "purchasing",
    does: "list_suppliers",
    title: "Suppliers",
    description: "Every Supplier, by name, with its details and their history.",
    input: noInput,
    run: async ({ ports }) => listed("suppliers", await listSuppliers(ports)),
  }),
  read({
    domain: "purchasing",
    does: "list_purchases",
    title: "Purchases",
    description:
      "Every Purchase with its lines and unit costs, whether its costs are pending, and its Supplier Returns and void.",
    input: noInput,
    run: async ({ ports }) => listed("purchases", await listPurchases(ports)),
  }),
  read({
    domain: "purchasing",
    does: "list_payables",
    title: "Payables",
    description:
      "Every Payable, paid or not, with its due date, balance, and the payments and Supplier Returns that brought it down.",
    input: noInput,
    run: async ({ ports }) => listed("payables", await listPayables(ports)),
  }),
  read({
    domain: "purchasing",
    does: "list_supplier_payments",
    title: "Supplier Payments",
    description:
      "Every Supplier Payment, oldest first, toward a Payable or as a Supplier Advance, from the Register or outside it.",
    input: noInput,
    run: async ({ ports }) =>
      listed("supplierPayments", await listSupplierPayments(ports)),
  }),
  read({
    domain: "purchasing",
    does: "list_supplier_advances",
    title: "Supplier Advances",
    description:
      "Each Supplier holding a Supplier Advance not yet applied, and how much.",
    input: noInput,
    run: async ({ ports }) =>
      listed("supplierAdvances", await listSupplierAdvances(ports)),
  }),
  ...WRITES,
];
