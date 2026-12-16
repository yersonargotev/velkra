import type { Named } from "@velkra/core/cash";
import type { Installment, Layaway, LayawayState } from "@velkra/core/layaways";
import { receiptNumber } from "@velkra/core/receipts";

import { devicePrefixes } from "../../../adapters/enrollment";

/** What each state is called on screen. */
export const STATE_LABELS: Record<LayawayState, string> = {
  active: "Activo",
  expired: "Vencido",
  paidInFull: "Pagado",
  completed: "Completado",
  cancelled: "Cancelado",
};

/**
 * An Installment Receipt's or Sales Receipt's number, as in "A-000002": its
 * Device's Receipt Prefix, "?" while this Device has not learned it, and its
 * place in the sequence both share.
 */
export function receiptNumberOf(
  receipt: Pick<Installment, "deviceId" | "receiptSeq">,
) {
  return receiptNumber(
    devicePrefixes(null)[receipt.deviceId] ?? "?",
    receipt.receiptSeq,
  );
}

/** A payment method's name: "Efectivo", or its Transfer Account's current name. */
export function methodName(method: "cash" | Named) {
  return method === "cash" ? "Efectivo" : method.name;
}

/** The products held, as "Nevera Haceb, 2 x Licuadora Oster". */
export function productsLine(
  layaway: Layaway,
  productName: (productId: string) => string,
) {
  return layaway.lines
    .map((line) =>
      line.quantity === 1
        ? productName(line.productId)
        : `${line.quantity} x ${productName(line.productId)}`,
    )
    .join(", ");
}
