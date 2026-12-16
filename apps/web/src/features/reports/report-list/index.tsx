import { Icon } from "@velkra/ui/components/icon";

import { DailyClosesReportView } from "../daily-closes-report";
import { DeliveriesReportView } from "../deliveries-report";
import { LayawaysReportView } from "../layaways-report";
import { PayablesReportView } from "../payables-report";
import { PeriodReport } from "../period-report";
import { StockReportView } from "../stock-report";

/** The closed list of reports, by the name each takes in the address. */
const REPORTS = [
  {
    kind: "ventas",
    label: "Ventas y margen",
    about: "Ventas, margen, gastos y movimientos",
  },
  {
    kind: "por-pagar",
    label: "Por pagar",
    about: "Lo que se debe a los proveedores",
  },
  {
    kind: "separados",
    label: "Separados",
    about: "Activos y vencidos, con su saldo",
  },
  {
    kind: "entregas",
    label: "Entregas pendientes",
    about: "Lo que espera en la tienda, por antigüedad",
  },
  {
    kind: "stock",
    label: "Stock",
    about: "Sin contar y negativo incluidos",
  },
  {
    kind: "cierres",
    label: "Cierres pasados",
    about: "Cada cierre confirmado, con sus diferencias",
  },
] as const;

type ReportKind = (typeof REPORTS)[number]["kind"];

function isReportKind(value: unknown): value is ReportKind {
  return REPORTS.some(({ kind }) => kind === value);
}

const labelClass = "mb-1.5 block text-[13px] font-semibold";
const inputClass =
  "min-h-[46px] w-full rounded-[10px] bg-surface px-3 text-[15px] shadow-[0_0_0_1px_var(--color-line)] outline-0";

/**
 * The Administrator's `Reportes`: one report of the closed list at a time,
 * each as charts and tables that fit a phone, from this Device's events, so
 * offline too.
 */
export function Reports({
  report,
  onReport,
  onBack,
  onOpenClose,
}: {
  /** The report's name in the address; Sales and margin when it names none of them. */
  report: string | undefined;
  onReport: (report: string) => void;
  onBack: () => void;
  onOpenClose: (closeId: string) => void;
}) {
  const chosen = REPORTS.find(({ kind }) => kind === report) ?? REPORTS[0];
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
          <h1 className="text-base font-bold">Reportes</h1>
          <p className="text-xs text-quiet">{chosen.about}</p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-6 px-4 pt-1 pb-8">
        <label className="block">
          <span className={labelClass}>Reporte</span>
          <select
            className={inputClass}
            value={chosen.kind}
            onChange={(event) => {
              if (isReportKind(event.target.value))
                onReport(event.target.value);
            }}
          >
            {REPORTS.map(({ kind, label }) => (
              <option key={kind} value={kind}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {chosen.kind === "ventas" ? (
          <PeriodReport />
        ) : chosen.kind === "por-pagar" ? (
          <PayablesReportView />
        ) : chosen.kind === "separados" ? (
          <LayawaysReportView />
        ) : chosen.kind === "entregas" ? (
          <DeliveriesReportView />
        ) : chosen.kind === "stock" ? (
          <StockReportView />
        ) : (
          <DailyClosesReportView onOpen={onOpenClose} />
        )}
      </div>
    </div>
  );
}
