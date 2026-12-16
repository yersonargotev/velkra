/**
 * Access: Devices, their enrollment, and (later) Users and their sessions.
 */

/** The letters that start every receipt number a Device issues, as the "A" in "A-000123". */
export type ReceiptPrefix = string & { readonly __brand: "ReceiptPrefix" };

export type ReceiptPrefixResult =
  | { ok: true; prefix: ReceiptPrefix }
  | { ok: false; error: { kind: "ReceiptPrefixInvalid" } };

/**
 * Reads the receipt prefix the Administrator assigns to a Device: one to three
 * letters, A to Z, kept in capitals.
 */
export function parseReceiptPrefix(input: string): ReceiptPrefixResult {
  const prefix = input.trim().toUpperCase();
  return isReceiptPrefix(prefix)
    ? { ok: true, prefix }
    : { ok: false, error: { kind: "ReceiptPrefixInvalid" } };
}

function isReceiptPrefix(prefix: string): prefix is ReceiptPrefix {
  return /^[A-Z]{1,3}$/.test(prefix);
}
