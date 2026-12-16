import { receiptNumber } from "@velkra/core/receipts";
import type { Sale } from "@velkra/core/sales";
import {
  formatBogotaDate,
  formatBogotaTime,
  formatPesos,
} from "@velkra/ui/lib/format";

import { devicePrefixes } from "../../../adapters/enrollment";
import type { ReceiptRow } from "../../../adapters/receipt-pdf";

/**
 * A Sale's Sales Receipt number, as in "A-000123": its Device's Receipt
 * Prefix, "?" while this Device has not learned it, and its sequence.
 */
export function salesReceiptNumber(sale: Sale) {
  return receiptNumber(
    devicePrefixes(null)[sale.deviceId] ?? "?",
    sale.receiptSeq,
  );
}

/** A payment method's name: "Efectivo", or its Transfer Account's current name. */
export function methodName(method: Sale["payments"][number]["method"]) {
  return method === "cash" ? "Efectivo" : method.name;
}

/** What the lines were discounted from their Reference Prices, in total. */
function discounts(sale: Sale) {
  return sale.lines.reduce(
    (sum, line) =>
      sum + Math.max(0, line.referencePrice - line.unitPrice) * line.quantity,
    0,
  );
}

/** The rows of a Sale's Sales Receipt, as it prints and as its PDF. */
export function receiptRows(
  sale: Sale,
  number: string,
  productName: (productId: string) => string,
): ReceiptRow[] {
  const discounted = discounts(sale);
  return [
    { kind: "center", text: "VELKRA", bold: true },
    { kind: "center", text: "Comprobante interno" },
    {
      kind: "center",
      text: "No es factura de venta ni documento equivalente DIAN",
      bold: true,
    },
    { kind: "rule" },
    { kind: "pair", left: "Recibo de venta", right: number, bold: true },
    {
      kind: "pair",
      left: formatBogotaDate(sale.recordedAt),
      right: formatBogotaTime(sale.recordedAt),
    },
    { kind: "rule" },
    ...sale.lines.flatMap((line): ReceiptRow[] => [
      { kind: "text", text: productName(line.productId) },
      {
        kind: "pair",
        left: `${line.quantity} x ${formatPesos(line.unitPrice)}`,
        right: formatPesos(line.quantity * line.unitPrice),
      },
      // Each unit's serial, for a manufacturer warranty claim.
      ...line.serials.map((serial): ReceiptRow => ({
        kind: "text",
        text: `Serial ${serial}`,
      })),
      ...(line.pendingDelivery
        ? [{ kind: "text", text: "* Pendiente de entrega" } as const]
        : []),
    ]),
    { kind: "rule" },
    { kind: "pair", left: "TOTAL", right: formatPesos(sale.total), bold: true },
    ...sale.payments.map(({ method, amount }): ReceiptRow => ({
      kind: "pair",
      left: methodName(method),
      right: formatPesos(amount),
    })),
    // A Product Change's Sale is paid first by the line it replaced.
    ...(sale.changeOf
      ? [
          {
            kind: "pair",
            left: "Producto cambiado",
            right: formatPesos(sale.changeOf.credit),
          } as const,
        ]
      : []),
    // A converted Layaway's Installments paid it, each with its own receipt.
    ...(sale.layawayId
      ? [
          {
            kind: "pair",
            left: "Abonos del separado",
            right: formatPesos(sale.total),
          } as const,
        ]
      : []),
    ...(discounted > 0
      ? [
          {
            kind: "pair",
            left: "Descuentos",
            right: formatPesos(discounted),
          } as const,
        ]
      : []),
    ...(sale.fiscalDocumentReference
      ? [
          { kind: "rule" } as const,
          {
            kind: "text",
            text: `Documento fiscal: ${sale.fiscalDocumentReference}`,
          } as const,
        ]
      : []),
    { kind: "rule" },
    { kind: "center", text: "Gracias por su compra" },
  ];
}
