/**
 * Sales: Sale Lines at agreed unit prices beside each Reference Price, paid
 * exactly with cash and any Transfer Accounts, each unit of a Serialized
 * Product with its serial. So far: recording a Sale, listing Sales, and
 * finding a sold unit by its serial.
 */
export {
  discountPercent,
  findSoldSerials,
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
  type SerialSoldTwice,
  serialsSoldTwice,
  type SoldSerial,
  soldUnits,
} from "./sales";
