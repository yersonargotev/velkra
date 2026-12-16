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
  /** The record that owed it: a Sale Reversal, or a Layaway. */
  refundId: string;
  method: "cash" | Named;
  amount: Pesos;
  recordedAt: Date;
  recordedBy: string;
  deviceId: string;
};

type RefundPaid = { refundId: string; method: PaymentMethod; amount: Pesos };

/** Every Refund paid, oldest first in Device time, naming Transfer Accounts as they are named now. */
export async function listRefundPayments(
  ports: Pick<Ports, "events">,
): Promise<RefundPayment[]> {
  const [events, accounts] = await Promise.all([
    ports.events.ofType(REFUND_PAID),
    accountsById(ports),
  ]);
  return events
    .map((event) => {
      const { refundId, method, amount } = refundPaid(event);
      return {
        id: event.id,
        refundId,
        method: namedMethod(method, accounts, event.id),
        amount,
        recordedAt: event.deviceTime,
        recordedBy: event.userId,
        deviceId: event.deviceId,
      };
    })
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
  input: { refundId: string; amount: Pesos; method: PaymentMethod },
): Promise<
  | { ok: true; refund: RefundPayment }
  | { ok: false; error: { kind: "TransferAccountUnavailable" } }
> {
  const accounts = await accountsById(ports);
  if (!isPaymentMethod(input.method) || !usable(input.method, accounts))
    return { ok: false, error: { kind: "TransferAccountUnavailable" } };
  const payload: RefundPaid = {
    refundId: input.refundId,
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
  return {
    ok: true,
    refund: {
      id: event.id,
      refundId: payload.refundId,
      method: namedMethod(payload.method, accounts, event.id),
      amount: payload.amount,
      recordedAt: event.deviceTime,
      recordedBy: event.userId,
      deviceId: event.deviceId,
    },
  };
}

// Payloads arrive through sync from other Devices, so they are checked.
function refundPaid(event: BusinessEvent): RefundPaid {
  const { payload } = event;
  if (
    isRecord(payload) &&
    typeof payload.refundId === "string" &&
    isPaymentMethod(payload.method) &&
    isPesos(payload.amount)
  )
    return {
      refundId: payload.refundId,
      method: storedMethod(payload.method),
      amount: payload.amount,
    };
  throw new Error(`Business Event ${event.id} is not a valid Refund.`);
}
