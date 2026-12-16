/**
 * The Daily Close: confirmed on the Register Device, it reconciles everything
 * the Register received since the previous close, per payment method, with
 * the cash counted, each Transfer Account confirmed, and any Cash Discrepancy
 * explained. A confirmed close never changes.
 */
export {
  type CloseDate,
  type ClosePeriod,
  confirmDailyClose,
  type ConfirmDailyCloseError,
  type ConfirmDailyCloseInput,
  type ConfirmDailyCloseResult,
  type DailyClose,
  type DeviceLastRecord,
  daysSinceLastClose,
  listDailyCloses,
  listDeviceLastRecords,
  type MethodCount,
  type MethodTotals,
  type OpenClose,
  openDailyClose,
  type RegisterEntry,
  type RegisterSource,
} from "./daily-close";
