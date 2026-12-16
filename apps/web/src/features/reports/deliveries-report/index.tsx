import { receiptNumber } from "@velkra/core/receipts";
import type { AgeGroup, DeliveryRow } from "@velkra/core/reports";
import { formatBogotaDate } from "@velkra/ui/lib/format";

import { devicePrefixes } from "../../../adapters/enrollment";
import { usePendingDeliveriesReport } from "../../../adapters/reports";
import { ColumnBars } from "../report-parts/charts";
import { columnHelper } from "../report-parts/columns";
import { ReportTable } from "../report-parts/report-table";
import { Stat } from "../report-parts/stat";
import { sectionTitle } from "../report-parts/styles";

const AGE_LABELS: Record<AgeGroup, string> = {
  week: "0–7 días",
  month: "8–30 días",
  quarter: "31–90 días",
  older: "Más de 90 días",
};

/** How long a delivery has waited, as "Hoy", "1 día", or "12 días". */
function waited(days: number) {
  if (days <= 0) return "Hoy";
  return days === 1 ? "1 día" : `${days} días`;
}

const deliveryColumn = columnHelper<DeliveryRow>();
function deliveryColumns(prefixes: Record<string, string>) {
  return deliveryColumn.columns([
    deliveryColumn.accessor("productName", {
      header: "Producto",
      cell: (c) => {
        const { quantity, customerName, deviceId, receiptSeq } = c.row.original;
        return (
          <>
            {c.getValue() ?? "Producto"}
            {quantity > 1 ? ` × ${quantity}` : ""}
            <span className="block text-xs text-quiet">
              {customerName ?? "Cliente anonimizado"} ·{" "}
              {receiptNumber(prefixes[deviceId] ?? "?", receiptSeq)}
            </span>
          </>
        );
      },
    }),
    deliveryColumn.accessor("soldAt", {
      header: "Vendida",
      cell: (c) => formatBogotaDate(c.getValue()),
    }),
    deliveryColumn.accessor("days", {
      header: "Espera",
      cell: (c) => waited(c.getValue()),
    }),
  ]);
}

/** What waits at the Store to be delivered, the oldest first, grouped by age. */
export function DeliveriesReportView() {
  const result = usePendingDeliveriesReport();
  const report = result.data?.ok ? result.data.report : null;
  if (!report) return null;
  const oldest = report.deliveries[0];
  return (
    <>
      <dl className="grid grid-cols-2 gap-2">
        <Stat label="Por entregar" value={String(report.deliveries.length)} />
        <Stat
          label="La más antigua"
          value={oldest ? waited(oldest.days) : "—"}
        />
      </dl>

      <section
        aria-labelledby="deliveries-title"
        className="flex flex-col gap-3"
      >
        <h2 id="deliveries-title" className={sectionTitle}>
          Entregas pendientes por antigüedad
        </h2>
        {report.deliveries.length > 0 ? (
          <ColumnBars
            bars={report.ages.map(({ group, count }) => ({
              label: AGE_LABELS[group],
              value: count,
            }))}
            ariaLabel="Entregas pendientes por antigüedad"
            unit="count"
          />
        ) : null}
        <ReportTable
          label="Entregas pendientes, la más antigua primero"
          columns={deliveryColumns(devicePrefixes(null))}
          rows={report.deliveries}
          empty="No hay entregas pendientes."
        />
      </section>
    </>
  );
}
