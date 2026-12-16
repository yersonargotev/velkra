/**
 * Reports: what the Administrator reads to understand the business, as
 * tables and charts. So far: Sales, Estimated Margin, Expenses, and Cash
 * Movements over a period of Bogota dates. Administrators only.
 */
export {
  type ExpenseCategoryRow,
  type Granularity,
  type MarginFigure,
  type MovementKind,
  type MovementRow,
  type Period,
  type PeriodPreset,
  periodReport,
  type PeriodReport,
  type PeriodReportError,
  presetPeriod,
  type ReportBucket,
  type SalesFigures,
  type SoldRow,
} from "./period-report";
