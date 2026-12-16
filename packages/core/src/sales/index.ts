/**
 * Sales: Sale Lines at agreed unit prices beside each Reference Price, paid
 * exactly with cash and any Transfer Accounts, each unit of a Serialized
 * Product with its serial, each Sale with a Sales Receipt numbered in its
 * Device's own sequence, and a Seller's Discounts beyond the Discount Limit
 * authorized in person. So far: recording a Sale, adding its Fiscal Document
 * Reference, listing Sales, finding a sold unit by its serial, the Discount
 * Limit, handing over its Pending Deliveries, recording the Sale a Layaway
 * paid in full becomes, each Sale Line's Product Cost and Estimated Margin,
 * reversing Sales, Product Changes on them, and paying the Refunds they owe.
 */
export {
  DELIVERY_RECORDED,
  type DeliveryInput,
  listPendingDeliveries,
  type PendingDelivery,
  recordDelivery,
  type RecordDeliveryError,
} from "./deliveries";
export {
  beyondDiscountLimit,
  discountAuthorization,
  type DiscountBeyondLimit,
  discountLimit,
  setDiscountLimit,
  type SetDiscountLimitError,
} from "./discount-limit";
export { type EstimatedMargin, estimatedMargin } from "./product-cost";
export {
  checkPayments,
  type CheckedPayments,
  isStoredPayment,
  namedPayment,
  type PaymentError,
  type SalePayment,
  type SalePaymentInput,
  storePayments,
  type StoredPayment,
} from "./payments";
export {
  changeSaleProduct,
  type ChangeSaleProductError,
  type ChangeSaleProductInput,
} from "./product-changes";
export {
  appendRefundPayment,
  listRefundPayments,
  REFUND_PAID,
  type RefundPayment,
} from "./refunds";
export {
  payRefund,
  type PayRefundError,
  reverseSale,
  type ReverseSaleError,
  type ReverseSaleInput,
} from "./reversals";
export {
  addFiscalDocumentReference,
  type AddFiscalDocumentReferenceError,
  type AddFiscalDocumentReferenceResult,
  discountPercent,
  findSoldSerials,
  FISCAL_DOCUMENT_REFERENCE_MAX,
  type FiscalDocumentReferenceInput,
  type LayawaySaleInput,
  listSales,
  recordLayawaySale,
  type RecordLayawaySaleError,
  recordSale,
  type RecordSaleError,
  type RecordSaleResult,
  refundPending,
  replacedUnits,
  type ReversedLine,
  reversedLines,
  reversedUnits,
  type Sale,
  SALE_RECORDED,
  SALE_REVERSED,
  type SaleInput,
  type SaleLine,
  type SaleChangeOf,
  type SaleLineInput,
  type SaleReversal,
  saleTotal,
  type SerialSoldTwice,
  serialsSoldTwice,
  type SoldSerial,
  soldUnits,
  standingLines,
  wholeSaleReversed,
} from "./sales";
