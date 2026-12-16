/**
 * Corrections of Sales: the Administrator reverses a whole Sale or some of its
 * lines with a reason, recorded beside the Sale, choosing for each line
 * whether its units came back sellable to Stock. What the reversed lines were
 * paid is owed to the Customer as a pending Refund until she records it paid;
 * a Sale from a Layaway owes nothing, since its Installments stay on the
 * Layaway, which is Paid in full again.
 */
import type { PaymentMethod } from "../cash";
import type { Actor, Ports } from "../events";
import { appendRefundPayment, type RefundPayment } from "./refunds";
import {
  listSales,
  reversedLines,
  type Sale,
  SALE_REVERSED,
  type SaleReversal,
} from "./sales";

export type ReverseSaleInput = {
  saleId: string;
  reason: string;
  /** Each line reversed, by its place in the Sale. */
  lines: readonly {
    line: number;
    /** Whether its units came back sellable and return to Stock. */
    restock: boolean;
  }[];
};

export type ReverseSaleError =
  /** Only the Administrator reverses Sales. */
  | { kind: "AdministratorOnly" }
  | { kind: "SaleNotFound" }
  | { kind: "ReasonMissing" }
  | { kind: "NoLines" }
  | { kind: "LineNotFound" }
  | { kind: "LineRepeated" }
  /** A Sale Reversal already undid the line. */
  | { kind: "LineAlreadyReversed" }
  /** A Sale from a Layaway is reversed whole, returning the Layaway to Paid in full. */
  | { kind: "LayawaySaleReversedWhole" };

export type PayRefundError =
  /** Only the Administrator hands money back. */
  | { kind: "AdministratorOnly" }
  /** No Sale Reversal this Device knows owes that Refund. */
  | { kind: "RefundNotFound" }
  | { kind: "RefundAlreadyPaid" }
  | { kind: "TransferAccountUnavailable" };

/**
 * Reverses some or all of a Sale's lines with a reason, or rejects it without
 * recording anything. The Sale stays as recorded; each line's units return to
 * Stock only when she says they came back sellable.
 */
export async function reverseSale(
  ports: Ports,
  actor: Actor,
  input: ReverseSaleInput,
): Promise<
  | { ok: true; sale: Sale; reversal: SaleReversal }
  | { ok: false; error: ReverseSaleError }
> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const sale = (await listSales(ports)).find(({ id }) => id === input.saleId);
  if (!sale) return { ok: false, error: { kind: "SaleNotFound" } };
  const reason = input.reason.trim();
  if (!reason) return { ok: false, error: { kind: "ReasonMissing" } };
  if (input.lines.length === 0)
    return { ok: false, error: { kind: "NoLines" } };
  const undone = reversedLines(sale);
  const chosen = new Set<number>();
  for (const { line } of input.lines) {
    if (!Number.isSafeInteger(line) || !sale.lines[line])
      return { ok: false, error: { kind: "LineNotFound" } };
    if (chosen.has(line)) return { ok: false, error: { kind: "LineRepeated" } };
    if (undone.has(line))
      return { ok: false, error: { kind: "LineAlreadyReversed" } };
    chosen.add(line);
  }
  if (sale.layawayId !== null && chosen.size + undone.size < sale.lines.length)
    return { ok: false, error: { kind: "LayawaySaleReversedWhole" } };

  const event = await ports.events.append({
    id: ports.ids.next(),
    type: SALE_REVERSED,
    domain: "sales",
    payload: {
      saleId: sale.id,
      reason,
      lines: input.lines.map(({ line, restock }) => {
        const { productId, quantity, serials } = sale.lines[line] ?? {
          productId: "",
          quantity: 0,
          serials: [],
        };
        return { line, productId, quantity, serials, restock };
      }),
    },
    corrects: sale.id,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: ports.clock.now(),
    authorization: null,
  });
  const reversed = (await listSales(ports)).find(({ id }) => id === sale.id);
  const reversal = reversed?.reversals.find(({ id }) => id === event.id);
  if (!reversed || !reversal)
    throw new Error("The Sale Reversal was not stored.");
  return { ok: true, sale: reversed, reversal };
}

/**
 * Records a Sale Reversal's pending Refund as handed to the Customer, all of
 * it, from cash or one active Transfer Account: only now does the money leave
 * the Register.
 */
export async function payRefund(
  ports: Ports,
  actor: Actor,
  input: { reversalId: string; method: PaymentMethod },
): Promise<
  { ok: true; refund: RefundPayment } | { ok: false; error: PayRefundError }
> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const reversal = (await listSales(ports))
    .flatMap((sale) => sale.reversals)
    .find(({ id }) => id === input.reversalId);
  if (!reversal || reversal.refund <= 0)
    return { ok: false, error: { kind: "RefundNotFound" } };
  if (reversal.refundPaid)
    return { ok: false, error: { kind: "RefundAlreadyPaid" } };
  return appendRefundPayment(ports, actor, {
    refundId: reversal.id,
    amount: reversal.refund,
    method: input.method,
  });
}
