/**
 * Pending Deliveries: paid Sale Lines whose units left Stock at Sale time but
 * stay at the Store until handed to the Customer. A User records who
 * delivered each one and when; until then it waits, however old: it never
 * expires.
 */
import { isRecord } from "../cash";
import type { Actor, BusinessEvent, Ports } from "../events";
import { listSales, reversedLines } from "./sales";

export const DELIVERY_RECORDED = "DeliveryRecorded";

/** One Sale Line to hand over, by its Sale and its place in it. */
export type DeliveryInput = { saleId: string; line: number };

export type PendingDelivery = DeliveryInput & {
  productId: string;
  quantity: number;
  /** The serial of each unit of a Serialized Product; empty for any other. */
  serials: string[];
  /** Who receives it. */
  customerId: string | null;
  /** Its Sale's place in its Device's receipt sequence. */
  receiptSeq: number;
  deviceId: string;
  soldAt: Date;
  /** Who handed it over, and when; null while it waits at the Store. */
  delivered: { by: string; at: Date } | null;
};

export type RecordDeliveryError =
  /** No Sale this Device holds has that line as a Pending Delivery. */
  { kind: "PendingDeliveryNotFound" } | { kind: "AlreadyDelivered" };

/**
 * Records that the User hands a Pending Delivery to its Customer now: the
 * User is who delivered it. Stock does not move again; it moved at Sale time.
 */
export async function recordDelivery(
  ports: Ports,
  actor: Actor,
  input: DeliveryInput,
): Promise<{ ok: true } | { ok: false; error: RecordDeliveryError }> {
  const pending = (await listPendingDeliveries(ports)).find(
    ({ saleId, line }) => saleId === input.saleId && line === input.line,
  );
  if (!pending)
    return { ok: false, error: { kind: "PendingDeliveryNotFound" } };
  if (pending.delivered)
    return { ok: false, error: { kind: "AlreadyDelivered" } };
  const payload: DeliveryInput = { saleId: pending.saleId, line: pending.line };
  await ports.events.append({
    id: ports.ids.next(),
    type: DELIVERY_RECORDED,
    domain: "sales",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: ports.clock.now(),
    authorization: null,
  });
  return { ok: true };
}

/**
 * Every Pending Delivery, delivered or not, by age: the oldest Sale first.
 * None expires, but a Sale Reversal of a line not yet delivered settles it:
 * nothing is left to hand over.
 */
export async function listPendingDeliveries(
  ports: Pick<Ports, "events">,
): Promise<PendingDelivery[]> {
  const [sales, deliveries] = await Promise.all([
    listSales(ports),
    ports.events.ofType(DELIVERY_RECORDED),
  ]);
  // Two Devices may record the same delivery offline: the earliest stands.
  const delivered = new Map<string, { by: string; at: Date }>();
  for (const event of deliveries.toSorted(
    (a, b) => a.deviceTime.getTime() - b.deviceTime.getTime(),
  )) {
    const key = deliveryKey(deliveryRecorded(event));
    if (!delivered.has(key))
      delivered.set(key, { by: event.userId, at: event.deviceTime });
  }
  return sales
    .flatMap((sale) => {
      const undone = reversedLines(sale);
      return sale.lines.flatMap((saleLine, line): PendingDelivery[] => {
        const handed =
          delivered.get(deliveryKey({ saleId: sale.id, line })) ?? null;
        return saleLine.pendingDelivery && (handed || !undone.has(line))
          ? [
              {
                saleId: sale.id,
                line,
                productId: saleLine.productId,
                quantity: saleLine.quantity,
                serials: saleLine.serials,
                customerId: sale.customerId,
                receiptSeq: sale.receiptSeq,
                deviceId: sale.deviceId,
                soldAt: sale.recordedAt,
                delivered: handed,
              },
            ]
          : [];
      });
    })
    .toSorted((a, b) => a.soldAt.getTime() - b.soldAt.getTime());
}

function deliveryKey({ saleId, line }: DeliveryInput) {
  return `${saleId}:${line}`;
}

// Payloads arrive through sync from other Devices, so they are checked.
function deliveryRecorded(event: BusinessEvent): DeliveryInput {
  const { payload } = event;
  if (
    isRecord(payload) &&
    typeof payload.saleId === "string" &&
    Number.isSafeInteger(payload.line)
  )
    return { saleId: payload.saleId, line: Number(payload.line) };
  throw new Error(`Business Event ${event.id} is not a valid delivery.`);
}
