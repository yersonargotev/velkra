/**
 * Product Cost: what the Store paid for the units a Sale Line sells, fixed
 * on the line when the Sale is made. A serialized unit carries the exact
 * cost of the Purchase that received its serial. Any other unit, and a
 * serialized one whose serial no Purchase received, costs the weighted
 * average of the Product's units in Stock with a known cost: Purchases
 * raise and reweigh it, Sales draw units from it, and Stock Adjustments
 * leave it alone. Once Sales take those units to zero or below, the average
 * restarts from the next Purchase's cost. A voided Purchase takes no part,
 * and a Supplier Return draws its units out as a Sale does. Units received without costs take
 * no part until the Administrator completes them; a Sale of such units
 * waits for that Purchase and is filled once, when its costs are completed.
 * The Stock counted by the Opening State takes part at the unit cost the
 * Administrator gave it then, as if a Purchase had received it; without one,
 * it takes no part.
 */
import { isPesos, type Pesos } from "../money";
import type { OpeningCosts, Purchase } from "../purchasing";

/** A Sale Line's Product Cost as recorded with it. */
export type StoredCost = {
  /** What the units with a known cost cost together, in whole pesos. */
  known: Pesos;
  /** Units from Purchases pending costs, each to take its Purchase's unit cost. */
  pending: { purchaseId: string; units: number }[];
  /** Units no record gives a cost. */
  unknown: number;
};

/** A cost per unit as an exact fraction of pesos, so money never goes through floating point. */
type UnitCost = { pesos: bigint; units: bigint };

/** One Product's running average. */
type Average = {
  /** Null until a Purchase gives one, or after one without costs restarts it. */
  cost: UnitCost | null;
  /** Units in Stock the average covers; zero or below once Sales take them all. */
  units: number;
  /** The Purchase pending costs it restarted from, while it has no cost. */
  pendingPurchaseId: string | null;
};

/** What a Sale already recorded moves, for the averages. */
type SoldLine = { productId: string; quantity: number };

/** Each Purchase's unit cost per Product, by Purchase id; null while pending costs. */
export type PurchaseCosts = ReadonlyMap<
  string,
  ReadonlyMap<string, Pesos | null>
>;

/** Units entering Stock with their cost: a Purchase's, or the Opening State's. */
type Received = {
  lines: readonly {
    productId: string;
    quantity: number;
    unitCost: Pesos | null;
    serials: readonly string[];
  }[];
};

/**
 * Fixes the Product Cost of new Sale Lines from the Purchases, the Opening
 * State's unit costs, and earlier Sales this Device knows, folded in Device
 * time.
 */
export function lineCoster(
  purchases: readonly Purchase[],
  sales: readonly { at: Date; id: string; lines: readonly SoldLine[] }[],
  openingCosts: readonly OpeningCosts[],
) {
  const averages = new Map<string, Average>();
  const average = (productId: string) => {
    let found = averages.get(productId);
    if (!found) {
      found = { cost: null, units: 0, pendingPurchaseId: null };
      averages.set(productId, found);
    }
    return found;
  };
  // Each received serial's latest Purchase: its unit cost, null while pending.
  const serials = new Map<
    string,
    { purchaseId: string; unitCost: Pesos | null }
  >();
  // A voided Purchase, and what was returned from it, never happened for
  // the average; Sales already recorded keep the cost it gave them.
  const standing = purchases.filter((purchase) => !purchase.voided);
  const timeline: ({ at: Date; id: string } & (
    { purchase: Received } | { purchase: null; lines: readonly SoldLine[] }
  ))[] = [
    ...standing.map((purchase) => ({
      at: purchase.recordedAt,
      id: purchase.id,
      purchase,
    })),
    ...openingCosts.map(({ id, recordedAt, lines }) => ({
      at: recordedAt,
      id,
      purchase: { lines },
    })),
    ...sales.map((sale) => ({ ...sale, purchase: null })),
    // Units sent back to the Supplier leave Stock as a Sale's do.
    ...standing.flatMap(({ returns }) =>
      returns.map(({ id, at, lines }) => ({ at, id, lines, purchase: null })),
    ),
  ].toSorted(
    (a, b) => a.at.getTime() - b.at.getTime() || a.id.localeCompare(b.id),
  );
  for (const entry of timeline)
    if (entry.purchase)
      for (const line of entry.purchase.lines) {
        const { productId, quantity, unitCost } = line;
        for (const serial of line.serials)
          serials.set(unitKey(productId, serial), {
            purchaseId: entry.id,
            unitCost,
          });
        const current = average(productId);
        if (current.units <= 0 || current.cost === null) {
          // Stock ran out: the average restarts from this Purchase's cost.
          current.cost =
            unitCost === null ? null : { pesos: BigInt(unitCost), units: 1n };
          current.units = unitCost === null ? 0 : quantity;
          current.pendingPurchaseId = unitCost === null ? entry.id : null;
        } else if (unitCost !== null) {
          current.cost = reduced({
            pesos:
              current.cost.pesos * BigInt(current.units) +
              BigInt(unitCost) * BigInt(quantity) * current.cost.units,
            units: current.cost.units * BigInt(current.units + quantity),
          });
          current.units += quantity;
        }
      }
    else
      for (const { productId, quantity } of entry.lines)
        average(productId).units -= quantity;

  /** The Product Cost of a new line, before it is recorded. */
  return (line: { productId: string; quantity: number; serials: string[] }) => {
    const { productId, quantity } = line;
    const current = average(productId);
    let known = 0;
    let unknown = 0;
    const pending = new Map<string, number>();
    const addPending = (purchaseId: string, units: number) =>
      pending.set(purchaseId, (pending.get(purchaseId) ?? 0) + units);
    const averaged = (units: number) => {
      if (current.cost !== null) known += atUnitCost(units, current.cost);
      else if (current.pendingPurchaseId !== null)
        addPending(current.pendingPurchaseId, units);
      else unknown += units;
    };
    let unitsLeft = quantity;
    for (const serial of line.serials) {
      const received = serials.get(unitKey(productId, serial));
      if (!received) continue;
      unitsLeft -= 1;
      if (received.unitCost === null) addPending(received.purchaseId, 1);
      else known += received.unitCost;
    }
    if (unitsLeft > 0) averaged(unitsLeft);
    current.units -= quantity;
    return {
      known: pesos(known),
      pending: [...pending].map(([purchaseId, units]) => ({
        purchaseId,
        units,
      })),
      unknown,
    } satisfies StoredCost;
  };
}

/**
 * A line's Product Cost: what its units cost together, with the units of
 * Purchases pending costs filled once their costs are completed. Null while
 * any unit's cost is unknown.
 */
export function lineCost(
  cost: StoredCost | null,
  productId: string,
  completedCosts: PurchaseCosts,
): Pesos | null {
  if (cost === null || cost.unknown > 0) return null;
  let total: number = cost.known;
  for (const { purchaseId, units } of cost.pending) {
    const unitCost = completedCosts.get(purchaseId)?.get(productId) ?? null;
    if (unitCost === null) return null;
    total += units * unitCost;
  }
  return pesos(total);
}

/** Each Purchase's unit cost per Product, null while pending costs. */
export function purchaseCosts(purchases: readonly Purchase[]): PurchaseCosts {
  return new Map(
    purchases.map((purchase) => [
      purchase.id,
      new Map(
        purchase.lines.map(({ productId, unitCost }) => [productId, unitCost]),
      ),
    ]),
  );
}

/** Estimated Margin: a Sale Line's agreed price less its Product Cost. */
export type EstimatedMargin = {
  amount: Pesos;
  /** As a percentage of the line's agreed price. */
  percent: number;
};

/**
 * A Sale Line's Estimated Margin: gross, before Expenses, freight, and every
 * other cost, and unknown while its Product Cost is.
 */
export function estimatedMargin(line: {
  quantity: number;
  unitPrice: Pesos;
  productCost: Pesos | null;
}): EstimatedMargin | null {
  if (line.productCost === null) return null;
  const price = line.quantity * line.unitPrice;
  const amount = pesos(price - line.productCost);
  return { amount, percent: (amount * 100) / price };
}

// Payloads arrive through sync from other Devices, so they are checked.
export function isStoredCost(value: unknown): value is StoredCost {
  return (
    isObject(value) &&
    isPesos(value.known) &&
    Number.isSafeInteger(value.unknown) &&
    Array.isArray(value.pending) &&
    value.pending.every(
      (part) =>
        isObject(part) &&
        typeof part.purchaseId === "string" &&
        Number.isSafeInteger(part.units),
    )
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** What `units` units cost at a unit cost, rounded to whole pesos. */
function atUnitCost(units: number, cost: UnitCost) {
  const twice = 2n * BigInt(units) * cost.pesos;
  return Number((twice + cost.units) / (2n * cost.units));
}

/** A unit cost with its fraction in lowest terms, so it stays small. */
function reduced(cost: UnitCost): UnitCost {
  let [a, b] = [cost.pesos, cost.units];
  while (b !== 0n) [a, b] = [b, a % b];
  return a === 0n
    ? { pesos: 0n, units: 1n }
    : { pesos: cost.pesos / a, units: cost.units / a };
}

/** A sum of whole pesos, which stays whole pesos. */
function pesos(amount: number): Pesos {
  if (!isPesos(amount)) throw new Error(`${amount} is not whole pesos.`);
  return amount;
}

/** One unit of one Product: the same serial on two Products is two units. */
function unitKey(productId: string, serial: string) {
  return `${productId}\n${serial}`;
}
