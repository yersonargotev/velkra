/**
 * What the Opening State brings into purchasing: Opening Payables, each with
 * its Supplier, balance, and optional due date but no Purchase lines; the
 * Supplier Advances Suppliers held when the Store started using Velkra; and
 * the Administrator's optional unit cost for the Stock counted by then. The
 * opening-state domain records them once, when the Administrator confirms it.
 */
import type { BusinessEvent, Ports } from "../events";
import { isPesos, type Pesos } from "../money";
import { invalid, isObject } from "./records";

export const OPENING_PAYABLE_RECORDED = "OpeningPayableRecorded";
export const OPENING_SUPPLIER_ADVANCE_RECORDED =
  "OpeningSupplierAdvanceRecorded";
export const OPENING_COSTS_RECORDED = "OpeningCostsRecorded";

/** An Opening Payable as recorded: what the Store owed a Supplier when it started. */
export type OpeningPayableRecorded = {
  supplierId: string;
  balance: Pesos;
  /** As a Bogota date "YYYY-MM-DD"; null for none. */
  dueDate: string | null;
};

/** A Supplier Advance the Supplier held when the Store started. */
export type OpeningSupplierAdvanceRecorded = {
  supplierId: string;
  amount: Pesos;
};

/** One Product's units in Stock at the Opening State, at the unit cost she gave them. */
export type OpeningCostLine = {
  productId: string;
  /** Its known Stock when the Opening State was confirmed. */
  quantity: number;
  unitCost: Pesos;
  /** The serials of a Serialized Product's units then in Stock, each at that cost. */
  serials: string[];
};

/** The unit costs the Opening State gave the Stock counted by then. */
export type OpeningCostsRecorded = { lines: OpeningCostLine[] };

/** The Opening State's unit costs, as Product Cost reads them beside Purchases. */
export type OpeningCosts = OpeningCostsRecorded & {
  id: string;
  recordedAt: Date;
};

/** The unit costs each confirmed Opening State gave its Stock, oldest first. */
export async function listOpeningCosts({
  events,
}: Pick<Ports, "events">): Promise<OpeningCosts[]> {
  return (await events.ofType(OPENING_COSTS_RECORDED)).map((event) =>
    Object.assign(openingCostsRecorded(event), {
      id: event.id,
      recordedAt: event.deviceTime,
    }),
  );
}

export function openingPayableRecorded(
  event: BusinessEvent,
): OpeningPayableRecorded {
  const { payload } = event;
  // Payloads arrive through sync from other Devices, so they are checked.
  if (
    isObject(payload) &&
    typeof payload.supplierId === "string" &&
    isPesos(payload.balance) &&
    payload.balance > 0 &&
    (payload.dueDate === null || typeof payload.dueDate === "string")
  )
    return {
      supplierId: payload.supplierId,
      balance: payload.balance,
      dueDate: payload.dueDate,
    };
  return invalid(event);
}

export function openingSupplierAdvanceRecorded(
  event: BusinessEvent,
): OpeningSupplierAdvanceRecorded {
  const { payload } = event;
  if (
    isObject(payload) &&
    typeof payload.supplierId === "string" &&
    isPesos(payload.amount) &&
    payload.amount > 0
  )
    return { supplierId: payload.supplierId, amount: payload.amount };
  return invalid(event);
}

function isCostLine(value: unknown): value is OpeningCostLine {
  return (
    isObject(value) &&
    typeof value.productId === "string" &&
    Number.isSafeInteger(value.quantity) &&
    isPesos(value.unitCost) &&
    Array.isArray(value.serials) &&
    value.serials.every((serial) => typeof serial === "string")
  );
}

function openingCostsRecorded(event: BusinessEvent): OpeningCostsRecorded {
  const { payload } = event;
  if (
    isObject(payload) &&
    Array.isArray(payload.lines) &&
    payload.lines.every(isCostLine)
  )
    return {
      lines: payload.lines.map(
        ({ productId, quantity, unitCost, serials }) => ({
          productId,
          quantity,
          unitCost,
          serials,
        }),
      ),
    };
  return invalid(event);
}
