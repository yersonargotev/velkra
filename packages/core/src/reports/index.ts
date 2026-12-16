/**
 * Reports: what the Administrator reads to understand the business, as
 * tables and charts: Sales, Estimated Margin, Expenses, and Cash Movements
 * over a period of Bogota dates, and where the Store stands now: Payables,
 * Layaways still being paid, Pending Deliveries by age, Stock with its
 * Uncounted and negative Products, and past Daily Closes. Administrators
 * only.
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
export {
  type AgeGroup,
  dailyClosesReport,
  type DeliveriesReport,
  type DeliveryRow,
  type DueGroup,
  type LayawayRow,
  layawaysReport,
  type LayawaysReport,
  type OpenLayawayState,
  payablesReport,
  type PayablesReport,
  pendingDeliveriesReport,
  type StandingReportError,
  type StockReport,
  stockReport,
  type StockRow,
  type StockStatus,
  type SupplierOwed,
} from "./standing-reports";
