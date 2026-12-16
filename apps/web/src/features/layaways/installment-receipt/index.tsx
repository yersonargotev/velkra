import { useLiveQuery } from "@tanstack/react-db";

import type { Installment, Layaway } from "@velkra/core/layaways";

import { customersCollection } from "../../../adapters/customers-collection";
import { productsCollection } from "../../../adapters/products-collection";
import { ReceiptDocument } from "../../sales/sales-receipt";
import { installmentReceiptNumber } from "../layaway-summary/labels";
import { installmentReceiptRows } from "./receipt";

/**
 * An Installment's non-fiscal Installment Receipt, numbered in its Device's
 * receipt sequence: shown as it prints at 58 mm, printed through the phone's
 * print service, or shared as a PDF, offline too.
 */
export function InstallmentReceipt({
  layaway,
  installment,
}: {
  layaway: Layaway;
  installment: Installment;
}) {
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const { data: customers } = useLiveQuery((q) =>
    q.from({ customer: customersCollection }),
  );
  const number = installmentReceiptNumber(installment);
  const names = new Map(
    products.map((product) => [product.id, product.details.name]),
  );
  const customer = customers.find(({ id }) => id === layaway.customerId);
  const rows = installmentReceiptRows(
    layaway,
    installment,
    number,
    customer?.details?.name ?? "Cliente",
    (productId) => names.get(productId) ?? "Producto",
  );
  return (
    <ReceiptDocument
      label={`Recibo de abono ${number}`}
      name={`Recibo ${number}`}
      rows={rows}
    />
  );
}
