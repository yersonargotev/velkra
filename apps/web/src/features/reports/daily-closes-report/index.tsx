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

/** A close's day and time, as "16 dic, 19:05": two closes a day stay apart. */
const closeTick = new Intl.DateTimeFormat("es-CO", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "America/Bogota",
});

/** What a close expected, counted, and found different in cash. */
function cashCount(close: DailyClose) {
  return (
    close.counts.find(({ method }) => method === "cash") ?? {
      expected: 0,
      counted: 0,
      discrepancy: 0,
    }
  );
}

/** Whether anything a close counted, cash or a Transfer Account, differed. */
function differs(close: DailyClose) {
  return close.counts.some(({ discrepancy }) => discrepancy !== 0);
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
        <>
          <button
            type="button"
            className="text-left font-semibold text-brand underline-offset-2 hover:underline"
            onClick={() => onOpen(c.row.original.id)}
          >
            {formatBogotaDateTime(c.getValue())}
          </button>
          {c.row.original.counts.map(({ method, discrepancy }) =>
            method === "cash" || discrepancy === 0 ? null : (
              <span
                key={method.id}
                className={cn(
                  "block text-xs font-semibold",
                  discrepancy < 0 ? "text-bad" : "text-warn",
                )}
              >
                {method.name}: {discrepancyText(discrepancy)}
              </span>
            ),
          )}
        </>
      ),
    }),
    closeColumn.accessor((close) => cashCount(close).expected, {
      id: "expected",
      header: "Esperado",
      cell: (c) => formatPesos(c.getValue()),
    }),
    closeColumn.accessor((close) => cashCount(close).counted, {
      id: "counted",
      header: "Contado",
      cell: (c) => formatPesos(c.getValue()),
    }),
    closeColumn.accessor((close) => cashCount(close).discrepancy, {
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
 * Every confirmed Daily Close, the newest first, with the cash expected,
 * counted, and any Cash Discrepancy, and each Transfer Account that did not
 * match; each opens read-only.
 */
export function DailyClosesReportView({
  onOpen,
}: {
  onOpen: (closeId: string) => void;
}) {
  const result = useDailyClosesReport();
  const closes = result.data?.ok ? result.data.report : null;
  if (!closes) return null;
  const differing = closes.filter(differs);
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
                label: closeTick.format(close.confirmedAt),
                value: cashCount(close).discrepancy,
              }))}
            ariaLabel="Diferencia de efectivo por cierre"
          />
        ) : null}
        <p className="text-[13px] leading-[1.45] text-quiet">
          Esperado, contado y diferencia del efectivo. Una cuenta que no cuadró
          aparece bajo la hora del cierre.
        </p>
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
