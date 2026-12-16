import type { CashMovement, CashMovementKind } from "@velkra/core/cash";

/** Each kind's name, as the screens show it. */
export const KIND_LABELS: Record<CashMovementKind, string> = {
  workerPayment: "Pago a trabajador",
  ownerWithdrawal: "Retiro de la dueña",
  ownerContribution: "Aporte de la dueña",
  internalTransfer: "Traslado",
  otherIncome: "Otro ingreso",
};

/** A payment method's name: "Efectivo", or its Transfer Account's current name. */
export function methodName(method: "cash" | { name: string }) {
  return method === "cash" ? "Efectivo" : method.name;
}

/** Whether the money leaves the Register, enters it, or moves within it. */
export function direction(movement: Pick<CashMovement, "from" | "to">) {
  if (movement.from && movement.to) return "within";
  return movement.from ? "out" : "in";
}
