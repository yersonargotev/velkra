import type { Installment, Layaway } from "@velkra/core/layaways";
import {
  formatBogotaDate,
  formatBogotaTime,
  formatCalendarDate,
  formatPesos,
} from "@velkra/ui/lib/format";

import type { ReceiptRow } from "../../../adapters/receipt-pdf";
import { methodName } from "../layaway-summary/labels";

/**
 * The rows of an Installment Receipt, as it prints and as its PDF: the amount
 * paid and how, the total paid and the balance after it, and the hold date.
 */
export function installmentReceiptRows(
  layaway: Layaway,
  installment: Installment,
  number: string,
  customerName: string,
  productName: (productId: string) => string,
): ReceiptRow[] {
  return [
    { kind: "center", text: "VELKRA", bold: true },
    { kind: "center", text: "Comprobante interno" },
    {
      kind: "center",
      text: "No es factura de venta ni documento equivalente DIAN",
      bold: true,
    },
    { kind: "rule" },
    { kind: "pair", left: "Recibo de abono", right: number, bold: true },
    {
      kind: "pair",
      left: formatBogotaDate(installment.recordedAt),
      right: formatBogotaTime(installment.recordedAt),
    },
    { kind: "text", text: `Separado de ${customerName}` },
    { kind: "rule" },
    ...layaway.lines.flatMap((line): ReceiptRow[] => [
      { kind: "text", text: productName(line.productId) },
      {
        kind: "pair",
        left: `${line.quantity} x ${formatPesos(line.heldPrice)}`,
        right: formatPesos(line.quantity * line.heldPrice),
      },
    ]),
    {
      kind: "pair",
      left: "Total del separado",
      right: formatPesos(layaway.total),
    },
    { kind: "rule" },
    {
      kind: "pair",
      left: "ABONO",
      right: formatPesos(installment.amount),
      bold: true,
    },
    ...installment.payments.map(({ method, amount }): ReceiptRow => ({
      kind: "pair",
      left: methodName(method),
      right: formatPesos(amount),
    })),
    {
      kind: "pair",
      left: "Total abonado",
      right: formatPesos(installment.totalPaid),
    },
    {
      kind: "pair",
      left: "Saldo",
      right: formatPesos(Math.max(0, installment.balance)),
      bold: true,
    },
    { kind: "rule" },
    {
      kind: "text",
      text: `Precio guardado hasta ${formatCalendarDate(layaway.holdUntil)}`,
    },
    ...(installment.balance <= 0
      ? [{ kind: "text", text: "Separado pagado por completo" } as const]
      : []),
    { kind: "text", text: "El separado no aparta mercancía." },
    { kind: "rule" },
    { kind: "center", text: "Gracias por su abono" },
  ];
}
