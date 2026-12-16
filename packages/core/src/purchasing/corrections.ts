/**
 * Corrections of a Purchase, the Administrator's alone. A Supplier Return
 * sends products from a Purchase back to its Supplier: they leave Stock and
 * lower that Purchase's Payable by what they cost, never below zero. Money
 * the Supplier hands back beyond the Payable is not owed to the Store in
 * Velkra: it enters only when received, as Other Income, and a replacement is
 * a new Purchase. A void cancels a Purchase recorded by mistake, with a
 * reason, so it can be recorded again: it stays listed, its units still in
 * Stock leave it, its Payable closes with what was paid held as the
 * Supplier's advance (less what its returns left the Supplier owing back),
 * and earlier Sales keep their Product Cost. A void that
 * would take known Stock below zero is refused: the difference is a Stock
 * Adjustment instead.
 *
 * Stock folds Purchases, so these commands read it through `readStock`
 * rather than from the Stock domain.
 */
import type { Actor, Ports } from "../events";
import type { Pesos } from "../money";
import { ledger, returnValue } from "./payments";
import {
  listPurchases,
  type Purchase,
  PURCHASE_VOIDED,
  type PurchaseVoided,
  SUPPLIER_RETURN_RECORDED,
  type SupplierReturnRecorded,
  type UnitsOut,
} from "./purchases";
import { append, pesos } from "./records";

/** A Product's Stock, as the Stock ledger folds it. */
export type StockOnHand = {
  productId: string;
  /** Null while the Product is an Uncounted Product. */
  quantity: number | null;
  /** The known serials of its units in Stock. */
  serials: readonly string[];
};

/** Reads every Product's current Stock, such as Stock's `listStock`. */
export type ReadStock = () => Promise<readonly StockOnHand[]>;

export type SupplierReturnInput = {
  purchaseId: string;
  /** Each Product sent back, at most once. */
  lines: {
    productId: string;
    quantity: number;
    /** The serials of the units sent back; a unit received without one names none. */
    serials?: readonly string[];
  }[];
};

export type RecordSupplierReturnError =
  | { kind: "AdministratorOnly" }
  | { kind: "PurchaseNotFound" }
  | { kind: "PurchaseVoided" }
  | { kind: "NothingReturned" }
  | { kind: "QuantityNotWholeNumber" }
  | { kind: "ProductNotInPurchase" }
  | { kind: "ProductReturnedTwice" }
  /** More units than the Purchase received and has not sent back already. */
  | { kind: "MoreThanReceived"; productId: string; left: number }
  /** Not a serial this Purchase received, or that unit is no longer in Stock. */
  | { kind: "SerialNotReturnable"; serial: string }
  /** A unit received with its serial is sent back by naming it. */
  | { kind: "SerialMissing"; productId: string }
  | { kind: "MoreSerialsThanUnits" };

/** What a Supplier Return did to its Purchase's Payable. */
export type SupplierReturnOutcome = {
  /** The id of the event that recorded it. */
  id: string;
  /** What the products sent back cost; null while the Purchase is pending costs. */
  value: Pesos | null;
  /** What it took off the Payable. */
  credited: Pesos;
  /**
   * What the products cost beyond the Payable's balance: the Supplier owes it
   * back, and it enters only when received, as Other Income.
   */
  beyondPayable: Pesos;
};

export type VoidPurchaseError =
  | { kind: "AdministratorOnly" }
  | { kind: "PurchaseNotFound" }
  | { kind: "AlreadyVoided" }
  | { kind: "ReasonMissing" }
  /**
   * Taking its units out would leave these Products' known Stock below zero:
   * a Stock Adjustment records the difference instead.
   */
  | {
      kind: "StockWouldGoNegative";
      products: { productId: string; stock: number; removing: number }[];
    };

/**
 * The Administrator sends products from a Purchase back to its Supplier.
 * They leave Stock at once, and the Purchase's Payable drops by what they
 * cost, never below zero.
 */
export async function recordSupplierReturn(
  ports: Ports,
  actor: Actor,
  input: SupplierReturnInput,
  readStock: ReadStock,
): Promise<
  | { ok: true; supplierReturn: SupplierReturnOutcome }
  | { ok: false; error: RecordSupplierReturnError }
> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const purchase = await findPurchase(ports, input.purchaseId);
  if (!purchase) return { ok: false, error: { kind: "PurchaseNotFound" } };
  if (purchase.voided) return { ok: false, error: { kind: "PurchaseVoided" } };
  if (input.lines.length === 0)
    return { ok: false, error: { kind: "NothingReturned" } };

  const left = new Map(
    unitsNotReturned(purchase).map((line) => [line.productId, line]),
  );
  const inStock = new Map(
    (await readStock()).map(({ productId, serials }) => [
      productId,
      new Set(serials),
    ]),
  );
  const seen = new Set<string>();
  const lines: UnitsOut[] = [];
  for (const line of input.lines) {
    const { productId, quantity } = line;
    if (!Number.isSafeInteger(quantity) || quantity <= 0)
      return { ok: false, error: { kind: "QuantityNotWholeNumber" } };
    const received = left.get(productId);
    if (!received)
      return { ok: false, error: { kind: "ProductNotInPurchase" } };
    if (seen.has(productId))
      return { ok: false, error: { kind: "ProductReturnedTwice" } };
    seen.add(productId);
    if (quantity > received.quantity)
      return {
        ok: false,
        error: { kind: "MoreThanReceived", productId, left: received.quantity },
      };
    const serials = [
      ...new Set((line.serials ?? []).map((s) => s.trim().toUpperCase())),
    ].filter(Boolean);
    if (serials.length > quantity)
      return { ok: false, error: { kind: "MoreSerialsThanUnits" } };
    for (const serial of serials)
      if (
        !received.serials.includes(serial) ||
        !inStock.get(productId)?.has(serial)
      )
        return { ok: false, error: { kind: "SerialNotReturnable", serial } };
    if (quantity - serials.length > received.withoutSerial)
      return { ok: false, error: { kind: "SerialMissing", productId } };
    lines.push({ productId, quantity, serials });
  }

  const payload: SupplierReturnRecorded = { purchaseId: purchase.id, lines };
  const event = await append(ports, actor, SUPPLIER_RETURN_RECORDED, payload);
  const credited =
    (await ledger(ports)).payables
      .get(purchase.id)
      ?.returns.find(({ id }) => id === event.id)?.credited ?? pesos(0);
  const value = purchase.pendingCosts ? null : returnValue(purchase, lines);
  return {
    ok: true,
    supplierReturn: {
      id: event.id,
      value,
      credited,
      beyondPayable: pesos((value ?? 0) - credited),
    },
  };
}

/**
 * The Administrator voids a Purchase with a reason, to record it again. It
 * stays listed as voided; its units not already returned leave Stock, and its
 * Payable closes with what was paid held as the Supplier's advance.
 * `heldAsAdvance` is that amount.
 */
export async function voidPurchase(
  ports: Ports,
  actor: Actor,
  input: { purchaseId: string; reason: string },
  readStock: ReadStock,
): Promise<
  { ok: true; heldAsAdvance: Pesos } | { ok: false; error: VoidPurchaseError }
> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const purchase = await findPurchase(ports, input.purchaseId);
  if (!purchase) return { ok: false, error: { kind: "PurchaseNotFound" } };
  if (purchase.voided) return { ok: false, error: { kind: "AlreadyVoided" } };
  const reason = input.reason.trim();
  if (!reason) return { ok: false, error: { kind: "ReasonMissing" } };

  const lines = unitsNotReturned(purchase)
    .filter(({ quantity }) => quantity > 0)
    .map(({ productId, quantity, serials }) => ({
      productId,
      quantity,
      serials,
    }));
  const stock = new Map(
    (await readStock()).map(({ productId, quantity }) => [productId, quantity]),
  );
  const negative = lines.flatMap(({ productId, quantity }) => {
    const current = stock.get(productId) ?? null;
    return current !== null && current < quantity
      ? [{ productId, stock: current, removing: quantity }]
      : [];
  });
  if (negative.length > 0)
    return {
      ok: false,
      error: { kind: "StockWouldGoNegative", products: negative },
    };

  const payload: PurchaseVoided = { reason, lines };
  await append(ports, actor, PURCHASE_VOIDED, payload, purchase.id);
  const voided = (await ledger(ports)).payables.get(purchase.id)?.voided;
  return { ok: true, heldAsAdvance: voided?.heldAsAdvance ?? pesos(0) };
}

async function findPurchase(ports: Pick<Ports, "events">, purchaseId: string) {
  return (await listPurchases(ports)).find(({ id }) => id === purchaseId);
}

/**
 * Each line's units not yet sent back to the Supplier: how many, the serials
 * among them, and how many of them were received without a serial.
 */
export function unitsNotReturned(purchase: Purchase) {
  return purchase.lines.map(({ productId, quantity, serials }) => {
    const returned = purchase.returns.flatMap(({ lines }) =>
      lines.filter((line) => line.productId === productId),
    );
    const returnedSerials = new Set(returned.flatMap((line) => line.serials));
    const sent = returned.reduce((sum, line) => sum + line.quantity, 0);
    const sentWithoutSerial = returned.reduce(
      (sum, line) => sum + line.quantity - line.serials.length,
      0,
    );
    return {
      productId,
      quantity: quantity - sent,
      serials: serials.filter((serial) => !returnedSerials.has(serial)),
      withoutSerial: quantity - serials.length - sentWithoutSerial,
    };
  });
}
