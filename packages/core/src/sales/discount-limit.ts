/**
 * The Discount Limit: the largest Discount, as a percentage of a line's
 * Reference Price, that a Seller gives without an Authorization. The
 * Administrator sets one for the whole Store; until then it is zero.
 */
import type { Actor, BusinessEvent, Ports } from "../events";

export const DISCOUNT_LIMIT_SET = "DiscountLimitSet";

export type SetDiscountLimitError =
  | { kind: "AdministratorOnly" }
  /** A whole percentage from 0 to 100. */
  | { kind: "PercentInvalid" };

type DiscountLimitSet = { percent: number };

function isPercent(value: unknown): value is number {
  return (
    Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= 100
  );
}

/** The Administrator sets the Store-wide Discount Limit, from then on. */
export async function setDiscountLimit(
  { events, clock, ids }: Ports,
  actor: Actor,
  input: { percent: number },
): Promise<{ ok: true } | { ok: false; error: SetDiscountLimitError }> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const { percent } = input;
  if (!isPercent(percent))
    return { ok: false, error: { kind: "PercentInvalid" } };

  const payload: DiscountLimitSet = { percent };
  await events.append({
    id: ids.next(),
    type: DISCOUNT_LIMIT_SET,
    domain: "sales",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: clock.now(),
    authorization: null,
  });
  return { ok: true };
}

/** The Discount Limit in effect, as a percentage: the last one set, or zero. */
export async function discountLimit({
  events,
}: Pick<Ports, "events">): Promise<number> {
  const set = (await events.ofType(DISCOUNT_LIMIT_SET)).at(-1);
  return set ? discountLimitSet(set).percent : 0;
}

/**
 * Whether a unit agreed at `unitPrice` gives more Discount than `limit`
 * percent of its Reference Price. Compared in whole numbers, so a Discount
 * of exactly the limit is within it.
 */
export function beyondDiscountLimit(
  referencePrice: number,
  unitPrice: number,
  limit: number,
) {
  return (referencePrice - unitPrice) * 100 > limit * referencePrice;
}

function discountLimitSet(event: BusinessEvent): DiscountLimitSet {
  const { payload } = event;
  // Payloads arrive through sync from other Devices, so they are checked.
  if (
    typeof payload === "object" &&
    payload !== null &&
    "percent" in payload &&
    isPercent(payload.percent)
  )
    return { percent: payload.percent };
  throw new Error(`Business Event ${event.id} is not a valid Discount Limit.`);
}
