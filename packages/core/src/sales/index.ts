/**
 * Sales: Sale Lines at agreed unit prices beside each Reference Price, paid
 * exactly with cash and any Transfer Accounts, with a Seller's Discounts
 * beyond the Discount Limit authorized in person. So far: recording a Sale,
 * listing Sales, and the Discount Limit.
 */
export {
  beyondDiscountLimit,
  discountLimit,
  setDiscountLimit,
  type SetDiscountLimitError,
} from "./discount-limit";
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
