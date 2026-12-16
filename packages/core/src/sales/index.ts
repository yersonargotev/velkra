/**
 * Sales: Sale Lines at agreed unit prices beside each Reference Price, paid
 * exactly with cash and any Transfer Accounts, each unit of a Serialized
 * Product with its serial, each Sale with a Sales Receipt numbered in its
 * Device's own sequence, and a Seller's Discounts beyond the Discount Limit
 * authorized in person. So far: recording a Sale, adding its Fiscal Document
 * Reference, listing Sales, finding a sold unit by its serial, the Discount
 * Limit, handing over its Pending Deliveries, recording the Sale a Layaway
 * paid in full becomes, and each Sale Line's Product Cost and Estimated
 * Margin.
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
  type Sale,
  SALE_RECORDED,
  type SaleInput,
  type SaleLine,
  type SaleLineInput,
  saleTotal,
  type SerialSoldTwice,
  serialsSoldTwice,
  type SoldSerial,
  soldUnits,
} from "./sales";
