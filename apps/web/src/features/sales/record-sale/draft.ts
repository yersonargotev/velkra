import { normalizeSerial } from "@velkra/core/catalog";
import {
  beyondDiscountLimit,
  type SaleInput,
  saleTotal,
} from "@velkra/core/sales";
import { formatPesos } from "@velkra/ui/lib/format";

import type { GrantedAuthorization } from "../../access/authorize";

/** A payment method in the draft: cash, or a Transfer Account's id. */
export const CASH = "cash";

/** A Sale Line being agreed: its price as the digits typed. */
export type DraftLine = {
  productId: string;
  name: string;
  referencePrice: number;
  quantity: number;
  unitPrice: string;
  /** Whether each unit is sold with its serial. */
  serialized: boolean;
  /** A Serialized Product's serial for each unit, as typed; blank while missing. */
  serials: string[];
  /** "Se entrega después": paid now, handed over later. */
  pendingDelivery: boolean;
};

export type DraftPayment = {
  method: string;
  amount: number;
  evidencePhoto: string | null;
};

/** A Sale before it is confirmed: nothing of it is recorded. */
export type Draft = {
  /** Who buys; required once a line is delivered later. */
  customerId: string | null;
  lines: DraftLine[];
  payments: DraftPayment[];
  /** The cash the Customer hands over, as digits; only to show the change. */
  received: string;
  /** An Administrator's Authorization of the lines beyond the Discount Limit, until they change. */
  authorization: GrantedAuthorization | null;
};

export const emptyDraft: Draft = {
  customerId: null,
  lines: [],
  payments: [],
  received: "",
  authorization: null,
};

/** The lines to hand over later, as Pending Deliveries. */
export function pendingLines(draft: Draft) {
  return draft.lines.filter((line) => line.pendingDelivery);
}

const percent = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });

/** A percentage as shown, as "6,7". */
export function formatPercent(value: number) {
  return percent.format(value);
}

/** The line with another quantity: a Serialized Product keeps one serial per unit. */
export function withQuantity(line: DraftLine, quantity: number): DraftLine {
  if (!line.serialized) return { ...line, quantity };
  const serials = line.serials.slice(0, quantity);
  while (serials.length < quantity) serials.push("");
  return { ...line, quantity, serials };
}

/** The name of the first Serialized Product missing a unit's serial, or null. */
export function missingSerial(lines: DraftLine[]) {
  return (
    lines.find(
      (line) =>
        line.serialized &&
        line.serials.some((serial) => !normalizeSerial(serial)),
    )?.name ?? null
  );
}

export function linePrice(line: DraftLine) {
  return Number(line.unitPrice || 0);
}

/** What the lines add up to at their agreed prices. */
export function draftTotal(lines: DraftLine[]) {
  return saleTotal(
    lines.map((line) => ({
      quantity: line.quantity,
      unitPrice: linePrice(line),
    })),
  );
}

/** The lines whose Discount goes beyond the Discount Limit. */
export function linesBeyondLimit(lines: DraftLine[], limit: number) {
  return lines.filter(
    (line) =>
      linePrice(line) > 0 &&
      beyondDiscountLimit(line.referencePrice, linePrice(line), limit),
  );
}

/** How much the lines agreed below their Reference Prices. */
export function draftDiscounts(lines: DraftLine[]) {
  return lines.reduce(
    (sum, line) =>
      sum +
      Math.max(0, (line.referencePrice - linePrice(line)) * line.quantity),
    0,
  );
}

/** A count of units, as "1 producto" or "3 productos". */
export function unitsLabel(count: number) {
  return count === 1 ? "1 producto" : `${count} productos`;
}

export function unitCount(lines: DraftLine[]) {
  return lines.reduce((sum, line) => sum + line.quantity, 0);
}

/**
 * The payments after one amount is typed. With several, another one takes
 * what is left so they keep adding up to the total: the last, or the first
 * when the last is the one typed.
 */
export function withAmount(
  payments: DraftPayment[],
  index: number,
  amount: number,
  total: number,
): DraftPayment[] {
  const balancing =
    payments.length < 2
      ? -1
      : index === payments.length - 1
        ? 0
        : payments.length - 1;
  const others = payments.reduce(
    (sum, payment, i) =>
      i === balancing ? sum : sum + (i === index ? amount : payment.amount),
    0,
  );
  return payments.map((payment, i) => {
    if (i === index) return { ...payment, amount };
    if (i === balancing)
      return { ...payment, amount: Math.max(0, total - others) };
    return payment;
  });
}

/**
 * The payments to collect the total with: all of it in one method, or,
 * when already split, the last method taking what the others leave.
 */
export function startingPayments(
  payments: DraftPayment[],
  total: number,
): DraftPayment[] {
  const [first] = payments;
  if (!first) return [{ method: CASH, amount: total, evidencePhoto: null }];
  return payments.length === 1
    ? [{ ...first, amount: total }]
    : withAmount(payments, 0, first.amount, total);
}

/** Amounts the Customer may hand over in cash: exact, then rounded up. */
export function quickCash(amount: number) {
  const steps = [10_000, 50_000, 100_000, 500_000].map(
    (step) => Math.ceil(amount / step) * step,
  );
  return [...new Set([amount, ...steps])].toSorted((a, b) => a - b).slice(0, 4);
}

/** The cash payment, if the Customer pays part in cash. */
export function cashPayment(draft: Draft) {
  return draft.payments.find((payment) => payment.method === CASH);
}

/** Why payments adding up to `paid` do not settle `total`, or null when they do. */
export function balanceProblem(total: number, paid: number) {
  if (paid < total) return `Faltan ${formatPesos(total - paid)} por asignar.`;
  if (paid > total) return `Sobran ${formatPesos(paid - total)}.`;
  return null;
}

/** What still keeps the payments from confirming the Sale, or null. */
export function paymentProblem(draft: Draft, total: number) {
  const paid = draft.payments.reduce((sum, payment) => sum + payment.amount, 0);
  const unbalanced = balanceProblem(total, paid);
  if (unbalanced) return unbalanced;
  if (draft.payments.some((payment) => payment.amount <= 0))
    return "Cada forma de pago necesita un monto.";
  const cash = cashPayment(draft);
  if (cash && draft.received !== "" && Number(draft.received) < cash.amount)
    return "El efectivo recibido no alcanza.";
  return null;
}

/** Typed money as digits only, twelve at most, which stay exact as integer pesos. */
export function digits(value: string) {
  return value.replace(/\D/g, "").slice(0, 12);
}

/** The command's input for the draft. */
export function saleInput(draft: Draft): SaleInput {
  return {
    // The Customer is asked for only with a line delivered later.
    customerId: pendingLines(draft).length > 0 ? draft.customerId : null,
    lines: draft.lines.map((line) => ({
      productId: line.productId,
      quantity: line.quantity,
      unitPrice: linePrice(line),
      serials: line.serials,
      pendingDelivery: line.pendingDelivery,
    })),
    payments: draft.payments.map((payment) => ({
      method:
        payment.method === CASH
          ? "cash"
          : { transferAccountId: payment.method },
      amount: payment.amount,
      evidencePhoto: payment.method === CASH ? null : payment.evidencePhoto,
    })),
  };
}
