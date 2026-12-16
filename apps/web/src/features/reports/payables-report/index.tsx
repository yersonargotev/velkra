import type {
  DueGroup,
  PayablesReport,
  SupplierOwed,
} from "@velkra/core/reports";
import { formatPesos } from "@velkra/ui/lib/format";

import { usePayablesReport } from "../../../adapters/reports";
import { ColumnBars, RankedBars } from "../report-parts/charts";
import { columnHelper } from "../report-parts/columns";
import { ReportTable } from "../report-parts/report-table";
import { Stat } from "../report-parts/stat";
import { sectionTitle } from "../report-parts/styles";

const DUE_LABELS: Record<DueGroup, string> = {
  overdue: "Vencidas",
  dueSoon: "Vencen en 7 días",
  later: "Más adelante",
  undated: "Sin fecha",
};

const NOTHING_OWED = "No se le debe nada a ningún proveedor.";

const supplierColumn = columnHelper<SupplierOwed>();
const supplierColumns = supplierColumn.columns([
  supplierColumn.accessor("name", { header: "Proveedor" }),
  supplierColumn.accessor("payables", { header: "Cuentas" }),
  supplierColumn.accessor("balance", {
    header: "Saldo",
    cell: (c) => formatPesos(c.getValue()),
  }),
  supplierColumn.accessor("advance", {
    header: "Anticipo",
    cell: (c) => (c.getValue() > 0 ? formatPesos(c.getValue()) : "—"),
  }),
]);

type DueRow = PayablesReport["due"][number];
const dueColumn = columnHelper<DueRow>();
const dueColumns = dueColumn.columns([
  dueColumn.accessor("group", {
    header: "Vencimiento",
    cell: (c) => DUE_LABELS[c.getValue()],
  }),
  dueColumn.accessor("count", { header: "Cuentas" }),
  dueColumn.accessor("balance", {
    header: "Saldo",
    cell: (c) => formatPesos(c.getValue()),
  }),
]);

/**
 * What the Store owes its Suppliers now: in all, per Supplier with any
 * Supplier Advance it holds, and by how the open Payables stand against
 * their due dates.
 */
export function PayablesReportView() {
  const result = usePayablesReport();
  const report = result.data?.ok ? result.data.report : null;
  if (!report) return null;
  const overdue = report.due.find(({ group }) => group === "overdue");
  const open = report.due.reduce((sum, { count }) => sum + count, 0);
  return (
    <>
      <dl className="grid grid-cols-3 gap-2">
        <Stat label="Por pagar" value={formatPesos(report.total)} />
        <Stat label="Vencido" value={formatPesos(overdue?.balance ?? 0)} />
        <Stat label="Cuentas" value={String(open)} />
      </dl>

      <section
        aria-labelledby="suppliers-title"
        className="flex flex-col gap-3"
      >
        <h2 id="suppliers-title" className={sectionTitle}>
          Por proveedor
        </h2>
        <RankedBars
          bars={report.suppliers.map(({ name, balance }) => ({
            label: name,
            value: balance,
          }))}
          ariaLabel="Por pagar por proveedor"
        />
        <ReportTable
          label="Por pagar por proveedor"
          columns={supplierColumns}
          rows={report.suppliers}
          empty={NOTHING_OWED}
        />
      </section>

      <section aria-labelledby="due-title" className="flex flex-col gap-3">
        <h2 id="due-title" className={sectionTitle}>
          Por vencimiento
        </h2>
        {open > 0 ? (
          <>
            <ColumnBars
              bars={report.due.map(({ group, balance }) => ({
                label: DUE_LABELS[group],
                value: balance,
              }))}
              ariaLabel="Por pagar por vencimiento"
            />
            <ReportTable
              label="Por pagar por vencimiento"
              columns={dueColumns}
              rows={report.due}
              empty={NOTHING_OWED}
            />
          </>
        ) : (
          <p className="px-3 py-4 text-center text-[13px] text-quiet">
            No hay cuentas por pagar.
          </p>
        )}
      </section>
    </>
  );
}
