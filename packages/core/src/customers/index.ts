/**
 * Customers: the people who buy products or hold a Layaway, recorded with
 * their Data Consent. Their details are change events, so every edit keeps
 * its history. Anonymizing a Customer erases their personal data from every
 * event while the Customer, and the Sales that point at them, remain
 * (ADR 0004).
 */
import type { Actor, BusinessEvent, EventStore, Ports } from "../events";

const CUSTOMER_RECORDED = "CustomerRecorded";
const CUSTOMER_EDITED = "CustomerEdited";
const CUSTOMER_ANONYMIZED = "CustomerAnonymized";

/** A Customer's personal data. Address and identity document are optional. */
export type CustomerDetails = {
  name: string;
  /** Digits, with a leading + for a number from abroad. */
  phone: string;
  address: string | null;
  identityDocument: string | null;
};

/** The details as typed; blank optional fields are left out. */
export type CustomerDetailsInput = {
  name: string;
  phone: string;
  address: string;
  identityDocument: string;
};

export type CustomerChange = {
  /** The Business Event that made the change. */
  id: string;
  change: "recorded" | "edited" | "anonymized";
  by: string;
  at: Date;
  /** The details the change set; null for an anonymization and once erased. */
  details: CustomerDetails | null;
};

export type Customer = {
  id: string;
  /** Null once the Customer is anonymized. */
  details: CustomerDetails | null;
  /** Who captured the Customer's permission to keep their data, and when. */
  dataConsent: { capturedBy: string; capturedAt: Date };
  /** Whether the Customer's personal data was erased on their request. */
  anonymized: boolean;
  /** Every change, oldest first. */
  history: CustomerChange[];
};

type DetailsError =
  { kind: "NameMissing" } | { kind: "PhoneMissing" } | { kind: "PhoneInvalid" };

export type RecordCustomerError = DetailsError | { kind: "DataConsentMissing" };

export type EditCustomerError =
  | DetailsError
  | { kind: "CustomerNotFound" }
  | { kind: "CustomerAnonymized" }
  | { kind: "NothingChanged" };

export type AnonymizeCustomerError =
  | { kind: "AdministratorOnly" }
  | { kind: "CustomerNotFound" }
  | { kind: "CustomerAnonymized" };

type CustomerRecorded = { dataConsent: true; details: CustomerDetails | null };
type CustomerEdited = { customerId: string; details: CustomerDetails | null };
type CustomerAnonymized = { customerId: string };

/** A phone number with its spaces, dashes, dots, and parentheses taken out. */
const PHONE = /^\+?\d{7,15}$/;

function readDetails(
  input: CustomerDetailsInput,
): { ok: true; details: CustomerDetails } | { ok: false; error: DetailsError } {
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
      address: input.address.trim() || null,
      identityDocument: input.identityDocument.trim() || null,
    },
  };
}

/**
 * Records a Customer with their Data Consent, captured by the User who
 * records them; the privacy text is shown before they consent.
 */
export async function recordCustomer(
  { events, clock, ids }: Ports,
  actor: Actor,
  input: CustomerDetailsInput & { dataConsent: boolean },
): Promise<
  { ok: true; customer: Customer } | { ok: false; error: RecordCustomerError }
> {
  const checked = readDetails(input);
  if (!checked.ok) return checked;
  if (!input.dataConsent)
    return { ok: false, error: { kind: "DataConsentMissing" } };

  const id = ids.next();
  const payload: CustomerRecorded = {
    dataConsent: true,
    details: checked.details,
  };
  const event = await events.append({
    id,
    type: CUSTOMER_RECORDED,
    domain: "customers",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: clock.now(),
    authorization: null,
  });
  return { ok: true, customer: newCustomer(event, checked.details) };
}

/** Any User corrects a Customer's details; the earlier ones stay in the history. */
export async function editCustomer(
  ports: Ports,
  actor: Actor,
  input: CustomerDetailsInput & { customerId: string },
): Promise<{ ok: true } | { ok: false; error: EditCustomerError }> {
  const customer = (await knownCustomers(ports.events)).get(input.customerId);
  if (!customer) return { ok: false, error: { kind: "CustomerNotFound" } };
  if (customer.anonymized)
    return { ok: false, error: { kind: "CustomerAnonymized" } };
  const checked = readDetails(input);
  if (!checked.ok) return checked;
  if (sameDetails(checked.details, customer.details))
    return { ok: false, error: { kind: "NothingChanged" } };

  const payload: CustomerEdited = {
    customerId: customer.id,
    details: checked.details,
  };
  await ports.events.append({
    id: ports.ids.next(),
    type: CUSTOMER_EDITED,
    domain: "customers",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: ports.clock.now(),
    authorization: null,
  });
  return { ok: true };
}

/**
 * The Administrator anonymizes a Customer on request: their personal data is
 * erased from every event this Device holds, and from the Store's database
 * once it syncs. The Customer stays, so their Sales are kept.
 */
export async function anonymizeCustomer(
  ports: Ports,
  actor: Actor,
  input: { customerId: string },
): Promise<{ ok: true } | { ok: false; error: AnonymizeCustomerError }> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const customer = (await knownCustomers(ports.events)).get(input.customerId);
  if (!customer) return { ok: false, error: { kind: "CustomerNotFound" } };
  if (customer.anonymized)
    return { ok: false, error: { kind: "CustomerAnonymized" } };

  const payload: CustomerAnonymized = { customerId: customer.id };
  await ports.events.append({
    id: ports.ids.next(),
    type: CUSTOMER_ANONYMIZED,
    domain: "customers",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: ports.clock.now(),
    authorization: null,
  });
  await eraseAnonymizedCustomerData(ports);
  return { ok: true };
}

/**
 * Erases the personal data that reached this Device for Customers already
 * anonymized, as an edit made offline elsewhere before the anonymization
 * arrived. Run it after receiving other Devices' events; it changes nothing
 * when there is nothing to erase.
 */
export async function eraseAnonymizedCustomerData({
  events,
}: Pick<Ports, "events">) {
  const { recorded, edited, anonymized } = await customerEvents(events);
  const anonymizedIds = new Set(
    anonymized.map((event) => customerAnonymized(event).customerId),
  );
  for (const event of recorded) {
    const payload = customerRecorded(event);
    if (anonymizedIds.has(event.id) && payload.details)
      // oxlint-disable-next-line eslint/no-await-in-loop -- one write at a time
      await events.redact(event.id, { ...payload, details: null });
  }
  for (const event of edited) {
    const payload = customerEdited(event);
    if (anonymizedIds.has(payload.customerId) && payload.details)
      // oxlint-disable-next-line eslint/no-await-in-loop -- one write at a time
      await events.redact(event.id, { ...payload, details: null });
  }
}

/** Every Customer, by name; anonymized Customers last. */
export async function listCustomers({
  events,
}: Pick<Ports, "events">): Promise<Customer[]> {
  return [...(await knownCustomers(events)).values()].toSorted(byName);
}

/** Orders Customers by name, anonymized Customers last. */
export function byName(a: Customer, b: Customer) {
  if (!a.details || !b.details) return a.details ? -1 : b.details ? 1 : 0;
  return a.details.name.localeCompare(b.details.name, "es");
}

function newCustomer(
  event: BusinessEvent,
  details: CustomerDetails | null,
): Customer {
  return {
    id: event.id,
    details,
    dataConsent: { capturedBy: event.userId, capturedAt: event.deviceTime },
    anonymized: false,
    history: [change(event, "recorded", details)],
  };
}

function change(
  event: BusinessEvent,
  kind: CustomerChange["change"],
  details: CustomerDetails | null,
): CustomerChange {
  return {
    id: event.id,
    change: kind,
    by: event.userId,
    at: event.deviceTime,
    details,
  };
}

/** Every Customer event this Device holds, by type, oldest first. */
async function customerEvents(events: EventStore) {
  const [recorded, edited, anonymized] = await Promise.all([
    events.ofType(CUSTOMER_RECORDED),
    events.ofType(CUSTOMER_EDITED),
    events.ofType(CUSTOMER_ANONYMIZED),
  ]);
  return { recorded, edited, anonymized };
}

async function knownCustomers(events: EventStore) {
  const { recorded, edited, anonymized } = await customerEvents(events);
  const customers = new Map<string, Customer>();
  for (const event of recorded)
    customers.set(
      event.id,
      newCustomer(event, customerRecorded(event).details),
    );
  // Applied after every recording, so clock skew between Devices cannot put
  // an edit before the Customer it belongs to. The edit with the latest
  // Device time wins, as Devices share no other clock.
  for (const event of edited) {
    const { customerId, details } = customerEdited(event);
    const customer = customers.get(customerId);
    if (!customer) continue;
    customer.details = details;
    customer.history.push(change(event, "edited", details));
  }
  // An anonymization outranks any edit, whichever Device time it carries.
  for (const event of anonymized) {
    const customer = customers.get(customerAnonymized(event).customerId);
    if (!customer || customer.anonymized) continue;
    customer.anonymized = true;
    customer.history.push(change(event, "anonymized", null));
  }
  for (const customer of customers.values())
    if (customer.anonymized) {
      customer.details = null;
      for (const entry of customer.history) entry.details = null;
    }
  return customers;
}

function sameDetails(a: CustomerDetails, b: CustomerDetails | null) {
  return (
    b !== null &&
    a.name === b.name &&
    a.phone === b.phone &&
    a.address === b.address &&
    a.identityDocument === b.identityDocument
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isOptionalText(value: unknown) {
  return value === null || typeof value === "string";
}

function isDetails(value: unknown): value is CustomerDetails {
  return (
    isObject(value) &&
    typeof value.name === "string" &&
    typeof value.phone === "string" &&
    isOptionalText(value.address) &&
    isOptionalText(value.identityDocument)
  );
}

// Payloads arrive through sync from other Devices, so they are checked.
function customerRecorded(event: BusinessEvent): CustomerRecorded {
  const { payload } = event;
  if (
    isObject(payload) &&
    payload.dataConsent === true &&
    (payload.details === null || isDetails(payload.details))
  )
    return { dataConsent: true, details: payload.details };
  throw new Error(`Business Event ${event.id} is not a valid Customer.`);
}

function customerEdited(event: BusinessEvent): CustomerEdited {
  const { payload } = event;
  if (
    isObject(payload) &&
    typeof payload.customerId === "string" &&
    (payload.details === null || isDetails(payload.details))
  )
    return { customerId: payload.customerId, details: payload.details };
  throw new Error(`Business Event ${event.id} is not a valid Customer edit.`);
}

function customerAnonymized(event: BusinessEvent): CustomerAnonymized {
  const { payload } = event;
  if (isObject(payload) && typeof payload.customerId === "string")
    return { customerId: payload.customerId };
  throw new Error(
    `Business Event ${event.id} is not a valid Customer anonymization.`,
  );
}
