/**
 * The Discount Limit: the largest Discount, as a percentage of a line's
 * Reference Price, that a Seller gives without an Authorization. The
 * Administrator sets one for the whole Store; until then it is zero.
 */
import { listUsers } from "../access";
import type { Actor, Authorization, BusinessEvent, Ports } from "../events";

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

/** A Seller's lines give more Discount than the Discount Limit, and no Administrator authorized them. */
export type DiscountBeyondLimit = {
  kind: "DiscountBeyondLimit";
  limit: number;
  productIds: string[];
};

/**
 * A Seller's lines beyond the Discount Limit, on a Sale or a Layaway, need an
 * Administrator's Authorization, which the record then keeps; the
 * Administrator's own never do.
 */
export async function discountAuthorization(
  ports: Pick<Ports, "events">,
  actor: Actor,
  lines: readonly {
    productId: string;
    referencePrice: number;
    unitPrice: number;
  }[],
): Promise<
  | { ok: true; authorization: Authorization | null }
  | { ok: false; error: DiscountBeyondLimit }
> {
  if (actor.role === "administrator") return { ok: true, authorization: null };
  const limit = await discountLimit(ports);
  const productIds = lines
    .filter((line) =>
      beyondDiscountLimit(line.referencePrice, line.unitPrice, limit),
    )
    .map((line) => line.productId);
  if (productIds.length === 0) return { ok: true, authorization: null };
  const reason = actor.authorization?.reason.trim();
  const authorizedBy = actor.authorization?.authorizedBy;
  const byAdministrator = (await listUsers(ports)).some(
    (user) => user.id === authorizedBy && user.role === "administrator",
  );
  if (reason && authorizedBy && byAdministrator)
    return { ok: true, authorization: { authorizedBy, reason } };
  return {
    ok: false,
    error: { kind: "DiscountBeyondLimit", limit, productIds },
  };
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
