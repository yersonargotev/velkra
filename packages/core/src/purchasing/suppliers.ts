/**
 * Suppliers: the people and businesses the Store acquires products from. The
 * Administrator alone records and edits them; every change is a Business
 * Event, so each Supplier keeps its change history.
 */
import type { Actor, BusinessEvent, Ports } from "../events";
import {
  append,
  inDeviceTime,
  invalid,
  isObject,
  isOptionalText,
} from "./records";

const SUPPLIER_RECORDED = "SupplierRecorded";
const SUPPLIER_EDITED = "SupplierEdited";

/** A Supplier's details. NIT and notes are optional. */
export type SupplierDetails = {
  name: string;
  /** Digits, with a leading + for a number from abroad. */
  phone: string;
  /** Its tax id, as the Supplier writes it, such as "900123456-7". */
  nit: string | null;
  notes: string | null;
};

/** The details as typed; blank optional fields are left out. */
export type SupplierDetailsInput = {
  name: string;
  phone: string;
  nit: string;
  notes: string;
};

export type SupplierChange = {
  /** The Business Event that made the change. */
  id: string;
  change: "recorded" | "edited";
  by: string;
  at: Date;
  details: SupplierDetails;
};

export type Supplier = {
  id: string;
  details: SupplierDetails;
  /** Every change, oldest first. */
  history: SupplierChange[];
};

type AdministratorOnly = { kind: "AdministratorOnly" };
type DetailsError =
  { kind: "NameMissing" } | { kind: "PhoneMissing" } | { kind: "PhoneInvalid" };

export type RecordSupplierError = AdministratorOnly | DetailsError;
export type EditSupplierError =
  | AdministratorOnly
  | DetailsError
  | { kind: "SupplierNotFound" }
  | { kind: "NothingChanged" };

type SupplierRecorded = { details: SupplierDetails };
type SupplierEdited = { supplierId: string; details: SupplierDetails };

/** A phone number with its spaces, dashes, dots, and parentheses taken out. */
const PHONE = /^\+?\d{7,15}$/;

function readDetails(
  input: SupplierDetailsInput,
): { ok: true; details: SupplierDetails } | { ok: false; error: DetailsError } {
  const name = input.name.trim();
  if (!name) return { ok: false, error: { kind: "NameMissing" } };
  const phone = input.phone.replace(/[\s().-]/g, "");
  if (!phone) return { ok: false, error: { kind: "PhoneMissing" } };
  if (!PHONE.test(phone)) return { ok: false, error: { kind: "PhoneInvalid" } };
  return {
    ok: true,
    details: {
      name,
      phone,
      nit: input.nit.trim() || null,
      notes: input.notes.trim() || null,
    },
  };
}

/** The Administrator records a Supplier. */
export async function recordSupplier(
  ports: Ports,
  actor: Actor,
  input: SupplierDetailsInput,
): Promise<
  { ok: true; supplier: Supplier } | { ok: false; error: RecordSupplierError }
> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const checked = readDetails(input);
  if (!checked.ok) return checked;

  const payload: SupplierRecorded = { details: checked.details };
  const event = await append(ports, actor, SUPPLIER_RECORDED, payload);
  return { ok: true, supplier: newSupplier(event, checked.details) };
}

/** A Supplier's details as the fields that edit them hold them. */
export function supplierDetailsInput({
  details,
}: Supplier): SupplierDetailsInput {
  return {
    name: details.name,
    phone: details.phone,
    nit: details.nit ?? "",
    notes: details.notes ?? "",
  };
}

/** The Administrator corrects a Supplier's details; the earlier ones stay in the history. */
export async function editSupplier(
  ports: Ports,
  actor: Actor,
  input: SupplierDetailsInput & { supplierId: string },
): Promise<{ ok: true } | { ok: false; error: EditSupplierError }> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const supplier = (await knownSuppliers(ports)).get(input.supplierId);
  if (!supplier) return { ok: false, error: { kind: "SupplierNotFound" } };
  const checked = readDetails(input);
  if (!checked.ok) return checked;
  if (JSON.stringify(checked.details) === JSON.stringify(supplier.details))
    return { ok: false, error: { kind: "NothingChanged" } };

  const payload: SupplierEdited = {
    supplierId: supplier.id,
    details: checked.details,
  };
  await append(ports, actor, SUPPLIER_EDITED, payload);
  return { ok: true };
}

/** Every Supplier, by name. */
export async function listSuppliers({
  events,
}: Pick<Ports, "events">): Promise<Supplier[]> {
  return [...(await knownSuppliers({ events })).values()].toSorted((a, b) =>
    a.details.name.localeCompare(b.details.name, "es"),
  );
}

function newSupplier(event: BusinessEvent, details: SupplierDetails): Supplier {
  return {
    id: event.id,
    details,
    history: [change(event, "recorded", details)],
  };
}

function change(
  event: BusinessEvent,
  kind: SupplierChange["change"],
  details: SupplierDetails,
): SupplierChange {
  return {
    id: event.id,
    change: kind,
    by: event.userId,
    at: event.deviceTime,
    details,
  };
}

export async function knownSuppliers({ events }: Pick<Ports, "events">) {
  const [recorded, edited] = await Promise.all([
    events.ofType(SUPPLIER_RECORDED),
    events.ofType(SUPPLIER_EDITED),
  ]);
  const suppliers = new Map<string, Supplier>();
  for (const event of recorded)
    suppliers.set(
      event.id,
      newSupplier(event, supplierRecorded(event).details),
    );
  // Applied after every recording, so clock skew between Devices cannot put
  // an edit before its Supplier. The latest Device time wins.
  for (const event of edited.toSorted(inDeviceTime)) {
    const { supplierId, details } = supplierEdited(event);
    const supplier = suppliers.get(supplierId);
    if (!supplier) continue;
    supplier.details = details;
    supplier.history.push(change(event, "edited", details));
  }
  return suppliers;
}

function isDetails(value: unknown): value is SupplierDetails {
  return (
    isObject(value) &&
    typeof value.name === "string" &&
    typeof value.phone === "string" &&
    isOptionalText(value.nit) &&
    isOptionalText(value.notes)
  );
}

function supplierRecorded(event: BusinessEvent): SupplierRecorded {
  const { payload } = event;
  if (isObject(payload) && isDetails(payload.details))
    return { details: payload.details };
  return invalid(event);
}

function supplierEdited(event: BusinessEvent): SupplierEdited {
  const { payload } = event;
  if (
    isObject(payload) &&
    typeof payload.supplierId === "string" &&
    isDetails(payload.details)
  )
    return { supplierId: payload.supplierId, details: payload.details };
  return invalid(event);
}
