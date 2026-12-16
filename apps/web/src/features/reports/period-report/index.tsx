import { useState } from "react";

import {
  type ExpenseCategoryRow,
  type MarginFigure,
  type MovementKind,
  type MovementRow,
  type Period,
  type PeriodPreset,
  type PeriodReport,
  presetPeriod,
  type ReportBucket,
  type SoldRow,
} from "@velkra/core/reports";
import { Icon } from "@velkra/ui/components/icon";
import { formatCalendarDate, formatPesos } from "@velkra/ui/lib/format";

import { usePeriodReport } from "../../../adapters/reports";
import { KIND_LABELS } from "../../cash/cash-movement-labels";
import { type Bar, PeriodBars, RankedBars } from "./charts";
import { columnHelper } from "./columns";
import { ReportTable } from "./report-table";

const PRESETS: { value: PeriodPreset; label: string }[] = [
  { value: "today", label: "Hoy" },
  { value: "last7Days", label: "Últimos 7 días" },
  { value: "thisMonth", label: "Este mes" },
  { value: "lastMonth", label: "Mes anterior" },
];

const labelClass = "mb-1.5 block text-[13px] font-semibold";
const inputClass =
  "min-h-[46px] w-full rounded-[10px] bg-surface px-3 text-[15px] shadow-[0_0_0_1px_var(--color-line)] outline-0";
const sectionTitle = "text-[15px] font-bold";

const percent = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });

/** A margin's percentage, as in "35,2 %". */
function formatPercent(value: number) {
  return `${percent.format(value)} %`;
}

const MONTHS = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
];

/** A day as "15/12/2026", or a month as "dic 2026". */
function bucketName(key: string) {
  if (key.length === 10) return formatCalendarDate(key);
  const [year, month] = key.split("-");
  return `${MONTHS[Number(month) - 1]} ${year}`;
}

/** A day as "15 dic", or a month as "dic", short enough for a chart's axis. */
function bucketTick(key: string) {
  const month = MONTHS[Number(key.slice(5, 7)) - 1];
  return key.length === 10
    ? `${Number(key.slice(8))} ${month}`
    : `${month} ${key.slice(2, 4)}`;
}

const NO_SALES = "No hay ventas en este periodo.";

const MOVEMENT_LABELS: Record<MovementKind, string> = {
  ...KIND_LABELS,
  expense: "Gastos",
  supplierPayment: "Pago a proveedor",
};

const DIRECTION_LABELS: Record<MovementRow["direction"], string> = {
  in: "Entra",
  out: "Sale",
  within: "Entre cuentas",
};

const bucketColumn = columnHelper<ReportBucket>();
const salesColumns = bucketColumn.columns([
  bucketColumn.accessor("key", {
    header: "Fecha",
    cell: (c) => bucketName(c.getValue()),
  }),
  bucketColumn.accessor((row) => row.sales.count, {
    id: "count",
    header: "Ventas",
  }),
  bucketColumn.accessor((row) => row.sales.total, {
    id: "total",
    header: "Total",
    cell: (c) => formatPesos(c.getValue()),
  }),
  bucketColumn.accessor((row) => row.sales.discounts, {
    id: "discounts",
    header: "Descuentos",
    cell: (c) => formatPesos(c.getValue()),
  }),
]);
const marginColumns = bucketColumn.columns([
  bucketColumn.accessor("key", {
    header: "Fecha",
    cell: (c) => bucketName(c.getValue()),
  }),
  bucketColumn.accessor("margin", {
    header: "Margen",
    cell: (c) => marginAmount(c.getValue()),
  }),
  bucketColumn.accessor("margin", {
    id: "percent",
    header: "%",
    cell: (c) => marginPercent(c.getValue()),
  }),
]);

const soldColumn = columnHelper<SoldRow>();
function soldColumns(nameHeader: string, unnamed: string) {
  return soldColumn.columns([
    soldColumn.accessor("name", {
      header: nameHeader,
      cell: (c) => c.getValue() ?? unnamed,
    }),
    soldColumn.accessor("units", { header: "Unid." }),
    soldColumn.accessor("total", {
      header: "Total",
      cell: (c) => formatPesos(c.getValue()),
    }),
    soldColumn.accessor("margin", {
      header: "Margen",
      cell: (c) => {
        const figure = c.getValue();
        return figure ? (
          <>
            {formatPesos(figure.amount)}
            <span className="block text-xs text-quiet">
              {formatPercent(figure.percent)}
            </span>
          </>
        ) : (
          "—"
        );
      },
    }),
  ]);
}
const productColumns = soldColumns("Producto", "Producto");
const categoryColumns = soldColumns("Categoría", "Sin categoría");

const expenseColumn = columnHelper<ExpenseCategoryRow>();
const expenseColumns = expenseColumn.columns([
  expenseColumn.accessor("name", { header: "Categoría" }),
  expenseColumn.accessor("count", { header: "Gastos" }),
  expenseColumn.accessor("amount", {
    header: "Total",
    cell: (c) => formatPesos(c.getValue()),
  }),
]);

const movementColumn = columnHelper<MovementRow>();
const movementColumns = movementColumn.columns([
  movementColumn.accessor("kind", {
    header: "Tipo",
    cell: (c) => (
      <>
        {MOVEMENT_LABELS[c.getValue()]}
        <span className="block text-xs text-quiet">
          {DIRECTION_LABELS[c.row.original.direction]}
        </span>
      </>
    ),
  }),
  movementColumn.accessor("count", { header: "Cant." }),
  movementColumn.accessor("amount", {
    header: "Total",
    cell: (c) => formatPesos(c.getValue()),
  }),
]);

/** What each Product or Category sold, as bars. */
function soldBars(rows: SoldRow[], unnamed: string): Bar[] {
  return rows.map((row) => ({ label: row.name ?? unnamed, value: row.total }));
}

/** How many Sales Estimated Margin leaves out; null for none. */
function excludedNote(excludedSales: number) {
  if (excludedSales === 0) return null;
  return excludedSales === 1
    ? "1 venta con costo desconocido no se incluye."
    : `${excludedSales} ventas con costo desconocido no se incluyen.`;
}

/** A margin in pesos, or "—" while unknown. */
function marginAmount(figure: MarginFigure) {
  return figure ? formatPesos(figure.amount) : "—";
}

/** A margin's percentage of the Sales it covers, or "—" while unknown. */
function marginPercent(figure: MarginFigure) {
  return figure ? formatPercent(figure.percent) : "—";
}

/**
 * The Administrator's reports over a period of Bogota dates: Sales with
 * their Discounts, Estimated Margin, what each Product and Category sold,
 * Expenses by category, and Cash Movements by kind, each as a chart and a
 * table. Everything comes from this Device's events, so it works offline.
 */
export function Reports({ onBack }: { onBack: () => void }) {
  const [preset, setPreset] = useState<PeriodPreset | "custom">("thisMonth");
  // Ready-made periods count from when the screen opened.
  const [now] = useState(() => new Date());
  const [custom, setCustom] = useState<Period>(() =>
    presetPeriod("thisMonth", now),
  );
  const period = preset === "custom" ? custom : presetPeriod(preset, now);
  const result = usePeriodReport(period);
  const report = result.data?.ok ? result.data.report : null;
  const invalid = result.data?.ok === false;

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
          <p className="text-xs text-quiet">
            Ventas, margen, gastos y movimientos
          </p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-6 px-4 pt-1 pb-8">
        <fieldset
          aria-label="Fechas del reporte"
          className="grid grid-cols-2 gap-x-2.5 gap-y-3"
        >
          <label className="col-span-2 block">
            <span className={labelClass}>Periodo</span>
            <select
              className={inputClass}
              value={preset}
              onChange={(event) => {
                const chosen = PRESETS.find(
                  ({ value }) => value === event.target.value,
                );
                if (!chosen) setCustom(period);
                setPreset(chosen?.value ?? "custom");
              }}
            >
              {PRESETS.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
              <option value="custom">Otras fechas</option>
            </select>
          </label>
          {preset === "custom" ? (
            <>
              <label className="block">
                <span className={labelClass}>Desde</span>
                <input
                  type="date"
                  className={inputClass}
                  value={custom.from}
                  onChange={(event) =>
                    setCustom({ ...custom, from: event.target.value })
                  }
                />
              </label>
              <label className="block">
                <span className={labelClass}>Hasta</span>
                <input
                  type="date"
                  className={inputClass}
                  value={custom.to}
                  onChange={(event) =>
                    setCustom({ ...custom, to: event.target.value })
                  }
                />
              </label>
            </>
          ) : null}
          <p className="col-span-2 text-[13px] text-quiet">
            {invalid
              ? period.from && period.to
                ? "La fecha final debe ser igual o posterior a la inicial."
                : "Elige las dos fechas."
              : `Del ${formatCalendarDate(period.from)} al ${formatCalendarDate(period.to)}, en hora de Bogotá`}
          </p>
        </fieldset>

        {report ? <ReportSections report={report} /> : null}
      </div>
    </div>
  );
}

function ReportSections({ report }: { report: PeriodReport }) {
  const perBucket = report.granularity === "day" ? "día" : "mes";
  const withSales = report.buckets.filter(({ sales }) => sales.count > 0);
  const salesBars: Bar[] = report.buckets.map(({ key, sales }) => ({
    label: bucketTick(key),
    value: sales.total,
  }));
  const marginBars: Bar[] = report.buckets.map(({ key, margin }) => ({
    label: bucketTick(key),
    value: margin?.amount ?? null,
  }));
  const { figure, excludedSales } = report.margin;

  return (
    <>
      <section aria-labelledby="sales-title" className="flex flex-col gap-3">
        <h2 id="sales-title" className={sectionTitle}>
          Ventas
        </h2>
        <dl className="grid grid-cols-3 gap-2">
          <Stat label="Total" value={formatPesos(report.sales.total)} />
          <Stat label="Ventas" value={String(report.sales.count)} />
          <Stat
            label="Descuentos"
            value={formatPesos(report.sales.discounts)}
          />
        </dl>
        <PeriodBars bars={salesBars} ariaLabel={`Ventas por ${perBucket}`} />
        <ReportTable
          label={`Ventas por ${perBucket}`}
          columns={salesColumns}
          rows={withSales}
          empty={NO_SALES}
        />
      </section>

      <section aria-labelledby="margin-title" className="flex flex-col gap-3">
        <h2 id="margin-title" className={sectionTitle}>
          Margen estimado
        </h2>
        <dl className="grid grid-cols-2 gap-2">
          <Stat label="Margen" value={marginAmount(figure)} />
          <Stat label="Sobre las ventas" value={marginPercent(figure)} />
        </dl>
        <p className="text-[13px] leading-[1.45] text-quiet">
          Antes de gastos, fletes y otros costos.{" "}
          {excludedNote(excludedSales) ??
            "Todas las ventas tienen costo conocido."}
        </p>
        <PeriodBars
          bars={marginBars}
          ariaLabel={`Margen estimado por ${perBucket}`}
        />
        <ReportTable
          label={`Margen estimado por ${perBucket}`}
          columns={marginColumns}
          rows={withSales}
          empty={NO_SALES}
        />
      </section>

      <section aria-labelledby="products-title" className="flex flex-col gap-3">
        <h2 id="products-title" className={sectionTitle}>
          Por producto
        </h2>
        <RankedBars
          bars={soldBars(report.products, "Producto")}
          ariaLabel="Ventas por producto"
        />
        <ReportTable
          label="Ventas y margen por producto"
          columns={productColumns}
          rows={report.products}
          empty={NO_SALES}
        />
        <ExcludedFromMargin excludedSales={excludedSales} />
      </section>

      <section
        aria-labelledby="categories-title"
        className="flex flex-col gap-3"
      >
        <h2 id="categories-title" className={sectionTitle}>
          Por categoría
        </h2>
        <RankedBars
          bars={soldBars(report.categories, "Sin categoría")}
          ariaLabel="Ventas por categoría"
        />
        <ReportTable
          label="Ventas y margen por categoría"
          columns={categoryColumns}
          rows={report.categories}
          empty={NO_SALES}
        />
        <ExcludedFromMargin excludedSales={excludedSales} />
      </section>

      <section aria-labelledby="expenses-title" className="flex flex-col gap-3">
        <h2 id="expenses-title" className={sectionTitle}>
          Gastos por categoría
        </h2>
        <dl className="grid grid-cols-2 gap-2">
          <Stat label="Total" value={formatPesos(report.expenses.total)} />
          <Stat label="Gastos" value={String(report.expenses.count)} />
        </dl>
        <RankedBars
          bars={report.expenses.categories.map((row) => ({
            label: row.name,
            value: row.amount,
          }))}
          ariaLabel="Gastos por categoría"
        />
        <ReportTable
          label="Gastos por categoría"
          columns={expenseColumns}
          rows={report.expenses.categories}
          empty="No hay gastos en este periodo."
        />
      </section>

      <section
        aria-labelledby="movements-title"
        className="flex flex-col gap-3"
      >
        <h2 id="movements-title" className={sectionTitle}>
          Movimientos de caja por tipo
        </h2>
        <RankedBars
          bars={report.movements.map((row) => ({
            label: MOVEMENT_LABELS[row.kind],
            value: row.amount,
          }))}
          ariaLabel="Movimientos de caja por tipo"
        />
        <ReportTable
          label="Movimientos de caja por tipo"
          columns={movementColumns}
          rows={report.movements}
          empty="No hay movimientos de caja en este periodo."
        />
      </section>
    </>
  );
}

/** Notes, under a table's margins, the Sales they leave out. */
function ExcludedFromMargin({ excludedSales }: { excludedSales: number }) {
  const note = excludedNote(excludedSales);
  return note ? (
    <p className="text-xs leading-[1.45] text-quiet">Margen: {note}</p>
  ) : null;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-surface px-3 py-2.5 shadow-[0_0_0_1px_var(--color-line)]">
      <dt className="text-xs text-quiet">{label}</dt>
      <dd className="text-[15px] font-bold tabular-nums">{value}</dd>
    </div>
  );
}
