import type { DailyClose } from "@velkra/core/daily-close";
import { Icon } from "@velkra/ui/components/icon";
import { formatBogotaDateTime } from "@velkra/ui/lib/format";

import { useUserName } from "../../../adapters/users-collection";
import { methodName } from "../../cash/cash-movement-labels";
import {
  Breakdown,
  Counts,
  Informative,
  PeriodDates,
} from "../confirm-daily-close";
import { signed, SOURCE_LABELS } from "../confirm-daily-close/labels";

const card =
  "flex flex-col gap-2 rounded-2xl bg-surface p-4 shadow-[0_0_0_1px_var(--color-line)]";
const cardTitle = "text-[13px] font-semibold text-quiet";

/**
 * A confirmed Daily Close, read-only, as it was confirmed: the period it
 * covered by Bogota date, what each payment method should have held, what
 * was counted with any Cash Discrepancy and its explanation, and what was
 * only informative. It never changes.
 */
export function PastDailyClose({ close }: { close: DailyClose }) {
  const userName = useUserName();
  return (
    <div className="flex flex-col gap-3">
      <p
        role="note"
        className="flex gap-2 rounded-xl bg-sunk px-3.5 py-2.5 text-[13px] leading-[1.45] text-ink"
      >
        <span className="flex-none pt-px">
          <Icon name="lock" size={18} />
        </span>
        <span>
          Confirmado el {formatBogotaDateTime(close.confirmedAt)} por{" "}
          {userName(close.confirmedBy)}. Ya no cambia.
        </span>
      </p>
      <section aria-label="Período" className={card}>
        <h2 className={cardTitle}>
          {close.since
            ? `Período desde el cierre del ${formatBogotaDateTime(close.since)}`
            : "Período · primer cierre"}
        </h2>
        <PeriodDates
          dates={close.dates}
          empty="Nada registrado en este cierre."
        />
      </section>
      {close.lateEntries.length > 0 ? (
        <section aria-label="Llegaron tarde" className={card}>
          <h2 className={cardTitle}>
            {close.lateEntries.length === 1
              ? "1 registro llegó después del cierre anterior"
              : `${close.lateEntries.length} registros llegaron después del cierre anterior`}
          </h2>
          <ul className="flex flex-col text-[13px]">
            {close.lateEntries.map((entry) => (
              <li key={entry.id}>
                {SOURCE_LABELS[entry.source]} ·{" "}
                {formatBogotaDateTime(entry.recordedAt)} ·{" "}
                {signed(entry.amounts.reduce((sum, a) => sum + a.amount, 0))}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {close.methods.map((totals) => (
        <section
          key={totals.method === "cash" ? "cash" : totals.method.id}
          aria-label={methodName(totals.method)}
          className={card}
        >
          <h2 className={cardTitle}>{methodName(totals.method)}</h2>
          <Breakdown totals={totals} />
        </section>
      ))}
      <Counts close={close} />
      <Informative period={close} />
    </div>
  );
}
