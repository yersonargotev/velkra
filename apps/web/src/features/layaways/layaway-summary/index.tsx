import type { Layaway, LayawayState } from "@velkra/core/layaways";
import { formatCalendarDate, formatPesos } from "@velkra/ui/lib/format";

import { STATE_LABELS } from "./labels";

const STATE_STYLES: Record<LayawayState, string> = {
  active: "bg-ok-soft text-ok",
  expired: "bg-warn-soft text-warn",
  paidInFull: "bg-brand text-white",
  completed: "bg-sunk text-quiet",
  cancelled: "bg-bad-soft text-bad",
};

/** A Layaway's state as a badge: Activo, Vencido, Pagado, Completado, or Cancelado. */
export function LayawayStateBadge({ state }: { state: LayawayState }) {
  return (
    <span
      className={`inline-flex flex-none rounded-full px-2 text-[12px] leading-5 font-semibold ${STATE_STYLES[state]}`}
    >
      {STATE_LABELS[state]}
    </span>
  );
}

/**
 * What a Layaway holds and owes: its products, hold date, what is paid of its
 * total, and its balance. It holds prices only, never Stock.
 */
export function LayawaySummary({
  layaway,
  state,
  customerName,
  products,
}: {
  layaway: Layaway;
  state: LayawayState;
  customerName: string;
  /** The products held, as one line. */
  products: string;
}) {
  const percent =
    layaway.total > 0
      ? Math.min(100, Math.round((layaway.paid * 100) / layaway.total))
      : 0;
  return (
    <section
      aria-label="Resumen del separado"
      className="flex flex-col gap-2 rounded-2xl bg-surface p-4 shadow-[0_0_0_1px_var(--color-line)]"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <strong className="block text-[15px]">{products}</strong>
          <span className="block text-[13px] text-quiet">{customerName}</span>
        </div>
        <LayawayStateBadge state={state} />
      </div>
      {state === "cancelled" ? null : (
        <p className="text-[13px] text-quiet">
          Precio guardado hasta {formatCalendarDate(layaway.holdUntil)}
        </p>
      )}
      <progress
        aria-label="Abonado"
        max={100}
        value={percent}
        className="h-2 w-full overflow-hidden rounded-full bg-sunk [&::-moz-progress-bar]:bg-brand [&::-webkit-progress-bar]:bg-sunk [&::-webkit-progress-value]:bg-brand"
      />
      <p className="flex justify-between text-[13px]">
        <span className="text-quiet">Abonado</span>
        <span>
          {formatPesos(layaway.paid)} de {formatPesos(layaway.total)}
        </span>
      </p>
      <p className="flex items-baseline justify-between text-[15px]">
        <span className="text-quiet">Saldo</span>
        <strong className="text-[22px] font-price">
          {formatPesos(layaway.balance)}
        </strong>
      </p>
      {state === "expired" ? (
        <p className="rounded-xl bg-warn-soft px-3 py-2 text-[13px] font-medium text-warn">
          Venció el {formatCalendarDate(layaway.holdUntil)}. Sigue recibiendo
          abonos; la fecha no se reinicia.
        </p>
      ) : null}
      {state === "paidInFull" ? (
        <p className="rounded-xl bg-ok-soft px-3 py-2 text-[13px] font-medium text-ok">
          Separado pagado por completo.
        </p>
      ) : null}
      {state === "completed" ? (
        <p className="rounded-xl bg-sunk px-3 py-2 text-[13px] font-medium">
          Convertido en venta.
        </p>
      ) : null}
      {state === "cancelled" && layaway.cancelled ? (
        <p className="rounded-xl bg-bad-soft px-3 py-2 text-[13px] font-medium text-bad">
          Separado cancelado · {layaway.cancelled.reason}. Se devuelve todo lo
          abonado.
        </p>
      ) : null}
      {layaway.pendingRefund > 0 ? (
        // A Product Change to a cheaper product, two phones offline each
        // taking the last Installment, or a cancellation leaves money owed.
        <p className="rounded-xl bg-warn-soft px-3 py-2 text-[13px] font-medium text-warn">
          Reembolso pendiente: {formatPesos(layaway.pendingRefund)}.
        </p>
      ) : null}
      <p className="text-xs leading-[1.45] text-quiet">
        El separado guarda el precio; no aparta mercancía del Stock.
      </p>
    </section>
  );
}
