import { useEffect, useState } from "react";

import type { OpeningStateInput } from "@velkra/core/opening-state";

/** A Layaway Line being loaded: an existing Product, or one created on the fly by name. */
export type DraftLayawayLine = {
  key: string;
  product: { id: string } | { name: string };
  name: string;
  /** Null for a Product without one, as one created on the fly. */
  referencePrice: number | null;
  quantity: number;
  /** As the digits typed. */
  heldPrice: string;
};

/** A Layaway active when the Store started, as loaded so far. */
export type DraftLayaway = {
  key: string;
  customerId: string;
  lines: DraftLayawayLine[];
  /** As "YYYY-MM-DD". */
  holdUntil: string;
  /** What was paid on it before, as the digits typed. */
  paid: string;
};

export type DraftPayable = {
  key: string;
  supplierId: string;
  balance: string;
  /** As "YYYY-MM-DD", or blank for none. */
  dueDate: string;
};

export type DraftAdvance = { key: string; supplierId: string; amount: string };

/** The Opening State before it is confirmed: nothing of it is recorded. */
export type Draft = {
  /** The cash counted, as the digits typed; blank until counted. */
  cash: string;
  layaways: DraftLayaway[];
  payables: DraftPayable[];
  advances: DraftAdvance[];
  /** Each counted Product's unit cost, as the digits typed, by Product id. */
  unitCosts: Record<string, string>;
};

export const emptyDraft: Draft = {
  cash: "",
  layaways: [],
  payables: [],
  advances: [],
  unitCosts: {},
};

/** Typed money as digits only, twelve at most, which stay exact as integer pesos. */
export function digits(value: string) {
  return value.replace(/\D/g, "").slice(0, 12);
}

/** What a loaded Layaway's lines add up to at their held prices. */
export function draftLayawayTotal(layaway: Pick<DraftLayaway, "lines">) {
  return layaway.lines.reduce(
    (sum, line) => sum + line.quantity * Number(line.heldPrice || 0),
    0,
  );
}

/** The draft as `confirmOpeningState` takes it; costs left blank are not given. */
export function openingStateInput(
  draft: Draft,
  counted: ReadonlySet<string>,
): OpeningStateInput {
  return {
    openingCash: Number(draft.cash || 0),
    layaways: draft.layaways.map((layaway) => ({
      customerId: layaway.customerId,
      lines: layaway.lines.map((line) => ({
        product: line.product,
        quantity: line.quantity,
        heldPrice: Number(line.heldPrice || 0),
      })),
      holdUntil: layaway.holdUntil,
      paid: Number(layaway.paid || 0),
    })),
    payables: draft.payables.map((payable) => ({
      supplierId: payable.supplierId,
      balance: Number(payable.balance || 0),
      dueDate: payable.dueDate || null,
    })),
    advances: draft.advances.map((advance) => ({
      supplierId: advance.supplierId,
      amount: Number(advance.amount || 0),
    })),
    unitCosts: Object.entries(draft.unitCosts).flatMap(([productId, cost]) =>
      cost && counted.has(productId)
        ? [{ productId, unitCost: Number(cost) }]
        : [],
    ),
  };
}

const KEY = "velkra.opening-state-draft";

/** A draft as this Device saved it, from an earlier version of this screen or not. */
function isDraft(value: unknown): value is Draft {
  return (
    typeof value === "object" &&
    value !== null &&
    "cash" in value &&
    typeof value.cash === "string" &&
    "layaways" in value &&
    Array.isArray(value.layaways) &&
    "payables" in value &&
    Array.isArray(value.payables) &&
    "advances" in value &&
    Array.isArray(value.advances) &&
    "unitCosts" in value &&
    typeof value.unitCosts === "object" &&
    value.unitCosts !== null
  );
}

function stored(): Draft {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return isDraft(saved) ? saved : emptyDraft;
  } catch {
    return emptyDraft;
  }
}

/**
 * The draft, kept on this Device while the Administrator loads it, so
 * counting Stock or creating a Supplier in between loses nothing. `clear`
 * forgets it once it is confirmed.
 */
export function useDraft() {
  const [draft, setDraft] = useState(stored);
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(draft));
  }, [draft]);
  return {
    draft,
    setDraft,
    clear: () => {
      localStorage.removeItem(KEY);
      setDraft(emptyDraft);
    },
  };
}
