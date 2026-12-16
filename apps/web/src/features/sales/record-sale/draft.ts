import { type SaleInput, saleTotal } from "@velkra/core/sales";
import { formatPesos } from "@velkra/ui/lib/format";

/** A payment method in the draft: cash, or a Transfer Account's id. */
export const CASH = "cash";

/** A Sale Line being agreed: its price as the digits typed. */
export type DraftLine = {
  productId: string;
  name: string;
  referencePrice: number;
  quantity: number;
  unitPrice: string;
};

export type DraftPayment = {
  method: string;
  amount: number;
  evidencePhoto: string | null;
};

/** A Sale before it is confirmed: nothing of it is recorded. */
export type Draft = {
  lines: DraftLine[];
  payments: DraftPayment[];
  /** The cash the Customer hands over, as digits; only to show the change. */
  received: string;
};

export const emptyDraft: Draft = { lines: [], payments: [], received: "" };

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

/** The payments to start collecting with: all in one method, for the total. */
export function settled(payments: DraftPayment[], total: number) {
  if (payments.length > 1) return payments;
  const [first] = payments;
  return [
    {
      method: first?.method ?? CASH,
      amount: total,
      evidencePhoto: first?.evidencePhoto ?? null,
    },
  ];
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

/** What still keeps the payments from confirming the Sale, or null. */
export function paymentProblem(draft: Draft, total: number) {
  if (draft.payments.some((payment) => payment.amount <= 0))
    return "Cada forma de pago necesita un monto.";
  const paid = draft.payments.reduce((sum, payment) => sum + payment.amount, 0);
  if (paid < total) return `Faltan ${formatPesos(total - paid)} por asignar.`;
  if (paid > total) return `Sobran ${formatPesos(paid - total)}.`;
  const cash = cashPayment(draft);
  if (cash && draft.received !== "" && Number(draft.received) < cash.amount)
    return "El efectivo recibido no alcanza.";
  return null;
}

/** The command's input for the draft. */
export function saleInput(draft: Draft): SaleInput {
  return {
    lines: draft.lines.map((line) => ({
      productId: line.productId,
      quantity: line.quantity,
      unitPrice: linePrice(line),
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
