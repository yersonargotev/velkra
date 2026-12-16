/**
 * The Daily Close: on the Register Device, a User reconciles everything the
 * Register received since the previous close, possibly over several days.
 * Each record that moves money through the Register (Sales, Installments,
 * Refunds paid, Expenses, the Administrator's Cash Movements, their voids and
 * reversals, and Supplier Payments from the Register) belongs to exactly one close, as does each
 * Layaway converted into a Sale, which moves none and is only informational:
 * the first confirmed after it reached the Register Device. A
 * confirmed close never changes; a record that syncs after it lands in the
 * next one, marked with its original date.
 */
import { listRevokedDevices, registerDevice } from "../access";
import {
  appendCashMovementReversal,
  CASH_MOVEMENT_KINDS,
  type CashMovementKind,
  isPaymentMethod,
  isRecord,
  listCashMovements,
  listExpenses,
  listTransferAccounts,
  type Named,
  type PaymentMethod,
} from "../cash";
import type { Actor, BusinessEvent, Ports } from "../events";
import { listLayaways } from "../layaways";
import { isPesos } from "../money";
import { openingState } from "../opening-state";
import { listSupplierPayments } from "../purchasing";
import { listRefundPayments, listSales, refundPending } from "../sales";

const DAILY_CLOSE_CONFIRMED = "DailyCloseConfirmed";

/**
 * Where a record's money comes from: Sales, Installments on Layaways,
 * Refunds handed back, Expenses, Supplier Payments, another kind of Cash
 * Movement, or the reversal of an Expense or Cash Movement an earlier close
 * covered, which gives its money back. A Layaway
 * converted into a Sale is listed as `conversions`, with no money: its
 * Installments brought it.
 */
export type RegisterSource =
  | "sales"
  | "installments"
  | "refunds"
  | "expenses"
  | "supplierPayments"
  | CashMovementKind
  | "reversals"
  | "conversions";

/** The order sources are listed in, per payment method. */
const REGISTER_SOURCES: readonly RegisterSource[] = [
  "sales",
  "installments",
  "refunds",
  "expenses",
  "supplierPayments",
  ...CASH_MOVEMENT_KINDS,
  "reversals",
];

/** One record's money through the Register, in or out of each payment method. */
export type RegisterEntry = {
  /** The record's Business Event. */
  id: string;
  source: RegisterSource;
  recordedAt: Date;
  /** The record's date in America/Bogota, as `2026-12-15`. */
  date: string;
  /** Money entering the Register is positive; money leaving it, negative. */
  amounts: { method: "cash" | Named; amount: number }[];
};

/** What one payment method should hold at the close. */
export type MethodTotals = {
  method: "cash" | Named;
  /** The Opening Cash for cash; zero for a Transfer Account. */
  opening: number;
  /** The net of each source with money in this method, in `REGISTER_SOURCES` order. */
  sources: { source: RegisterSource; amount: number }[];
  /** The opening plus every source. */
  expected: number;
};

/** One Bogota date of a close period. */
export type CloseDate = {
  /** As `2026-12-15`. */
  date: string;
  saleCount: number;
  /** What that date's Sales add up to. */
  sales: number;
  /** What that date's Installments add up to. */
  installments: number;
  /** The net of that date's Expenses and Cash Movements, all payment methods. */
  movements: number;
};

/** The records a close covers and what they should leave in the Register. */
export type ClosePeriod = {
  /** When the previous close was confirmed; null before the first close. */
  since: Date | null;
  openingCash: number;
  entries: RegisterEntry[];
  /** Cash first, then each Transfer Account. */
  methods: MethodTotals[];
  /** Oldest first. */
  dates: CloseDate[];
  /** Records made before the previous close that reached this Device after it. */
  lateEntries: RegisterEntry[];
  /** Sales paid at the Register, not those converted from Layaways. */
  saleCount: number;
  /** What those Sales gave below Reference Prices. */
  discountTotal: number;
  /** Layaways converted into Sales: how many, and what they add up to. */
  conversions: { count: number; total: number };
};

/** What was counted or confirmed in one payment method, against what was expected. */
export type MethodCount = {
  method: "cash" | Named;
  expected: number;
  counted: number;
  /** Counted minus expected: negative for a shortage, positive for a surplus. */
  discrepancy: number;
};

export type DailyClose = ClosePeriod & {
  id: string;
  confirmedAt: Date;
  confirmedBy: string;
  deviceId: string;
  /** Cash first, then each Transfer Account the period showed. */
  counts: MethodCount[];
  /** Why the counts differ from what was expected; null when nothing differs. */
  explanation: string | null;
};

/**
 * What is open for the next close: everything no confirmed close covers yet,
 * and the Refunds still owed, which are only informational until paid.
 */
export type OpenClose = ClosePeriod & {
  lastClose: DailyClose | null;
  pendingRefunds: { count: number; total: number };
};

/**
 * A Device not revoked, with when it made the latest record this Device holds:
 * one that has not synced in a while may hold records that will land in a
 * later close.
 */
export type DeviceLastRecord = { deviceId: string; lastRecordAt: Date };

export type ConfirmDailyCloseInput = {
  /** The records the closer saw, as `openDailyClose` listed them. */
  entryIds: readonly string[];
  /**
   * The cash counted, and the amount confirmed in each Transfer Account the
   * period shows: its expected total when it matches.
   */
  counted: readonly { method: PaymentMethod; amount: number }[];
  /** Required only when a count differs from what was expected. */
  explanation: string;
};

export type ConfirmDailyCloseError =
  /** The Administrator has not designated a Register Device yet. */
  | { kind: "NoRegisterDevice" }
  /** Only the Register Device confirms Daily Closes. */
  | { kind: "NotRegisterDevice"; registerPrefix: string }
  /** Another close covered a record the closer saw; look again. */
  | { kind: "CloseChanged" }
  /** The cash or a Transfer Account the period shows was not counted. */
  | { kind: "CountMissing" }
  | { kind: "CountNotPesos" }
  | { kind: "ExplanationMissing" };

export type ReverseCashMovementError =
  /** Only the Administrator reverses a closed Cash Movement. */
  | { kind: "AdministratorOnly" }
  | { kind: "CashMovementNotFound" }
  /** Before its close, the User who recorded it voids it instead. */
  | { kind: "NotClosedYet" }
  /** A voided one moves no money to give back. */
  | { kind: "AlreadyVoided" }
  | { kind: "AlreadyReversed" }
  | { kind: "ReasonMissing" };

export type ConfirmDailyCloseResult =
  | { ok: true; dailyClose: DailyClose }
  | { ok: false; error: ConfirmDailyCloseError };

type StoredCount = {
  method: PaymentMethod;
  expected: number;
  counted: number;
};

type DailyCloseConfirmed = {
  entryIds: string[];
  openingCash: number;
  counts: StoredCount[];
  explanation: string | null;
};

const bogotaDate = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "America/Bogota",
});

/** A time's date in America/Bogota, as `2026-12-15`. */
function dateOf(time: Date) {
  return bogotaDate.format(time);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whole Bogota days from `since` to `now`: 0 on the same date, 1 the next
 * day, and so on.
 */
function bogotaDaysBetween(since: Date, now: Date) {
  return Math.round((bogotaDay(now) - bogotaDay(since)) / DAY_MS);
}

/** The start of a time's Bogota date, as if it were UTC, to count whole days. */
function bogotaDay(time: Date) {
  return Date.parse(`${dateOf(time)}T00:00:00Z`);
}

/**
 * Days since the last close was confirmed, or, before the first close, since
 * the oldest record waiting for one; null when there is nothing to close and
 * no close yet. Closing late never blocks a Sale: this only warns.
 */
export function daysSinceLastClose(open: OpenClose, now: Date) {
  const since = open.lastClose?.confirmedAt ?? open.entries[0]?.recordedAt;
  return since ? bogotaDaysBetween(since, now) : null;
}

function key(method: "cash" | PaymentMethod | Named) {
  if (method === "cash") return "cash";
  return "transferAccountId" in method ? method.transferAccountId : method.id;
}

/** Every record that moves money through the Register, oldest first. */
async function registerEntries(ports: Pick<Ports, "events">) {
  const [sales, layaways, refunds, expenses, movements, supplierPayments] =
    await Promise.all([
      listSales(ports),
      listLayaways(ports),
      listRefundPayments(ports),
      listExpenses(ports),
      listCashMovements(ports),
      listSupplierPayments(ports),
    ]);
  const entries: (RegisterEntry & {
    sale?: (typeof sales)[number];
    conversion?: (typeof sales)[number];
  })[] = [];
  const entry = (
    id: string,
    source: RegisterSource,
    recordedAt: Date,
    amounts: RegisterEntry["amounts"],
  ) => ({ id, source, recordedAt, date: dateOf(recordedAt), amounts });
  for (const sale of sales)
    entries.push(
      sale.layawayId === null
        ? {
            ...entry(
              sale.id,
              "sales",
              sale.recordedAt,
              sale.payments.map(({ method, amount }) => ({ method, amount })),
            ),
            // A Product Change's Sale brings only its difference: it adds
            // no Sale to the count and no Discount of its own.
            ...(sale.changeOf ? {} : { sale }),
          }
        : // Its Installments brought the money; the close only lists it.
          {
            ...entry(sale.id, "conversions", sale.recordedAt, []),
            conversion: sale,
          },
    );
  for (const installment of layaways.flatMap((l) => l.installments))
    entries.push(
      entry(
        installment.id,
        "installments",
        installment.recordedAt,
        installment.payments.map(({ method, amount }) => ({ method, amount })),
      ),
    );
  // A Refund leaves the Register only once it is paid.
  for (const refund of refunds)
    entries.push(
      entry(refund.id, "refunds", refund.recordedAt, [
        { method: refund.method, amount: 0 - refund.amount },
      ]),
    );
  for (const expense of expenses) {
    const { paidWith: method, amount } = expense;
    entries.push(
      entry(expense.id, "expenses", expense.recordedAt, [
        { method, amount: 0 - amount },
      ]),
    );
    // A void gives the money back to the method it left.
    if (expense.voided)
      entries.push(
        entry(expense.voided.id, "expenses", expense.voided.voidedAt, [
          { method, amount },
        ]),
      );
    // So does a reversal, in the close after the one that covered it.
    if (expense.reversed)
      entries.push(
        entry(expense.reversed.id, "reversals", expense.reversed.at, [
          { method, amount },
        ]),
      );
  }
  for (const movement of movements) {
    const { from, to, amount, kind } = movement;
    const amounts = [
      ...(from ? [{ method: from, amount: 0 - amount }] : []),
      ...(to ? [{ method: to, amount }] : []),
    ];
    entries.push(entry(movement.id, kind, movement.recordedAt, amounts));
    if (movement.voided)
      entries.push(
        entry(
          movement.voided.id,
          kind,
          movement.voided.at,
          amounts.map(({ method, amount: moved }) => ({
            method,
            amount: -moved,
          })),
        ),
      );
    if (movement.reversed)
      entries.push(
        entry(
          movement.reversed.id,
          "reversals",
          movement.reversed.at,
          amounts.map(({ method, amount: moved }) => ({
            method,
            amount: -moved,
          })),
        ),
      );
  }
  // A payment outside the Register stays out of its close.
  for (const payment of supplierPayments)
    if (payment.source.kind === "register")
      entries.push(
        entry(payment.id, "supplierPayments", payment.recordedAt, [
          { method: payment.source.method, amount: 0 - payment.amount },
        ]),
      );
  return {
    entries: entries.toSorted(
      (a, b) =>
        a.recordedAt.getTime() - b.recordedAt.getTime() ||
        a.id.localeCompare(b.id),
    ),
    pendingRefunds: pendingRefunds(sales, layaways),
  };
}

/** The Refunds Sale Reversals and Layaways still owe: how many, and how much. */
function pendingRefunds(
  sales: Awaited<ReturnType<typeof listSales>>,
  layaways: Awaited<ReturnType<typeof listLayaways>>,
) {
  const owed = [
    ...sales
      .flatMap((sale) => sale.reversals)
      .filter(refundPending)
      .map((reversal) => reversal.refund),
    ...layaways
      .map((layaway) => layaway.pendingRefund)
      .filter((amount) => amount > 0),
  ];
  return {
    count: owed.length,
    total: owed.reduce((sum, amount) => sum + amount, 0),
  };
}

type Entries = Awaited<ReturnType<typeof registerEntries>>["entries"];

/** An entry without the Sale it carries for counting. */
function asEntry({
  id,
  source,
  recordedAt,
  date,
  amounts,
}: Entries[number]): RegisterEntry {
  return { id, source, recordedAt, date, amounts };
}

/**
 * What `entries` should leave in each payment method: cash, each active
 * Transfer Account, and any other one the entries moved money through.
 */
function period(
  entries: Entries,
  accounts: Named[],
  since: Date | null,
  openingCash: number,
): ClosePeriod {
  const methods = new Map<string, MethodTotals>();
  const totalsOf = (method: "cash" | Named) => {
    const id = key(method);
    let totals = methods.get(id);
    if (!totals) {
      totals = {
        method,
        opening: method === "cash" ? openingCash : 0,
        sources: [],
        expected: 0,
      };
      methods.set(id, totals);
    }
    return totals;
  };
  totalsOf("cash");
  for (const account of accounts) totalsOf(account);

  const dates = new Map<string, CloseDate>();
  let saleCount = 0;
  let discountTotal = 0;
  const conversions = { count: 0, total: 0 };
  for (const { source, amounts, date, sale, conversion } of entries) {
    const day = dates.get(date) ?? {
      date,
      saleCount: 0,
      sales: 0,
      installments: 0,
      movements: 0,
    };
    dates.set(date, day);
    for (const { method, amount } of amounts) {
      const totals = totalsOf(method);
      const line = totals.sources.find((s) => s.source === source);
      if (line) line.amount += amount;
      else totals.sources.push({ source, amount });
      if (source === "sales") day.sales += amount;
      else if (source === "installments") day.installments += amount;
      else day.movements += amount;
    }
    if (sale) {
      day.saleCount += 1;
      saleCount += 1;
      for (const line of sale.lines)
        discountTotal +=
          Math.max(0, line.referencePrice - line.unitPrice) * line.quantity;
    }
    if (conversion) {
      conversions.count += 1;
      conversions.total += conversion.total;
    }
  }
  for (const totals of methods.values()) {
    totals.sources = totals.sources
      .filter(({ amount }) => amount !== 0)
      .toSorted(
        (a, b) =>
          REGISTER_SOURCES.indexOf(a.source) -
          REGISTER_SOURCES.indexOf(b.source),
      );
    totals.expected =
      totals.opening + totals.sources.reduce((sum, s) => sum + s.amount, 0);
  }
  return {
    since,
    openingCash,
    entries: entries.map(asEntry),
    methods: [...methods.values()],
    dates: [...dates.values()].toSorted((a, b) => a.date.localeCompare(b.date)),
    lateEntries: since
      ? entries.filter((entry) => entry.recordedAt < since).map(asEntry)
      : [],
    saleCount,
    discountTotal,
    conversions,
  };
}

/** The Store's whole history of closes, and what remains open after them. */
async function history(ports: Pick<Ports, "events">) {
  const [events, { entries, pendingRefunds: owed }, accounts, opening] =
    await Promise.all([
      ports.events.ofType(DAILY_CLOSE_CONFIRMED),
      registerEntries(ports),
      listTransferAccounts(ports),
      openingState(ports),
    ]);
  const accountsById = new Map(accounts.map((a) => [a.id, a]));
  const active = accounts
    .filter((account) => account.active)
    .map(({ id, name }) => ({ id, name }));
  const named = (method: PaymentMethod, eventId: string): "cash" | Named => {
    if (method === "cash") return "cash";
    const account = accountsById.get(method.transferAccountId);
    if (!account)
      throw new Error(`Daily Close ${eventId} names an unknown account.`);
    return { id: account.id, name: account.name };
  };

  const covered = new Set<string>();
  const closes: DailyClose[] = [];
  for (const event of events) {
    const payload = dailyCloseConfirmed(event);
    // Two Register Devices, before one learns of the other's designation, may
    // both cover a record. Each close keeps showing what it counted; the
    // record only leaves the open period.
    const ids = new Set(payload.entryIds);
    for (const id of ids) covered.add(id);
    const since = closes.at(-1)?.confirmedAt ?? null;
    const counts = payload.counts.map(({ method, expected, counted }) => ({
      method: named(method, event.id),
      expected,
      counted,
      discrepancy: counted - expected,
    }));
    // The methods the closer counted are those the close shows, even an
    // account deactivated since.
    const shown = counts.flatMap(({ method }) =>
      method === "cash" ? [] : [method],
    );
    closes.push({
      ...period(
        entries.filter((entry) => ids.has(entry.id)),
        shown,
        since,
        payload.openingCash,
      ),
      id: event.id,
      confirmedAt: event.deviceTime,
      confirmedBy: event.userId,
      deviceId: event.deviceId,
      counts,
      explanation: payload.explanation,
    });
  }
  const lastClose = closes.at(-1) ?? null;
  const open = {
    ...period(
      entries.filter((entry) => !covered.has(entry.id)),
      active,
      lastClose?.confirmedAt ?? null,
      openingCashAfter(lastClose, opening?.openingCash ?? 0),
    ),
    lastClose,
    pendingRefunds: owed,
  };
  return { closes, open };
}

/**
 * The cash a close counted, which opens the next period. Before the first
 * close, it is the Opening State's cash: zero until she confirms it.
 */
function openingCashAfter(close: DailyClose | null, openingCash: number) {
  if (!close) return openingCash;
  const counted = close.counts.find(({ method }) => method === "cash");
  return counted?.counted ?? 0;
}

/**
 * The Administrator reverses an Expense or a Cash Movement a confirmed Daily
 * Close covered, with a reason. That close never changes: the reversal gives
 * the money back to the method it moved, in the next close, as Reversiones.
 */
export async function reverseCashMovement(
  ports: Ports,
  actor: Actor,
  input: { cashMovementId: string; reason: string },
): Promise<{ ok: true } | { ok: false; error: ReverseCashMovementError }> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const [expenses, movements, { closes }] = await Promise.all([
    listExpenses(ports),
    listCashMovements(ports),
    history(ports),
  ]);
  const record =
    expenses.find(({ id }) => id === input.cashMovementId) ??
    movements.find(({ id }) => id === input.cashMovementId);
  if (!record) return { ok: false, error: { kind: "CashMovementNotFound" } };
  const closed = closes.some((close) =>
    close.entries.some(({ id }) => id === record.id),
  );
  if (!closed) return { ok: false, error: { kind: "NotClosedYet" } };
  if (record.voided) return { ok: false, error: { kind: "AlreadyVoided" } };
  if (record.reversed) return { ok: false, error: { kind: "AlreadyReversed" } };
  const reason = input.reason.trim();
  if (!reason) return { ok: false, error: { kind: "ReasonMissing" } };
  await appendCashMovementReversal(ports, actor, {
    recordId: record.id,
    reason,
  });
  return { ok: true };
}

/** Every confirmed Daily Close, oldest first. None of them ever changes. */
export async function listDailyCloses(
  ports: Pick<Ports, "events">,
): Promise<DailyClose[]> {
  return (await history(ports)).closes;
}

/**
 * The period the next Daily Close covers: every record no confirmed close
 * covers yet, late ones included, with the Opening Cash, what each payment
 * method should hold, and the last close.
 */
export async function openDailyClose(
  ports: Pick<Ports, "events">,
): Promise<OpenClose> {
  return (await history(ports)).open;
}

/**
 * Each Device not revoked, with its latest record here. It reads every
 * Business Event, so only the close's own screen asks for it.
 */
export async function listDeviceLastRecords(
  ports: Pick<Ports, "events">,
): Promise<DeviceLastRecord[]> {
  const [all, revoked] = await Promise.all([
    ports.events.all(),
    listRevokedDevices(ports),
  ]);
  const gone = new Set(revoked.map(({ deviceId }) => deviceId));
  const latest = new Map<string, Date>();
  for (const event of all)
    if (!gone.has(event.deviceId)) latest.set(event.deviceId, event.deviceTime);
  return [...latest].map(([deviceId, lastRecordAt]) => ({
    deviceId,
    lastRecordAt,
  }));
}

/**
 * Confirms the Daily Close on the Register Device: it covers the records the
 * closer saw, with the cash counted and each Transfer Account confirmed. Any
 * difference needs an explanation. Any User may confirm it there.
 */
export async function confirmDailyClose(
  ports: Ports,
  actor: Actor,
  input: ConfirmDailyCloseInput,
): Promise<ConfirmDailyCloseResult> {
  const register = await registerDevice(ports);
  if (!register) return { ok: false, error: { kind: "NoRegisterDevice" } };
  if (register.deviceId !== actor.deviceId)
    return {
      ok: false,
      error: {
        kind: "NotRegisterDevice",
        registerPrefix: register.receiptPrefix,
      },
    };
  const { open } = await history(ports);
  const openIds = new Set(open.entries.map(({ id }) => id));
  if (input.entryIds.some((id) => !openIds.has(id)))
    return { ok: false, error: { kind: "CloseChanged" } };
  // What arrived after the closer looked waits for the next close.
  const seen = new Set(input.entryIds);
  const closing = period(
    open.entries.filter(({ id }) => seen.has(id)),
    open.methods.flatMap(({ method }) => (method === "cash" ? [] : [method])),
    open.since,
    open.openingCash,
  );

  const counts: StoredCount[] = [];
  for (const { method, expected } of closing.methods) {
    const count = input.counted.find(
      (candidate) =>
        isPaymentMethod(candidate.method) &&
        key(candidate.method) === key(method),
    );
    if (!count) return { ok: false, error: { kind: "CountMissing" } };
    if (!isPesos(count.amount) || (method === "cash" && count.amount < 0))
      return { ok: false, error: { kind: "CountNotPesos" } };
    counts.push({
      method: method === "cash" ? "cash" : { transferAccountId: method.id },
      expected,
      counted: count.amount,
    });
  }
  const differs = counts.some(({ expected, counted }) => expected !== counted);
  const explanation = input.explanation.trim();
  if (differs && !explanation)
    return { ok: false, error: { kind: "ExplanationMissing" } };

  const payload: DailyCloseConfirmed = {
    entryIds: closing.entries.map(({ id }) => id),
    openingCash: closing.openingCash,
    counts,
    explanation: differs ? explanation : null,
  };
  const event = await ports.events.append({
    id: ports.ids.next(),
    type: DAILY_CLOSE_CONFIRMED,
    domain: "daily-close",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: ports.clock.now(),
    authorization: null,
  });
  const confirmed = (await history(ports)).closes.find(
    (close) => close.id === event.id,
  );
  if (!confirmed) throw new Error("The Daily Close was not stored.");
  return { ok: true, dailyClose: confirmed };
}

function isCount(value: unknown): value is StoredCount {
  return (
    isRecord(value) &&
    isPaymentMethod(value.method) &&
    Number.isSafeInteger(value.expected) &&
    Number.isSafeInteger(value.counted)
  );
}

function dailyCloseConfirmed(event: BusinessEvent): DailyCloseConfirmed {
  const { payload } = event;
  // Payloads arrive through sync from other Devices, so they are checked.
  if (
    isRecord(payload) &&
    Array.isArray(payload.entryIds) &&
    payload.entryIds.every((id) => typeof id === "string") &&
    isPesos(payload.openingCash) &&
    Array.isArray(payload.counts) &&
    payload.counts.every(isCount) &&
    (payload.explanation === null || typeof payload.explanation === "string")
  )
    return {
      entryIds: payload.entryIds,
      openingCash: payload.openingCash,
      counts: payload.counts,
      explanation: payload.explanation,
    };
  throw new Error(`Business Event ${event.id} is not a valid Daily Close.`);
}
