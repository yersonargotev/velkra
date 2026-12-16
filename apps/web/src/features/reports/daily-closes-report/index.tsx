import type { DailyClose } from "@velkra/core/daily-close";
import { Icon } from "@velkra/ui/components/icon";
import {
  formatBogotaDate,
  formatBogotaDateTime,
  formatPesos,
} from "@velkra/ui/lib/format";
import { cn } from "@velkra/ui/lib/utils";

import { useDailyClosesReport } from "../../../adapters/reports";
import { PastDailyClose } from "../../daily-close/past-daily-close";
import { ColumnBars } from "../report-parts/charts";
import { columnHelper } from "../report-parts/columns";
import { ReportTable } from "../report-parts/report-table";
import { Stat } from "../report-parts/stat";
import { sectionTitle } from "../report-parts/styles";

/** The most closes the chart shows: the latest ones. */
const CHART_MAX = 30;

const shortDate = new Intl.DateTimeFormat("es-CO", {
  day: "numeric",
  month: "short",
  timeZone: "America/Bogota",
});

/** A close's figures summed over cash and every Transfer Account. */
function totals(close: DailyClose) {
  return close.counts.reduce(
    (sum, count) => ({
      expected: sum.expected + count.expected,
      counted: sum.counted + count.counted,
      discrepancy: sum.discrepancy + count.discrepancy,
    }),
    { expected: 0, counted: 0, discrepancy: 0 },
  );
}

/** A discrepancy as "$ 0", "− $ 50.000", or "+ $ 20.000". */
function discrepancyText(amount: number) {
  if (amount === 0) return formatPesos(0);
  return amount < 0 ? `− ${formatPesos(-amount)}` : `+ ${formatPesos(amount)}`;
}

const closeColumn = columnHelper<DailyClose>();
function closeColumns(onOpen: (closeId: string) => void) {
  return closeColumn.columns([
    closeColumn.accessor("confirmedAt", {
      header: "Cierre",
      cell: (c) => (
        <button
          type="button"
          className="text-left font-semibold text-brand underline-offset-2 hover:underline"
          onClick={() => onOpen(c.row.original.id)}
        >
          {formatBogotaDateTime(c.getValue())}
        </button>
      ),
    }),
    closeColumn.accessor((close) => totals(close).expected, {
      id: "expected",
      header: "Esperado",
      cell: (c) => formatPesos(c.getValue()),
    }),
    closeColumn.accessor((close) => totals(close).counted, {
      id: "counted",
      header: "Contado",
      cell: (c) => formatPesos(c.getValue()),
    }),
    closeColumn.accessor((close) => totals(close).discrepancy, {
      id: "discrepancy",
      header: "Diferencia",
      cell: (c) => (
        <span
          className={cn(
            c.getValue() < 0 && "font-semibold text-bad",
            c.getValue() > 0 && "font-semibold text-warn",
          )}
        >
          {discrepancyText(c.getValue())}
        </span>
      ),
    }),
  ]);
}

/**
 * Every confirmed Daily Close, the newest first, with what was expected,
 * what was counted, and the difference; each opens read-only.
 */
export function DailyClosesReportView({
  onOpen,
}: {
  onOpen: (closeId: string) => void;
}) {
  const result = useDailyClosesReport();
  const closes = result.data?.ok ? result.data.report : null;
  if (!closes) return null;
  const differing = closes.filter((close) => totals(close).discrepancy !== 0);
  return (
    <>
      <dl className="grid grid-cols-2 gap-2">
        <Stat label="Cierres" value={String(closes.length)} />
        <Stat label="Con diferencia" value={String(differing.length)} />
      </dl>

      <section aria-labelledby="closes-title" className="flex flex-col gap-3">
        <h2 id="closes-title" className={sectionTitle}>
          Cierres pasados
        </h2>
        {closes.length > 0 ? (
          <ColumnBars
            bars={closes
              .slice(0, CHART_MAX)
              .toReversed()
              .map((close) => ({
                label: shortDate.format(close.confirmedAt),
                value: totals(close).discrepancy,
              }))}
            ariaLabel="Diferencia por cierre"
          />
        ) : null}
        <ReportTable
          label="Cierres pasados"
          columns={closeColumns(onOpen)}
          rows={closes}
          empty="Aún no hay cierres confirmados."
        />
      </section>
    </>
  );
}

/** One past Daily Close, read-only, opened from the report. */
export function PastDailyCloseReport({
  closeId,
  onBack,
}: {
  closeId: string;
  onBack: () => void;
}) {
  const result = useDailyClosesReport();
  const closes = result.data?.ok ? result.data.report : null;
  const close = closes?.find(({ id }) => id === closeId) ?? null;
  return (
    <div className="flex min-h-svh flex-col">
      <header className="grid grid-cols-[44px_1fr_44px] items-center px-2 pt-0.5 pb-2">
        <button
          type="button"
          aria-label="Volver"
          className="inline-flex size-11 items-center justify-center rounded-xl text-ink"
          onClick={onBack}
        >
          <Icon name="back" />
        </button>
        <div className="text-center">
          <h1 className="text-base font-bold">
            {close
              ? `Cierre del ${formatBogotaDate(close.confirmedAt)}`
              : "Cierre"}
          </h1>
          <p className="text-xs text-quiet">Solo lectura</p>
        </div>
      </header>
      <div className="flex flex-1 flex-col px-4 pt-1 pb-8">
        {close ? (
          <PastDailyClose close={close} />
        ) : closes ? (
          <p className="px-3 py-5 text-center text-[13px] text-quiet">
            Ese cierre no está en este teléfono.
          </p>
        ) : null}
      </div>
    </div>
  );
}
