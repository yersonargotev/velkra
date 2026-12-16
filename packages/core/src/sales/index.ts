/**
 * Sales: Sale Lines at agreed unit prices beside each Reference Price, paid
 * exactly with cash and any Transfer Accounts. So far: recording a Sale and
 * listing Sales.
 */
export {
  discountPercent,
  listSales,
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
