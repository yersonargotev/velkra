/**
 * Sales: Sale Lines at agreed unit prices beside each Reference Price, paid
 * exactly with cash and any Transfer Accounts, each with a Sales Receipt
 * numbered in its Device's own sequence, with a Seller's Discounts beyond the
 * Discount Limit authorized in person. So far: recording a Sale, adding its
 * Fiscal Document Reference, listing Sales, and the Discount Limit.
 */
export {
  beyondDiscountLimit,
  discountLimit,
  setDiscountLimit,
  type SetDiscountLimitError,
} from "./discount-limit";
export {
  addFiscalDocumentReference,
  type AddFiscalDocumentReferenceError,
  type AddFiscalDocumentReferenceResult,
  discountPercent,
  FISCAL_DOCUMENT_REFERENCE_MAX,
  type FiscalDocumentReferenceInput,
  listSales,
  receiptNumber,
  recordSale,
  type RecordSaleError,
  type RecordSaleResult,
  type Sale,
  SALE_RECORDED,
  type SaleInput,
  type SaleLine,
  type SaleLineInput,
  type SalePayment,
  type SalePaymentInput,
  saleTotal,
  soldUnits,
} from "./sales";
