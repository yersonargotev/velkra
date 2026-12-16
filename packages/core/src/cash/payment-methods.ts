/**
 * How money enters or leaves the Register: in cash, or through one of the
 * Store's Transfer Accounts.
 */
import type { Ports } from "../events";
import { transferAccounts } from "./lists";
import type { NamedItem } from "./named-list";

/** Cash, or one Transfer Account by id. */
export type PaymentMethod = "cash" | { transferAccountId: string };

/** A category or Transfer Account by id, with its current name. */
export type Named = { id: string; name: string };

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isPaymentMethod(value: unknown): value is PaymentMethod {
  return (
    value === "cash" ||
    (isRecord(value) && typeof value.transferAccountId === "string")
  );
}

/** Whether two methods are the same: both cash, or the same Transfer Account. */
export function sameMethod(a: PaymentMethod, b: PaymentMethod) {
  return a === "cash" || b === "cash"
    ? a === b
    : a.transferAccountId === b.transferAccountId;
}

/** The method as a payload records it, with nothing but its Transfer Account's id. */
export function storedMethod(method: PaymentMethod): PaymentMethod {
  return method === "cash"
    ? "cash"
    : { transferAccountId: method.transferAccountId };
}

export function byId(items: NamedItem[]) {
  return new Map(items.map((item) => [item.id, item]));
}

/** Every Transfer Account, active or not, by id. */
export async function accountsById(ports: Pick<Ports, "events">) {
  return byId(await transferAccounts.list(ports));
}

/** Whether a new record may use the method: cash, or an active Transfer Account. */
export function usable(
  method: PaymentMethod,
  accounts: Map<string, NamedItem>,
) {
  return (
    method === "cash" || accounts.get(method.transferAccountId)?.active === true
  );
}

/**
 * The item a record names, as named now. Its creation syncs with or before
 * the first record that names it, so a missing one is a broken record.
 */
export function named(item: NamedItem | undefined, recordId: string): Named {
  if (!item)
    throw new Error(`Record ${recordId} names an unknown category or account.`);
  return { id: item.id, name: item.name };
}

/** The method a record names, with its Transfer Account's current name. */
export function namedMethod(
  method: PaymentMethod,
  accounts: Map<string, NamedItem>,
  recordId: string,
): "cash" | Named {
  return method === "cash"
    ? "cash"
    : named(accounts.get(method.transferAccountId), recordId);
}
