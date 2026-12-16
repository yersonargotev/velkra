import type { DueStatus, PayablePayment } from "@velkra/core/purchasing";

/** A due marker's text and look, or null when the Payable is due later. */
export function dueMarker(
  due: DueStatus,
): { text: string; tone: string } | null {
  if (due.kind === "overdue")
    return {
      text: `Vencida hace ${due.days === 1 ? "1 día" : `${due.days} días`}`,
      tone: "bg-bad-soft text-bad",
    };
  if (due.kind === "dueSoon")
    return {
      text:
        due.days === 0
          ? "Vence hoy"
          : due.days === 1
            ? "Vence mañana"
            : `Vence en ${due.days} días`,
      tone: "bg-warn-soft text-warn",
    };
  if (due.kind === "undated")
    return { text: "Sin fecha", tone: "bg-sunk text-quiet" };
  return null;
}

/** Where a payment toward a Payable came from, as "Efectivo", "Nequi", "Fuera de caja · Marta", or "Anticipo aplicado". */
export function paymentSourceLabel(source: PayablePayment["source"]) {
  if (source.kind === "advance") return "Anticipo aplicado";
  if (source.kind === "outside") return `Fuera de caja · ${source.paidBy}`;
  return source.method === "cash" ? "Efectivo" : source.method.name;
}
