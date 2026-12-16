/**
 * A Store-managed list of named items, as Transfer Accounts and Expense
 * Categories are. The Administrator creates, renames, and deactivates them;
 * each change is a Business Event (ADR 0002), so every item keeps its change
 * history. Nothing is deleted: a deactivated item stays listed, inactive.
 */
import type { Actor, BusinessEvent, Ports } from "../events";

/** One change to an item: what changed, when the Device recorded it, and by which User. */
export type NamedChange =
  | { kind: "created"; name: string; at: Date; by: string }
  | { kind: "renamed"; from: string; to: string; at: Date; by: string }
  | { kind: "deactivated"; at: Date; by: string };

export type NamedItem = {
  id: string;
  name: string;
  active: boolean;
  /** Oldest first. Empty for an item the Store starts with, until it changes. */
  history: NamedChange[];
};

type AdministratorOnly = { kind: "AdministratorOnly" };
type NameError = { kind: "NameMissing" } | { kind: "NameTaken" };
/** No item has that id, or it is inactive: only active items change. */
type NotActive = { kind: "NotFound" } | { kind: "Inactive" };

export type CreateNamedError = AdministratorOnly | NameError;
export type RenameNamedError = AdministratorOnly | NotActive | NameError;
export type DeactivateNamedError = AdministratorOnly | NotActive;

function invalid(event: BusinessEvent): never {
  // Payloads arrive through sync from other Devices, so they are checked.
  throw new Error(`Business Event ${event.id} is not a valid ${event.type}.`);
}

function nameOf(event: BusinessEvent) {
  const { payload } = event;
  if (
    typeof payload === "object" &&
    payload !== null &&
    "name" in payload &&
    typeof payload.name === "string"
  )
    return payload.name;
  return invalid(event);
}

const provenance = (event: BusinessEvent) => ({
  at: event.deviceTime,
  by: event.userId,
});

/** Whether another active item already has the name, ignoring case and accents. */
function taken(items: NamedItem[], name: string, except?: string) {
  return items.some(
    (item) =>
      item.active &&
      item.id !== except &&
      item.name.localeCompare(name, "es", { sensitivity: "base" }) === 0,
  );
}

async function append(
  { events, clock, ids }: Ports,
  actor: Actor,
  type: string,
  payload: unknown,
) {
  return events.append({
    id: ids.next(),
    type,
    domain: "cash",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: clock.now(),
    authorization: null,
  });
}

/**
 * The commands and query of one named list.
 * - `subject` names its Business Events, as "TransferAccount" names
 *   TransferAccountCreated, TransferAccountRenamed, and TransferAccountDeactivated.
 * - `key` is the payload field naming the item a rename or deactivation changes.
 * - `starting` are the items every Store starts with, before any change.
 */
export function namedList({
  subject,
  key,
  starting = [],
}: {
  subject: string;
  key: string;
  starting?: readonly { id: string; name: string }[];
}) {
  const CREATED = `${subject}Created`;
  const RENAMED = `${subject}Renamed`;
  const DEACTIVATED = `${subject}Deactivated`;

  function itemOf(event: BusinessEvent) {
    const { payload } = event;
    const id: unknown =
      typeof payload === "object" && payload !== null
        ? Object.getOwnPropertyDescriptor(payload, key)?.value
        : undefined;
    return typeof id === "string" ? id : invalid(event);
  }

  /** Every item, starting ones first, then in the order they were created. */
  async function list({ events }: Pick<Ports, "events">): Promise<NamedItem[]> {
    const items = new Map<string, NamedItem>();
    for (const { id, name } of starting)
      items.set(id, { id, name, active: true, history: [] });
    for (const event of await events.ofType(CREATED)) {
      const name = nameOf(event);
      items.set(event.id, {
        id: event.id,
        name,
        active: true,
        history: [{ kind: "created", name, ...provenance(event) }],
      });
    }
    // Applied after every creation, so clock skew between Devices cannot put a
    // change before the item it belongs to. Changes apply in Device time, as
    // Devices share no other clock: the latest rename wins.
    const changes = [
      ...(await events.ofType(RENAMED)),
      ...(await events.ofType(DEACTIVATED)),
    ].toSorted(
      (a, b) =>
        a.deviceTime.getTime() - b.deviceTime.getTime() ||
        a.id.localeCompare(b.id),
    );
    for (const event of changes) {
      const item = items.get(itemOf(event));
      if (!item) continue;
      if (event.type === RENAMED) {
        const to = nameOf(event);
        item.history.push({
          kind: "renamed",
          from: item.name,
          to,
          ...provenance(event),
        });
        item.name = to;
      } else {
        item.active = false;
        item.history.push({ kind: "deactivated", ...provenance(event) });
      }
    }
    return [...items.values()];
  }

  /** The active item to change, or why it cannot change. */
  async function activeItem(
    ports: Ports,
    actor: Actor,
    id: string,
  ): Promise<
    | { ok: true; item: NamedItem; items: NamedItem[] }
    | { ok: false; error: AdministratorOnly | NotActive }
  > {
    if (actor.role !== "administrator")
      return { ok: false, error: { kind: "AdministratorOnly" } };
    const items = await list(ports);
    const item = items.find((candidate) => candidate.id === id);
    if (!item) return { ok: false, error: { kind: "NotFound" } };
    if (!item.active) return { ok: false, error: { kind: "Inactive" } };
    return { ok: true, item, items };
  }

  /** The Administrator adds an item, active, under a name no active item has. */
  async function create(
    ports: Ports,
    actor: Actor,
    input: { name: string },
  ): Promise<
    { ok: true; item: NamedItem } | { ok: false; error: CreateNamedError }
  > {
    if (actor.role !== "administrator")
      return { ok: false, error: { kind: "AdministratorOnly" } };
    const name = input.name.trim();
    if (!name) return { ok: false, error: { kind: "NameMissing" } };
    if (taken(await list(ports), name))
      return { ok: false, error: { kind: "NameTaken" } };

    const event = await append(ports, actor, CREATED, { name });
    return {
      ok: true,
      item: {
        id: event.id,
        name,
        active: true,
        history: [{ kind: "created", name, ...provenance(event) }],
      },
    };
  }

  /** The Administrator renames an active item; renaming it to its own name records nothing. */
  async function rename(
    ports: Ports,
    actor: Actor,
    input: { id: string; name: string },
  ): Promise<{ ok: true } | { ok: false; error: RenameNamedError }> {
    const found = await activeItem(ports, actor, input.id);
    if (!found.ok) return found;
    const name = input.name.trim();
    if (!name) return { ok: false, error: { kind: "NameMissing" } };
    if (name === found.item.name) return { ok: true };
    if (taken(found.items, name, input.id))
      return { ok: false, error: { kind: "NameTaken" } };

    await append(ports, actor, RENAMED, { [key]: input.id, name });
    return { ok: true };
  }

  /** The Administrator deactivates an active item for good; what already used it keeps it. */
  async function deactivate(
    ports: Ports,
    actor: Actor,
    input: { id: string },
  ): Promise<{ ok: true } | { ok: false; error: DeactivateNamedError }> {
    const found = await activeItem(ports, actor, input.id);
    if (!found.ok) return found;

    await append(ports, actor, DEACTIVATED, { [key]: input.id });
    return { ok: true };
  }

  return { create, rename, deactivate, list };
}
