/**
 * The Administrator's reports of where the Store stands now, rather than over
 * a period: what it owes its Suppliers, the Layaways still being paid, what
 * waits at the Store to be delivered, its Stock, and its past Daily Closes.
 * Each is derived from the Business Events this Device holds, so it works
 * offline.
 */
import { listProducts } from "../catalog";
import { listCustomers } from "../customers";
import { type DailyClose, listDailyCloses } from "../daily-close";
import type { Actor, Ports } from "../events";
import { layawayState, listLayaways } from "../layaways";
import type { Pesos } from "../money";
import {
  type DueStatus,
  listPayables,
  listSupplierAdvances,
  listSuppliers,
  payablesOverview,
} from "../purchasing";
import { listPendingDeliveries } from "../sales";
import { listStock } from "../stock";
import { bogotaDate, pesos } from "./period-report";

export type StandingReportError = { kind: "AdministratorOnly" };

type ReportResult<T> =
  { ok: true; report: T } | { ok: false; error: StandingReportError };

type ReportPorts = Pick<Ports, "events" | "clock">;

/** How an open Payable stands against its due date. */
export type DueGroup = DueStatus["kind"];

export type SupplierOwed = {
  supplierId: string;
  /** Its name as it is now. */
  name: string;
  /** What the Store owes it. */
  balance: Pesos;
  /** How many of its Payables are open. */
  payables: number;
  /** What it holds from Supplier Advances not yet applied. */
  advance: Pesos;
};

export type PayablesReport = {
  /** What the Store owes in all. */
  total: Pesos;
  /** Each Supplier owed something or holding an advance, most owed first. */
  suppliers: SupplierOwed[];
  /** Open Payables by due date: overdue, due soon, later, and undated, each listed. */
  due: { group: DueGroup; balance: Pesos; count: number }[];
};

/** A Layaway still being paid: within its hold, or past it. */
export type OpenLayawayState = "active" | "expired";

export type LayawayRow = {
  layawayId: string;
  /** Null once the Customer is anonymized. */
  customerName: string | null;
  state: OpenLayawayState;
  total: Pesos;
  paid: Pesos;
  balance: Pesos;
  /** The last date its prices are held, as `2027-05-16`. */
  holdUntil: string;
};

export type LayawaysReport = {
  /** Active and Expired Layaways, the hold ending (or ended) soonest first. */
  layaways: LayawayRow[];
  /** Active, then Expired, each listed. */
  states: { state: OpenLayawayState; count: number; balance: Pesos }[];
  /** What they still owe in all. */
  balance: Pesos;
};

/** How long a Pending Delivery has waited: up to 7 days, 30, 90, or longer. */
export type AgeGroup = "week" | "month" | "quarter" | "older";

export type DeliveryRow = {
  saleId: string;
  line: number;
  productId: string;
  /** Its name as it is now; null for a Product this Device does not know. */
  productName: string | null;
  quantity: number;
  /** Null without a Customer, or once the Customer is anonymized. */
  customerName: string | null;
  /** Its Sale's Device and place in that Device's receipt sequence. */
  deviceId: string;
  receiptSeq: number;
  soldAt: Date;
  /** Whole Bogota days since it was sold. */
  days: number;
};

export type DeliveriesReport = {
  /** What waits at the Store, the oldest Sale first. */
  deliveries: DeliveryRow[];
  /** How many wait in each age group, youngest first, each listed. */
  ages: { group: AgeGroup; count: number }[];
};

/** Known Stock below zero, Stock not counted yet, or known Stock. */
export type StockStatus = "negative" | "uncounted" | "counted";

export type StockRow = {
  productId: string;
  name: string;
  /** Null for an Uncounted Product. */
  quantity: number | null;
  status: StockStatus;
};

export type StockReport = {
  /** Negative Stock first, lowest first, then Uncounted, then counted, each by name. */
  products: StockRow[];
  /** How many Products stand in each status, in that order, each listed. */
  statuses: { status: StockStatus; products: number }[];
  /** The units in known Stock above zero. */
  units: number;
};

const DUE_GROUPS: readonly DueGroup[] = [
  "overdue",
  "dueSoon",
  "later",
  "undated",
];
const AGE_GROUPS: readonly { group: AgeGroup; upTo: number }[] = [
  { group: "week", upTo: 7 },
  { group: "month", upTo: 30 },
  { group: "quarter", upTo: 90 },
  { group: "older", upTo: Number.POSITIVE_INFINITY },
];
const STATUSES: readonly StockStatus[] = ["negative", "uncounted", "counted"];

function refused<T>(actor: Actor): ReportResult<T> | null {
  return actor.role === "administrator"
    ? null
    : { ok: false, error: { kind: "AdministratorOnly" } };
}

/** What the Store owes its Suppliers now, per Supplier and by due date. */
export async function payablesReport(
  ports: ReportPorts,
  actor: Actor,
): Promise<ReportResult<PayablesReport>> {
  const refusal = refused<PayablesReport>(actor);
  if (refusal) return refusal;
  const [payables, advances, suppliers] = await Promise.all([
    listPayables(ports),
    listSupplierAdvances(ports),
    listSuppliers(ports),
  ]);
  const overview = payablesOverview(payables, advances, ports.clock.now());
  const names = new Map(suppliers.map(({ id, details }) => [id, details.name]));
  return {
    ok: true,
    report: {
      total: overview.total,
      suppliers: overview.suppliers.map((owed) => ({
        supplierId: owed.supplierId,
        name: names.get(owed.supplierId) ?? "",
        balance: owed.balance,
        payables: owed.payables,
        advance: owed.advance,
      })),
      due: DUE_GROUPS.map((group) => {
        const inGroup = overview.payables.filter(
          ({ due }) => due.kind === group,
        );
        return {
          group,
          balance: pesos(
            inGroup.reduce((sum, { balance }) => sum + balance, 0),
          ),
          count: inGroup.length,
        };
      }),
    },
  };
}

/** The Layaways still being paid, Active and Expired, with their balances. */
export async function layawaysReport(
  ports: ReportPorts,
  actor: Actor,
): Promise<ReportResult<LayawaysReport>> {
  const refusal = refused<LayawaysReport>(actor);
  if (refusal) return refusal;
  const [layaways, customerNames] = await Promise.all([
    listLayaways(ports),
    namesOfCustomers(ports),
  ]);
  const now = ports.clock.now();
  const rows = layaways
    .flatMap((layaway): LayawayRow[] => {
      const state = layawayState(layaway, now);
      return state === "active" || state === "expired"
        ? [
            {
              layawayId: layaway.id,
              customerName: customerNames.get(layaway.customerId) ?? null,
              state,
              total: layaway.total,
              paid: layaway.paid,
              balance: layaway.balance,
              holdUntil: layaway.holdUntil,
            },
          ]
        : [];
    })
    .toSorted(
      (a, b) =>
        a.holdUntil.localeCompare(b.holdUntil) ||
        a.layawayId.localeCompare(b.layawayId),
    );
  const states = (["active", "expired"] as const).map((state) => {
    const inState = rows.filter((row) => row.state === state);
    return {
      state,
      count: inState.length,
      balance: pesos(inState.reduce((sum, { balance }) => sum + balance, 0)),
    };
  });
  return {
    ok: true,
    report: {
      layaways: rows,
      states,
      balance: pesos(states.reduce((sum, { balance }) => sum + balance, 0)),
    },
  };
}

/** What waits at the Store to be delivered, by how long it has waited. */
export async function pendingDeliveriesReport(
  ports: ReportPorts,
  actor: Actor,
): Promise<ReportResult<DeliveriesReport>> {
  const refusal = refused<DeliveriesReport>(actor);
  if (refusal) return refusal;
  const [deliveries, products, customerNames] = await Promise.all([
    listPendingDeliveries(ports),
    listProducts(ports),
    namesOfCustomers(ports),
  ]);
  const productNames = new Map(
    products.map(({ id, details }) => [id, details.name]),
  );
  const today = bogotaDate(ports.clock.now());
  const rows = deliveries.flatMap((delivery): DeliveryRow[] =>
    delivery.delivered
      ? []
      : [
          {
            saleId: delivery.saleId,
            line: delivery.line,
            productId: delivery.productId,
            productName: productNames.get(delivery.productId) ?? null,
            quantity: delivery.quantity,
            customerName:
              delivery.customerId === null
                ? null
                : (customerNames.get(delivery.customerId) ?? null),
            deviceId: delivery.deviceId,
            receiptSeq: delivery.receiptSeq,
            soldAt: delivery.soldAt,
            days: daysBetween(bogotaDate(delivery.soldAt), today),
          },
        ],
  );
  const groupOf = (days: number) =>
    AGE_GROUPS.find(({ upTo }) => days <= upTo)?.group ?? "older";
  return {
    ok: true,
    report: {
      deliveries: rows,
      ages: AGE_GROUPS.map(({ group }) => ({
        group,
        count: rows.filter(({ days }) => groupOf(days) === group).length,
      })),
    },
  };
}

/** Every Product's Stock, telling negative and Uncounted Stock apart. */
export async function stockReport(
  ports: ReportPorts,
  actor: Actor,
): Promise<ReportResult<StockReport>> {
  const refusal = refused<StockReport>(actor);
  if (refusal) return refusal;
  const [stock, products] = await Promise.all([
    listStock(ports),
    listProducts(ports),
  ]);
  const names = new Map(products.map(({ id, details }) => [id, details.name]));
  const rows = stock
    .map(({ productId, quantity }): StockRow => ({
      productId,
      name: names.get(productId) ?? "",
      quantity,
      status:
        quantity === null ? "uncounted" : quantity < 0 ? "negative" : "counted",
    }))
    .toSorted(
      (a, b) =>
        STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status) ||
        (a.status === "negative" ? (a.quantity ?? 0) - (b.quantity ?? 0) : 0) ||
        a.name.localeCompare(b.name, "es") ||
        a.productId.localeCompare(b.productId),
    );
  return {
    ok: true,
    report: {
      products: rows,
      statuses: STATUSES.map((status) => ({
        status,
        products: rows.filter((row) => row.status === status).length,
      })),
      units: rows.reduce(
        (sum, { quantity }) => sum + Math.max(0, quantity ?? 0),
        0,
      ),
    },
  };
}

/** Every confirmed Daily Close, the newest first, as it was confirmed. */
export async function dailyClosesReport(
  ports: ReportPorts,
  actor: Actor,
): Promise<ReportResult<DailyClose[]>> {
  const refusal = refused<DailyClose[]>(actor);
  if (refusal) return refusal;
  return { ok: true, report: (await listDailyCloses(ports)).toReversed() };
}

/** Each Customer's name, by id; anonymized ones have none. */
async function namesOfCustomers(ports: Pick<Ports, "events">) {
  const names = new Map<string, string>();
  for (const { id, details } of await listCustomers(ports))
    if (details) names.set(id, details.name);
  return names;
}

/** Whole days from one calendar date to another. */
function daysBetween(from: string, to: string) {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000,
  );
}
