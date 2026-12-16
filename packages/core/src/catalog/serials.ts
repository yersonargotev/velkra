/**
 * Serials: the manufacturer serial of each unit of a Serialized Product. A
 * unit's serial may stay pending until it is sold; counts and Sales read the
 * serials typed for a Product's units the same way.
 */

/**
 * A unit's serial as kept: trimmed and in capitals, so "lg300-4412 " is
 * "LG300-4412". A blank serial is a pending one.
 */
export function normalizeSerial(typed: string) {
  return typed.trim().toUpperCase();
}

export type UnitSerialsError =
  /** A Product counted and sold by quantity takes no serials. */
  | { kind: "ProductNotSerialized"; productId: string }
  | { kind: "MoreSerialsThanUnits"; productId: string }
  | { kind: "SerialRepeated"; serial: string };

/**
 * The serials typed for some units of one Product, as kept, blank ones left
 * out as pending: none for a Product that is not Serialized, at most one per
 * unit, and none twice.
 */
export function unitSerials(
  product: { id: string; serialized: boolean },
  units: number,
  typed: readonly string[] = [],
): { ok: true; serials: string[] } | { ok: false; error: UnitSerialsError } {
  const serials = typed.map(normalizeSerial).filter(Boolean);
  const productId = product.id;
  if (!product.serialized && serials.length > 0)
    return { ok: false, error: { kind: "ProductNotSerialized", productId } };
  if (serials.length > units)
    return { ok: false, error: { kind: "MoreSerialsThanUnits", productId } };
  const repeated = serials.find((serial, i) => serials.indexOf(serial) < i);
  if (repeated !== undefined)
    return { ok: false, error: { kind: "SerialRepeated", serial: repeated } };
  return { ok: true, serials };
}

/**
 * Whether a synced payload's serials are a list of serials, or absent, as
 * in records made before serials were kept.
 */
export function isStoredSerials(value: unknown): value is string[] | undefined {
  return (
    value === undefined ||
    (Array.isArray(value) &&
      value.every((serial) => typeof serial === "string"))
  );
}
