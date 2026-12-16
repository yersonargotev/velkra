/**
 * Refunds: money handed back to a Customer from the Register, in cash or
 * from one Transfer Account. What is owed is recorded by the record that owes
 * it, a Sale Reversal or a Layaway, and stays pending until the
 * Administrator records the Refund paid; only then does money leave the
 * Register.
 */
import {
  accountsById,
  isPaymentMethod,
  isRecord,
  type Named,
  namedMethod,
  type PaymentMethod,
  storedMethod,
  usable,
} from "../cash";
import type { Actor, BusinessEvent, Ports } from "../events";
import { isPesos, type Pesos } from "../money";

export const REFUND_PAID = "RefundPaid";

/** A Refund handed over: from which payment method, how much, and when. */
export type RefundPayment = {
  id: string;
  /** The id of the record that owed it: a Sale Reversal, or a Layaway. */
  owedBy: string;
  method: "cash" | Named;
  amount: Pesos;
  recordedAt: Date;
  recordedBy: string;
  deviceId: string;
};

type RefundPaid = { owedBy: string; method: PaymentMethod; amount: Pesos };

/** Every Refund paid, oldest first in Device time, naming Transfer Accounts as they are named now. */
export async function listRefundPayments(
  ports: Pick<Ports, "events">,
): Promise<RefundPayment[]> {
  const [events, accounts] = await Promise.all([
    ports.events.ofType(REFUND_PAID),
    accountsById(ports),
  ]);
  return events
    .map((event) => toRefundPayment(event, accounts))
    .toSorted(
      (a, b) =>
        a.recordedAt.getTime() - b.recordedAt.getTime() ||
        a.id.localeCompare(b.id),
    );
}

/**
 * Records a Refund paid from cash or an active Transfer Account. The domain
 * that owes it calls this once it has checked that the Administrator pays
 * exactly what is owed.
 */
export async function appendRefundPayment(
  ports: Ports,
  actor: Actor,
  input: { owedBy: string; amount: Pesos; method: PaymentMethod },
): Promise<
  | { ok: true; refund: RefundPayment }
  | { ok: false; error: { kind: "TransferAccountUnavailable" } }
> {
  const accounts = await accountsById(ports);
  if (!isPaymentMethod(input.method) || !usable(input.method, accounts))
    return { ok: false, error: { kind: "TransferAccountUnavailable" } };
  const payload: RefundPaid = {
    owedBy: input.owedBy,
    method: storedMethod(input.method),
    amount: input.amount,
  };
  const event = await ports.events.append({
    id: ports.ids.next(),
    type: REFUND_PAID,
    domain: "sales",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: ports.clock.now(),
    authorization: null,
  });
  return { ok: true, refund: toRefundPayment(event, accounts) };
}

function toRefundPayment(
  event: BusinessEvent,
  accounts: Awaited<ReturnType<typeof accountsById>>,
): RefundPayment {
  const { owedBy, method, amount } = refundPaid(event);
  return {
    id: event.id,
    owedBy,
    method: namedMethod(method, accounts, event.id),
    amount,
    recordedAt: event.deviceTime,
    recordedBy: event.userId,
    deviceId: event.deviceId,
  };
}

// Payloads arrive through sync from other Devices, so they are checked.
function refundPaid(event: BusinessEvent): RefundPaid {
  const { payload } = event;
  if (
    isRecord(payload) &&
    typeof payload.owedBy === "string" &&
    isPaymentMethod(payload.method) &&
    isPesos(payload.amount)
  )
    return {
      owedBy: payload.owedBy,
      method: storedMethod(payload.method),
      amount: payload.amount,
    };
  throw new Error(`Business Event ${event.id} is not a valid Refund.`);
}
