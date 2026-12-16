/**
 * The Administrator's reports over a period of Bogota dates: Sales (total,
 * count, Discounts), Estimated Margin per period, Product, and Category, and
 * Expenses and Cash Movements by kind and category. Each figure is derived
 * from the Business Events this Device holds, so reports work offline.
 * Voided and reversed Expenses and Cash Movements count for nothing.
 */
import {
  type CashMovementKind,
  listCashMovements,
  listExpenses,
} from "../cash";
import { listProducts } from "../catalog";
import type { Actor, Ports } from "../events";
import { isPesos, type Pesos } from "../money";
import { listSupplierPayments } from "../purchasing";
import { listSales, type SaleLine, standingLines } from "../sales";

/** Bogota dates, both included, as `2026-12-15`. */
export type Period = { from: string; to: string };

/** Days for a period up to a month long, months beyond. */
export type Granularity = "day" | "month";

/** The periods offered ready-made. */
export type PeriodPreset = "today" | "last7Days" | "thisMonth" | "lastMonth";

export type PeriodReportError =
  | { kind: "AdministratorOnly" }
  /** A date that is not a calendar date, or a start after the end. */
  | { kind: "PeriodInvalid" };

/** What Sales brought in. */
export type SalesFigures = {
  /** What their lines add up to at their agreed prices. */
  total: Pesos;
  count: number;
  /** What their lines gave below their Reference Prices. */
  discounts: Pesos;
};

/**
 * Gross Estimated Margin over the Sales whose every line has a known
 * Product Cost; null when no such Sale is in it.
 */
export type MarginFigure = {
  amount: Pesos;
  /** As a percentage of `revenue`. */
  percent: number;
  /** What the Sales it covers brought in. */
  revenue: Pesos;
} | null;

/** One day, or one month for a period longer than a month. */
export type ReportBucket = {
  /** `2026-12-15` for a day, `2026-12` for a month. */
  key: string;
  sales: SalesFigures;
  margin: MarginFigure;
};

/** What one Product, or one Category, sold. */
export type SoldRow = {
  /** The Product's or Category's id; null for Products with no Category. */
  id: string | null;
  /** Its name as it is now; null for Products with no Category. */
  name: string | null;
  units: number;
  total: Pesos;
  margin: MarginFigure;
};

export type ExpenseCategoryRow = {
  id: string;
  name: string;
  amount: Pesos;
  count: number;
};

/** A kind of money moving through the Register for a reason other than a Sale. */
export type MovementKind = CashMovementKind | "expense" | "supplierPayment";

export type MovementRow = {
  kind: MovementKind;
  /** Into the Register, out of it, or within it, as an Internal Transfer. */
  direction: "in" | "out" | "within";
  amount: Pesos;
  count: number;
};

export type PeriodReport = {
  period: Period;
  granularity: Granularity;
  sales: SalesFigures;
  margin: {
    figure: MarginFigure;
    /** Sales left out of Estimated Margin because a line's Product Cost is unknown. */
    excludedSales: number;
  };
  /** Every day or month of the period, oldest first, empty ones included. */
  buckets: ReportBucket[];
  /** Products sold, highest total first. */
  products: SoldRow[];
  /** Categories sold, highest total first. */
  categories: SoldRow[];
  expenses: { total: Pesos; count: number; categories: ExpenseCategoryRow[] };
  /** Every kind with money in the period, Expenses included, in a fixed order. */
  movements: MovementRow[];
};

const MOVEMENT_ORDER: readonly MovementKind[] = [
  "expense",
  "supplierPayment",
  "workerPayment",
  "ownerWithdrawal",
  "ownerContribution",
  "otherIncome",
  "internalTransfer",
];

/** The longest period reported day by day. */
const DAYS_BY_DAY = 31;

const bogotaDateFormat = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "America/Bogota",
});

/** The instant's date in America/Bogota, as `2026-12-15`. */
export function bogotaDate(at: Date) {
  return bogotaDateFormat.format(at);
}

/** A ready-made period ending today in Bogota. */
export function presetPeriod(preset: PeriodPreset, now: Date): Period {
  const today = bogotaDate(now);
  const month = today.slice(0, 7);
  if (preset === "today") return { from: today, to: today };
  if (preset === "last7Days") return { from: addDays(today, -6), to: today };
  if (preset === "thisMonth") return { from: `${month}-01`, to: today };
  const lastDay = addDays(`${month}-01`, -1);
  return { from: `${lastDay.slice(0, 7)}-01`, to: lastDay };
}

/**
 * The Administrator's report over a period of Bogota dates. A Sale counts
 * on its Bogota date; a Sale from a Layaway counts when it was converted. A
 * Sale Reversal takes the lines it undid out of their Sale, on that Sale's
 * date. A Product Change does too, and its new Sale's lines count on its own
 * date, as part of the purchase it changed: it adds no Sale to the count,
 * which keeps the changed Sale even with every line changed.
 */
export async function periodReport(
  ports: Pick<Ports, "events">,
  actor: Actor,
  period: Period,
): Promise<
  { ok: true; report: PeriodReport } | { ok: false; error: PeriodReportError }
> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const { from, to } = period;
  if (!isDate(from) || !isDate(to) || from > to)
    return { ok: false, error: { kind: "PeriodInvalid" } };
  const [sales, products, expenses, movements, supplierPayments] =
    await Promise.all([
      listSales(ports),
      listProducts(ports),
      listExpenses(ports),
      listCashMovements(ports),
      listSupplierPayments(ports),
    ]);
  const within = (at: Date) => {
    const date = bogotaDate(at);
    return date >= from && date <= to;
  };
  const granularity: Granularity =
    daysBetween(from, to) < DAYS_BY_DAY ? "day" : "month";
  const bucketOf = (at: Date) =>
    granularity === "day" ? bogotaDate(at) : bogotaDate(at).slice(0, 7);

  const total = new SalesTally();
  const buckets = new Map(
    bucketKeys(period, granularity).map((key) => [key, new SalesTally()]),
  );
  const byProduct = new Map<string | null, SoldTally>();
  const byCategory = new Map<string | null, SoldTally>();
  const productOf = new Map(products.map((product) => [product.id, product]));
  let excludedSales = 0;
  for (const sale of sales) {
    if (!within(sale.recordedAt)) continue;
    // Lines a Sale Reversal undid never sold; a Sale undone whole is no Sale,
    // unless a Product Change replaced a line.
    const lines = standingLines(sale);
    const changed = sale.reversals.some(({ changedTo }) => changedTo !== null);
    if (lines.length === 0 && !changed) continue;
    const counts = sale.changeOf === null;
    const costed = lines.every((line) => line.productCost !== null);
    if (!costed && lines.length > 0) excludedSales += 1;
    total.add(lines, costed, counts);
    buckets.get(bucketOf(sale.recordedAt))?.add(lines, costed, counts);
    for (const line of lines) {
      const product = productOf.get(line.productId);
      const category = product?.category ?? null;
      tally(byProduct, line.productId, product?.details.name ?? null).add(
        line,
        costed,
      );
      tally(byCategory, category?.id ?? null, category?.name ?? null).add(
        line,
        costed,
      );
    }
  }

  const expenseRows = new Map<string, ExpenseCategoryRow>();
  const movementRows = new Map<MovementKind, MovementRow>();
  const move = (
    kind: MovementKind,
    direction: MovementRow["direction"],
    amount: Pesos,
  ) =>
    addTo(movementRows, kind, amount, () => ({
      kind,
      direction,
      amount: pesos(0),
      count: 0,
    }));
  for (const expense of expenses) {
    if (expense.voided || expense.reversed || !within(expense.recordedAt))
      continue;
    const { id, name } = expense.category;
    addTo(expenseRows, id, expense.amount, () => ({
      id,
      name,
      amount: pesos(0),
      count: 0,
    }));
    move("expense", "out", expense.amount);
  }
  for (const movement of movements) {
    if (movement.voided || movement.reversed || !within(movement.recordedAt))
      continue;
    const direction =
      movement.from && movement.to ? "within" : movement.to ? "in" : "out";
    move(movement.kind, direction, movement.amount);
  }
  // Only a Supplier Payment from the Register is a Cash Movement.
  for (const payment of supplierPayments)
    if (payment.source.kind === "register" && within(payment.recordedAt))
      move("supplierPayment", "out", payment.amount);

  const expenseCategories = [...expenseRows.values()].toSorted(
    (a, b) => b.amount - a.amount || a.name.localeCompare(b.name, "es"),
  );
  return {
    ok: true,
    report: {
      period: { from, to },
      granularity,
      sales: total.sales(),
      margin: { figure: total.margin(), excludedSales },
      buckets: [...buckets].map(([key, bucket]) => ({
        key,
        sales: bucket.sales(),
        margin: bucket.margin(),
      })),
      products: soldRows(byProduct),
      categories: soldRows(byCategory),
      expenses: {
        total: pesos(
          expenseCategories.reduce((sum, row) => sum + row.amount, 0),
        ),
        count: expenseCategories.reduce((sum, row) => sum + row.count, 0),
        categories: expenseCategories,
      },
      movements: MOVEMENT_ORDER.flatMap((kind) => movementRows.get(kind) ?? []),
    },
  };
}

/** Sales added up, with the Estimated Margin of those with every cost known. */
class SalesTally {
  #total = 0;
  #count = 0;
  #discounts = 0;
  #margin = new MarginTally();

  /** `counts` is false for a Product Change's Sale, part of the Sale it changed. */
  add(lines: readonly SaleLine[], costed: boolean, counts: boolean) {
    if (counts) this.#count += 1;
    for (const line of lines) {
      this.#total += line.quantity * line.unitPrice;
      this.#discounts +=
        Math.max(0, line.referencePrice - line.unitPrice) * line.quantity;
      if (costed) this.#margin.add(line);
    }
  }

  sales(): SalesFigures {
    return {
      total: pesos(this.#total),
      count: this.#count,
      discounts: pesos(this.#discounts),
    };
  }

  margin() {
    return this.#margin.figure();
  }
}

/** Sale Lines added up into one row of a report. */
class SoldTally {
  #units = 0;
  #total = 0;
  #margin = new MarginTally();

  constructor(
    readonly id: string | null,
    readonly name: string | null,
  ) {}

  add(line: SaleLine, costed: boolean) {
    this.#units += line.quantity;
    this.#total += line.quantity * line.unitPrice;
    if (costed) this.#margin.add(line);
  }

  row(): SoldRow {
    return {
      id: this.id,
      name: this.name,
      units: this.#units,
      total: pesos(this.#total),
      margin: this.#margin.figure(),
    };
  }
}

class MarginTally {
  #revenue = 0;
  #cost = 0;
  #lines = 0;

  add(line: SaleLine) {
    this.#revenue += line.quantity * line.unitPrice;
    this.#cost += line.productCost ?? 0;
    this.#lines += 1;
  }

  figure(): MarginFigure {
    if (this.#lines === 0) return null;
    const amount = this.#revenue - this.#cost;
    return {
      amount: pesos(amount),
      percent: (amount * 100) / this.#revenue,
      revenue: pesos(this.#revenue),
    };
  }
}

/** Adds one record's amount to the row for `key`, which `start` begins. */
function addTo<K, R extends { amount: Pesos; count: number }>(
  rows: Map<K, R>,
  key: K,
  amount: Pesos,
  start: () => R,
) {
  const row = rows.get(key) ?? start();
  row.amount = pesos(row.amount + amount);
  row.count += 1;
  rows.set(key, row);
}

/** The row for `id`, started on its first line. */
function tally(
  rows: Map<string | null, SoldTally>,
  id: string | null,
  name: string | null,
) {
  let row = rows.get(id);
  if (!row) {
    row = new SoldTally(id, name);
    rows.set(id, row);
  }
  return row;
}

function soldRows(rows: Map<string | null, SoldTally>) {
  return [...rows.values()]
    .map((row) => row.row())
    .toSorted(
      (a, b) =>
        b.total - a.total || (a.name ?? "").localeCompare(b.name ?? "", "es"),
    );
}

/** Every day, or every month, from the period's start to its end. */
function bucketKeys({ from, to }: Period, granularity: Granularity) {
  const keys: string[] = [];
  if (granularity === "day")
    for (let day = from; day <= to; day = addDays(day, 1)) keys.push(day);
  else
    for (
      let month = from.slice(0, 7);
      month <= to.slice(0, 7);
      month = addDays(`${month}-28`, 4).slice(0, 7)
    )
      keys.push(month);
  return keys;
}

/** Whether `value` is a calendar date written as `2026-12-15`. */
function isDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    new Date(`${value}T00:00:00Z`).toISOString().startsWith(value)
  );
}

/** The calendar date `days` after `date`. */
function addDays(date: string, days: number) {
  const at = new Date(`${date}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

/** How many days `to` comes after `from`. */
export function daysBetween(from: string, to: string) {
  return (
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
    86_400_000
  );
}

/** A sum of whole pesos, which stays whole pesos. */
export function pesos(amount: number): Pesos {
  if (!isPesos(amount)) throw new Error(`${amount} is not whole pesos.`);
  return amount;
}
