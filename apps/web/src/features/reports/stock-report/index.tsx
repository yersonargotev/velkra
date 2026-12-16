import type { StockRow, StockStatus } from "@velkra/core/reports";

import { useStockReport } from "../../../adapters/reports";
import { ColumnBars } from "../report-parts/charts";
import { columnHelper } from "../report-parts/columns";
import { ReportTable } from "../report-parts/report-table";
import { Stat } from "../report-parts/stat";
import { sectionTitle } from "../report-parts/styles";

const STATUS_LABELS: Record<StockStatus, string> = {
  negative: "Negativo",
  uncounted: "Sin contar",
  counted: "Contado",
};

const stockColumn = columnHelper<StockRow>();
const stockColumns = stockColumn.columns([
  stockColumn.accessor("name", { header: "Producto" }),
  stockColumn.accessor("status", {
    header: "Estado",
    cell: (c) => (
      <span className={c.getValue() === "negative" ? "text-bad" : undefined}>
        {STATUS_LABELS[c.getValue()]}
      </span>
    ),
  }),
  stockColumn.accessor("quantity", {
    header: "Stock",
    cell: (c) => {
      const quantity = c.getValue();
      if (quantity === null) return "—";
      return (
        <span className={quantity < 0 ? "font-semibold text-bad" : undefined}>
          {quantity}
        </span>
      );
    },
  }),
]);

/**
 * Every Product's Stock, negative Stock first, then Uncounted Products,
 * whose Stock is unknown rather than zero, then counted ones.
 */
export function StockReportView() {
  const result = useStockReport();
  const report = result.data?.ok ? result.data.report : null;
  if (!report) return null;
  const products = (status: StockStatus) =>
    report.statuses.find((row) => row.status === status)?.products ?? 0;
  return (
    <>
      <dl className="grid grid-cols-2 gap-2">
        <Stat label="Negativo" value={String(products("negative"))} />
        <Stat label="Sin contar" value={String(products("uncounted"))} />
        <Stat label="Contados" value={String(products("counted"))} />
        <Stat label="Unidades en stock" value={String(report.units)} />
      </dl>

      <section aria-labelledby="stock-title" className="flex flex-col gap-3">
        <h2 id="stock-title" className={sectionTitle}>
          Stock por producto
        </h2>
        {report.products.length > 0 ? (
          <ColumnBars
            bars={report.statuses.map(({ status, products: count }) => ({
              label: STATUS_LABELS[status],
              value: count,
            }))}
            ariaLabel="Productos por estado de stock"
            unit="count"
          />
        ) : null}
        <p className="text-[13px] leading-[1.45] text-quiet">
          Sin contar: su stock aún no se conoce, no es cero.
        </p>
        <ReportTable
          label="Stock por producto"
          columns={stockColumns}
          rows={report.products}
          empty="Aún no hay productos."
        />
      </section>
    </>
  );
}
