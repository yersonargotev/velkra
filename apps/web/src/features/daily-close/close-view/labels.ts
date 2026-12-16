import type { RegisterSource } from "@velkra/core/daily-close";
import { formatPesos } from "@velkra/ui/lib/format";

import { KIND_LABELS } from "../../cash/cash-movement-labels";

/** What each source of money is called in the close. */
export const SOURCE_LABELS: Record<RegisterSource, string> = {
  sales: "Ventas",
  installments: "Abonos",
  refunds: "Reembolsos",
  expenses: "Gastos",
  supplierPayments: "Pagos a proveedores",
  ...KIND_LABELS,
  reversals: "Reversiones",
  conversions: "Separado convertido en venta",
};

/** An amount with its sign, as in "+ $ 85.000" or "− $ 12.000". */
export function signed(amount: number) {
  return amount < 0 ? `− ${formatPesos(-amount)}` : `+ ${formatPesos(amount)}`;
}
