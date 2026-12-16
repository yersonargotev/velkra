import type { LayawayRow, OpenLayawayState } from "@velkra/core/reports";
import { formatCalendarDate, formatPesos } from "@velkra/ui/lib/format";

import { useLayawaysReport } from "../../../adapters/reports";
import { ColumnBars } from "../report-parts/charts";
import { columnHelper } from "../report-parts/columns";
import { ReportTable } from "../report-parts/report-table";
import { Stat } from "../report-parts/stat";
import { sectionTitle } from "../report-parts/styles";

const STATE_LABELS: Record<OpenLayawayState, string> = {
  active: "Activos",
  expired: "Vencidos",
};

const layawayColumn = columnHelper<LayawayRow>();
const layawayColumns = layawayColumn.columns([
  layawayColumn.accessor("customerName", {
    header: "Cliente",
    cell: (c) => {
      const { state, holdUntil } = c.row.original;
      return (
        <>
          {c.getValue() ?? "Cliente anonimizado"}
          <span
            className={
              state === "expired"
                ? "block text-xs text-bad"
                : "block text-xs text-quiet"
            }
          >
            {state === "expired" ? "Vencido" : "Activo"} · hasta{" "}
            {formatCalendarDate(holdUntil)}
          </span>
        </>
      );
    },
  }),
  layawayColumn.accessor("total", {
    header: "Total",
    cell: (c) => formatPesos(c.getValue()),
  }),
  layawayColumn.accessor("paid", {
    header: "Pagado",
    cell: (c) => formatPesos(c.getValue()),
  }),
  layawayColumn.accessor("balance", {
    header: "Saldo",
    cell: (c) => formatPesos(c.getValue()),
  }),
]);

/**
 * The Layaways still being paid, Active and Expired, with what each still
 * owes, the hold ending (or ended) soonest first.
 */
export function LayawaysReportView() {
  const result = useLayawaysReport();
  const report = result.data?.ok ? result.data.report : null;
  if (!report) return null;
  const count = (state: OpenLayawayState) =>
    report.states.find((row) => row.state === state)?.count ?? 0;
  return (
    <>
      <dl className="grid grid-cols-3 gap-2">
        <Stat label="Saldo" value={formatPesos(report.balance)} />
        <Stat label="Activos" value={String(count("active"))} />
        <Stat label="Vencidos" value={String(count("expired"))} />
      </dl>

      <section aria-labelledby="layaways-title" className="flex flex-col gap-3">
        <h2 id="layaways-title" className={sectionTitle}>
          Separados activos y vencidos
        </h2>
        {report.layaways.length > 0 ? (
          <ColumnBars
            bars={report.states.map(({ state, balance }) => ({
              label: STATE_LABELS[state],
              value: balance,
            }))}
            ariaLabel="Saldo de separados por estado"
          />
        ) : null}
        <ReportTable
          label="Separados activos y vencidos"
          columns={layawayColumns}
          rows={report.layaways}
          empty="No hay separados activos ni vencidos."
        />
      </section>
    </>
  );
}
