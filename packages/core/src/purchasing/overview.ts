/**
 * The Administrator's Payables view: what the Store owes, sorted by when it
 * is due, with overdue and due-soon markers and a total per Supplier.
 */
import { isPesos, type Pesos } from "../money";
import type { Payable, SupplierAdvance } from "./payments";

/** A Payable is due soon from this many days before its due date until the day itself. */
export const DUE_SOON_DAYS = 7;

/** How a Payable stands against its due date, in whole Bogota days. */
export type DueStatus =
  | { kind: "overdue"; days: number }
  /** Due today (0 days) or within `DUE_SOON_DAYS`. */
  | { kind: "dueSoon"; days: number }
  | { kind: "later"; days: number }
  | { kind: "undated" };

export type SupplierPayables = {
  supplierId: string;
  /** What the Store owes it: the sum of its open Payables. */
  balance: Pesos;
  /** How many of its Payables are open. */
  payables: number;
  /** What it holds from Supplier Advances not yet applied. */
  advance: Pesos;
};

export type PayablesOverview = {
  /** Open Payables, soonest due first, undated ones last. */
  payables: (Payable & { due: DueStatus })[];
  /** Each Supplier owed something or holding an advance, most owed first. */
  suppliers: SupplierPayables[];
  /** What the Store owes in all. */
  total: Pesos;
};

const bogotaDate = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "America/Bogota",
});

const DAY_MS = 24 * 60 * 60 * 1000;

/** How a due date stands on `now`'s Bogota date. */
export function dueStatus(dueDate: string | null, now: Date): DueStatus {
  if (dueDate === null) return { kind: "undated" };
  const today = Date.parse(`${bogotaDate.format(now)}T00:00:00Z`);
  const days = Math.round(
    (Date.parse(`${dueDate}T00:00:00Z`) - today) / DAY_MS,
  );
  if (days < 0) return { kind: "overdue", days: -days };
  if (days <= DUE_SOON_DAYS) return { kind: "dueSoon", days };
  return { kind: "later", days };
}

/** The Payables view on `now`: open Payables by due date and what each Supplier is owed. */
export function payablesOverview(
  payables: readonly Payable[],
  advances: readonly SupplierAdvance[],
  now: Date,
): PayablesOverview {
  const open = payables
    .filter(({ balance }) => balance > 0)
    .toSorted(
      (a, b) =>
        // "9999" sorts an undated Payable after every date.
        (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") ||
        a.recordedAt.getTime() - b.recordedAt.getTime() ||
        a.purchaseId.localeCompare(b.purchaseId),
    )
    .map((payable) =>
      Object.assign({}, payable, { due: dueStatus(payable.dueDate, now) }),
    );

  const suppliers = new Map<string, SupplierPayables>();
  const of = (supplierId: string) => {
    let totals = suppliers.get(supplierId);
    if (!totals) {
      totals = {
        supplierId,
        balance: pesos(0),
        payables: 0,
        advance: pesos(0),
      };
      suppliers.set(supplierId, totals);
    }
    return totals;
  };
  for (const { supplierId, balance } of open) {
    const totals = of(supplierId);
    totals.balance = pesos(totals.balance + balance);
    totals.payables += 1;
  }
  for (const { supplierId, held } of advances)
    if (held > 0) of(supplierId).advance = held;

  return {
    payables: open,
    suppliers: [...suppliers.values()].toSorted(
      (a, b) =>
        b.balance - a.balance || a.supplierId.localeCompare(b.supplierId),
    ),
    total: pesos(open.reduce((sum, { balance }) => sum + balance, 0)),
  };
}

function pesos(amount: number): Pesos {
  if (!isPesos(amount))
    throw new Error(`${amount} is not a whole number of pesos.`);
  return amount;
}
