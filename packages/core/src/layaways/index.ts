/**
 * Layaways: prices held for five months for a Customer with an identity
 * document, without reserving Stock, paid by Installments of any amount in
 * cash and any Transfer Accounts, each with a numbered Installment Receipt.
 * Renewals set a new hold date and possibly new prices, Product Changes
 * replace a line at Reference Price, and a Layaway paid in full converts into
 * a Sale, which a Sale Reversal undoes. Money paid beyond the total, or all
 * of it once the Administrator cancels the Layaway, is a pending Refund until
 * she hands it back. Active, Expired, Paid in full, Completed, and Cancelled
 * are derived. So far: opening, renewing, changing, converting, and
 * cancelling a Layaway, recording Installments, paying its Refund, listing
 * Layaways, and those the Opening State brings.
 */
export {
  cancelLayaway,
  type CancelLayawayError,
  changeLayawayProduct,
  type ChangeLayawayProductError,
  type ConversionLineInput,
  convertLayaway,
  type ConvertLayawayError,
  HOLD_MONTHS,
  holdLapsed,
  holdUntilDate,
  type Installment,
  INSTALLMENT_RECORDED,
  type Layaway,
  type LayawayChange,
  LAYAWAY_CANCELLED,
  LAYAWAY_OPENED,
  LAYAWAY_PRODUCT_CHANGED,
  LAYAWAY_RENEWED,
  type LayawayLine,
  type LayawayLineInput,
  type LayawayState,
  layawayState,
  layawayTotal,
  listLayaways,
  OPENING_LAYAWAY_RECORDED,
  type OpeningLayawayRecorded,
  openLayaway,
  type OpenLayawayError,
  type OpenLayawayInput,
  payLayawayRefund,
  type PayLayawayRefundError,
  recordInstallment,
  type RecordInstallmentError,
  renewLayaway,
  type RenewLayawayError,
} from "./layaways";
