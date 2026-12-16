/**
 * Sales: Sale Lines at agreed unit prices beside each Reference Price, paid
 * exactly with cash and any Transfer Accounts, each with a Sales Receipt
 * numbered in its Device's own sequence. So far: recording a Sale, adding its
 * Fiscal Document Reference, listing Sales, and handing over its Pending
 * Deliveries.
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
