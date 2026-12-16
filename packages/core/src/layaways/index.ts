/**
 * Layaways: prices held for five months for a Customer with an identity
 * document, without reserving Stock, paid by Installments of any amount in
 * cash and any Transfer Accounts, each with a numbered Installment Receipt.
 * Renewals set a new hold date and possibly new prices, Product Changes
 * replace a line at Reference Price, and a Layaway paid in full converts into
 * a Sale, which a Sale Reversal undoes. Money paid beyond the total is a
 * pending Refund until the Administrator hands it back. Active, Expired, Paid
 * in full, and Completed are derived. So far: opening, renewing, changing,
 * and converting a Layaway, recording Installments, paying its Refund,
 * listing Layaways, and those the Opening State brings.
 */
export {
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
