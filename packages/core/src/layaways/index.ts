/**
 * Layaways: prices held for five months for a Customer with an identity
 * document, without reserving Stock, paid by Installments of any amount in
 * cash and any Transfer Accounts, each with a numbered Installment Receipt.
 * Active, Expired, and Paid in full are derived. So far: opening a Layaway,
 * recording Installments, and listing Layaways.
 */
export {
  HOLD_MONTHS,
  holdUntilDate,
  type Installment,
  INSTALLMENT_RECORDED,
  type Layaway,
  LAYAWAY_OPENED,
  type LayawayLine,
  type LayawayLineInput,
  type LayawayState,
  layawayState,
  layawayTotal,
  listLayaways,
  openLayaway,
  type OpenLayawayError,
  type OpenLayawayInput,
  recordInstallment,
  type RecordInstallmentError,
} from "./layaways";
