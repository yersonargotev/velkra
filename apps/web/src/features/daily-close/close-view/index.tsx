import type {
  CloseDate,
  ClosePeriod,
  DailyClose,
  MethodTotals,
  OpenClose,
} from "@velkra/core/daily-close";
import { formatBogotaDate, formatPesos } from "@velkra/ui/lib/format";
import { cn } from "@velkra/ui/lib/utils";

import { methodName } from "../../cash/cash-movement-labels";
import { signed, SOURCE_LABELS } from "./labels";

const card =
  "flex flex-col gap-2 rounded-2xl bg-surface p-4 shadow-[0_0_0_1px_var(--color-line)]";
const cardTitle = "text-[13px] font-semibold text-quiet";
const kv = "flex items-baseline justify-between gap-3 text-[13px]";

/** A close period's Bogota dates, each with its Sales, Installments, and other movements. */
export function PeriodDates({
  dates,
  empty,
}: {
  dates: readonly CloseDate[];
  empty: string;
}) {
  if (dates.length === 0)
    return <p className="text-[13px] text-quiet">{empty}</p>;
  return (
    <ul className="flex flex-col gap-1">
      {dates.map((day) => (
        <li key={day.date} className={kv}>
          <span className="font-semibold">
            {formatBogotaDate(new Date(`${day.date}T12:00:00-05:00`))}
          </span>
          <span className="text-right text-quiet">
            {day.saleCount === 1 ? "1 venta" : `${day.saleCount} ventas`}{" "}
            {formatPesos(day.sales)}
            {day.installments
              ? ` · Abonos ${formatPesos(day.installments)}`
              : ""}
            {day.movements ? ` · Movimientos ${signed(day.movements)}` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** How a payment method's expected total adds up. */
export function Breakdown({ totals }: { totals: MethodTotals }) {
  return (
    <>
      <p className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] text-quiet">Esperado</span>
        <strong className="text-[22px] tracking-[-0.01em]">
          {formatPesos(totals.expected)}
        </strong>
      </p>
      <div className="flex flex-col gap-0.5">
        {totals.method === "cash" ? (
          <p className={kv}>
            <span className="text-quiet">Apertura</span>
            <span>{formatPesos(totals.opening)}</span>
          </p>
        ) : null}
        {totals.sources.map(({ source, amount }) => (
          <p key={source} className={kv}>
            <span className="text-quiet">{SOURCE_LABELS[source]}</span>
            <span>{signed(amount)}</span>
          </p>
        ))}
        {totals.method !== "cash" && totals.sources.length === 0 ? (
          <p className="text-[13px] text-quiet">Sin movimientos</p>
        ) : null}
      </div>
    </>
  );
}

/** What a confirmed close counted in each payment method, its discrepancies, and why. */
export function Counts({ close }: { close: DailyClose }) {
  return (
    <section aria-label="Conteo" className={card}>
      <h2 className={cardTitle}>Conteo</h2>
      {close.counts.map(({ method, expected, counted, discrepancy }) => (
        <div
          key={method === "cash" ? "cash" : method.id}
          className="flex flex-col gap-0.5"
        >
          <strong className="text-sm">{methodName(method)}</strong>
          <p className={kv}>
            <span className="text-quiet">Esperado</span>
            <span>{formatPesos(expected)}</span>
          </p>
          <p className={kv}>
            <span className="text-quiet">
              {method === "cash" ? "Contado" : "Confirmado"}
            </span>
            <span>{formatPesos(counted)}</span>
          </p>
          {discrepancy === 0 ? null : (
            <p className={cn(kv, discrepancy < 0 ? "text-bad" : "text-warn")}>
              <span>{discrepancy < 0 ? "Faltan" : "Sobran"}</span>
              <span>{formatPesos(Math.abs(discrepancy))}</span>
            </p>
          )}
        </div>
      ))}
      {close.explanation ? (
        <p className="text-[13px] text-quiet">
          Explicación: {close.explanation}
        </p>
      ) : null}
    </section>
  );
}

/**
 * What is only informative: how many Sales, the Discounts given, the
 * Layaways converted into Sales, which bring no money, and, while a close is
 * open, the Refunds still owed, which leave the Register only once paid.
 */
export function Informative({
  period,
  pendingRefunds,
}: {
  period: ClosePeriod;
  pendingRefunds?: OpenClose["pendingRefunds"];
}) {
  return (
    <section aria-label="Para tener en cuenta" className={card}>
      <h2 className={cardTitle}>Para tener en cuenta</h2>
      <p className={kv}>
        <span className="text-quiet">Ventas</span>
        <span>{period.saleCount}</span>
      </p>
      <p className={kv}>
        <span className="text-quiet">Descuentos dados</span>
        <span>{formatPesos(period.discountTotal)}</span>
      </p>
      <p className={kv}>
        <span className="text-quiet">Separados convertidos en venta</span>
        <span>
          {period.conversions.count}
          {period.conversions.count > 0
            ? ` · ${formatPesos(period.conversions.total)}`
            : ""}
        </span>
      </p>
      {period.conversions.count > 0 ? (
        <p className="text-xs leading-[1.45] text-quiet">
          Los pagaron sus abonos: no suman dinero a este cierre.
        </p>
      ) : null}
      {pendingRefunds ? (
        <>
          <p className={kv}>
            <span className="text-quiet">Reembolsos pendientes</span>
            <span>
              {pendingRefunds.count}
              {pendingRefunds.count > 0
                ? ` · ${formatPesos(pendingRefunds.total)}`
                : ""}
            </span>
          </p>
          {pendingRefunds.count > 0 ? (
            <p className="text-xs leading-[1.45] text-quiet">
              Aún no salen de la caja: entran al cierre cuando se pagan.
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
