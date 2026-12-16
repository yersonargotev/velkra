/**
 * Users, their roles, and their personal PINs, recorded as Business Events so
 * they sync to every Device (ADR 0002), and the sessions they unlock offline.
 */
import type {
  Actor,
  Authorization,
  BusinessEvent,
  Ports,
  Role,
} from "../events";
import { hashPin, isPin, isPinHash, type PinHash, pinMatches } from "./pin";

const USER_CREATED = "UserCreated";
const USER_PIN_CHANGED = "UserPinChanged";
const USER_REMOVED = "UserRemoved";

export type User = { id: string; name: string; role: Role };

/** A User's unlocked session on one Device. */
export type Session = { actor: Actor; name: string };

/** An unattended session locks, so nobody records under someone else's name. */
const SESSION_IDLE_LIMIT_MS = 10 * 60_000;

/** Whether a session last used at `lastActiveAt` has been idle long enough to lock. */
export function sessionIdle(lastActiveAt: Date, now: Date) {
  return now.getTime() - lastActiveAt.getTime() >= SESSION_IDLE_LIMIT_MS;
}

type UserCreated = { name: string; role: Role; pin: PinHash };

type NewUserError = { kind: "NameMissing" } | { kind: "PinInvalid" };

/** Only an Administrator may run the command. */
type AdministratorOnly = { kind: "AdministratorOnly" };

export type CreateUserError = NewUserError | AdministratorOnly;

export type CreateFirstAdministratorError =
  NewUserError | { kind: "UsersExist" };

export type ChangePinError =
  AdministratorOnly | { kind: "UserNotFound" } | { kind: "PinInvalid" };

type UserPinChanged = { userId: string; pin: PinHash };

export type RemoveUserError =
  AdministratorOnly | { kind: "UserNotFound" } | { kind: "RemovingSelf" };

type UserRemoved = { userId: string };

export type UnlockError = { kind: "PinIncorrect" } | { kind: "UserNotFound" };

/** Appends the event that creates a User, recorded by `by` or, without one, by the new User. */
async function appendUser(
  { events, clock, ids }: Ports,
  deviceId: string,
  by: string | null,
  input: { name: string; role: Role; pin: string },
): Promise<{ ok: true; user: User } | { ok: false; error: NewUserError }> {
  const name = input.name.trim();
  if (!name) return { ok: false, error: { kind: "NameMissing" } };
  if (!isPin(input.pin)) return { ok: false, error: { kind: "PinInvalid" } };

  const id = ids.next();
  const payload: UserCreated = {
    name,
    role: input.role,
    pin: await hashPin(input.pin),
  };
  await events.append({
    id,
    type: USER_CREATED,
    domain: "access",
    payload,
    corrects: null,
    userId: by ?? id,
    deviceId,
    deviceTime: clock.now(),
    authorization: null,
  });
  return { ok: true, user: { id, name, role: input.role } };
}

/**
 * Creates the Store's first Administrator on a Device that knows no Users yet,
 * removed ones included. She records her own creation, so it is attributed to
 * her.
 */
export async function createFirstAdministrator(
  ports: Ports,
  deviceId: string,
  input: { name: string; pin: string },
): Promise<
  { ok: true; user: User } | { ok: false; error: CreateFirstAdministratorError }
> {
  if ((await ports.events.ofType(USER_CREATED)).length > 0)
    return { ok: false, error: { kind: "UsersExist" } };
  return appendUser(ports, deviceId, null, { ...input, role: "administrator" });
}

/** The Administrator creates a User with a role and a personal PIN. */
export async function createUser(
  ports: Ports,
  actor: Actor,
  input: { name: string; role: Role; pin: string },
): Promise<{ ok: true; user: User } | { ok: false; error: CreateUserError }> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  return appendUser(ports, actor.deviceId, actor.userId, input);
}

/** The Administrator sets a User's new PIN, her own included. */
export async function changePin(
  ports: Ports,
  actor: Actor,
  input: { userId: string; pin: string },
): Promise<{ ok: true } | { ok: false; error: ChangePinError }> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  if (!(await knownUsers(ports)).has(input.userId))
    return { ok: false, error: { kind: "UserNotFound" } };
  if (!isPin(input.pin)) return { ok: false, error: { kind: "PinInvalid" } };

  const payload: UserPinChanged = {
    userId: input.userId,
    pin: await hashPin(input.pin),
  };
  await ports.events.append({
    id: ports.ids.next(),
    type: USER_PIN_CHANGED,
    domain: "access",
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
 * The Administrator removes another User: once a Device syncs the removal,
 * that User no longer unlocks there. What the User recorded is kept.
 */
export async function removeUser(
  ports: Ports,
  actor: Actor,
  input: { userId: string },
): Promise<{ ok: true } | { ok: false; error: RemoveUserError }> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  if (input.userId === actor.userId)
    return { ok: false, error: { kind: "RemovingSelf" } };
  if (!(await knownUsers(ports)).has(input.userId))
    return { ok: false, error: { kind: "UserNotFound" } };

  const payload: UserRemoved = { userId: input.userId };
  await ports.events.append({
    id: ports.ids.next(),
    type: USER_REMOVED,
    domain: "access",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: ports.clock.now(),
    authorization: null,
  });
  return { ok: true };
}

type KnownUser = User & { pin: PinHash };

/**
 * Every User this Device knows and has not seen removed, with the PIN hash it
 * last synced.
 */
async function knownUsers({ events }: Pick<Ports, "events">) {
  const users = new Map<string, KnownUser>();
  for (const event of await events.ofType(USER_CREATED)) {
    const { name, role, pin } = userCreated(event);
    users.set(event.id, { id: event.id, name, role, pin });
  }
  // Applied after every creation, so clock skew between Devices cannot put a
  // change before the User it belongs to. The change with the latest Device
  // time wins, as Devices share no other clock.
  for (const event of await events.ofType(USER_PIN_CHANGED)) {
    const { userId, pin } = userPinChanged(event);
    const user = users.get(userId);
    if (user) user.pin = pin;
  }
  for (const event of await events.ofType(USER_REMOVED))
    users.delete(userRemoved(event).userId);
  return users;
}

/** A User the Store ever had, with when an Administrator removed them, if she did. */
export type StoreUser = User & { removedAt: Date | null };

/**
 * Every User the Store ever had, removed ones included, by name, so what a
 * removed User recorded stays attributed to them.
 */
export async function listAllUsers({
  events,
}: Pick<Ports, "events">): Promise<StoreUser[]> {
  const users = new Map<string, StoreUser>();
  for (const event of await events.ofType(USER_CREATED)) {
    const { name, role } = userCreated(event);
    users.set(event.id, { id: event.id, name, role, removedAt: null });
  }
  // Oldest first, so the earliest removal stands.
  for (const event of await events.ofType(USER_REMOVED)) {
    const user = users.get(userRemoved(event).userId);
    if (user && !user.removedAt) user.removedAt = event.deviceTime;
  }
  return [...users.values()].toSorted((a, b) =>
    a.name.localeCompare(b.name, "es"),
  );
}

/** Every User, by name. */
export async function listUsers(ports: Pick<Ports, "events">): Promise<User[]> {
  return [...(await knownUsers(ports)).values()]
    .map(({ id, name, role }) => ({ id, name, role }))
    .toSorted((a, b) => a.name.localeCompare(b.name, "es"));
}

/** Unlocks a User's session on this Device, offline, against the last-synced PIN hash. */
export async function unlockSession(
  ports: Pick<Ports, "events">,
  deviceId: string,
  input: { userId: string; pin: string },
): Promise<{ ok: true; session: Session } | { ok: false; error: UnlockError }> {
  const user = (await knownUsers(ports)).get(input.userId);
  if (!user) return { ok: false, error: { kind: "UserNotFound" } };
  if (!(await pinMatches(input.pin, user.pin)))
    return { ok: false, error: { kind: "PinIncorrect" } };
  return {
    ok: true,
    session: {
      actor: { userId: user.id, role: user.role, deviceId },
      name: user.name,
    },
  };
}

export type AuthorizeError =
  { kind: "ReasonMissing" } | { kind: "PinIncorrect" };

/**
 * An Administrator approves one restricted action in person, inside another
 * User's session: her PIN is checked offline against the hashes this Device
 * last synced, so a new Administrator or a changed PIN counts only once the
 * Device has synced it. Nothing is recorded until the action is.
 */
export async function authorize(
  ports: Pick<Ports, "events">,
  input: { pin: string; reason: string },
): Promise<
  | { ok: true; authorization: Authorization; administrator: User }
  | { ok: false; error: AuthorizeError }
> {
  const reason = input.reason.trim();
  if (!reason) return { ok: false, error: { kind: "ReasonMissing" } };
  const administrators = [...(await knownUsers(ports)).values()]
    .filter((user) => user.role === "administrator")
    .toSorted((a, b) => a.name.localeCompare(b.name, "es"));
  // Checked together: each check is deliberately slow.
  const matches = await Promise.all(
    administrators.map((user) => pinMatches(input.pin, user.pin)),
  );
  const administrator = administrators.find((_, i) => matches[i]);
  if (!administrator) return { ok: false, error: { kind: "PinIncorrect" } };
  const { id, name, role } = administrator;
  return {
    ok: true,
    authorization: { authorizedBy: id, reason },
    administrator: { id, name, role },
  };
}

function isRole(value: unknown): value is Role {
  return value === "administrator" || value === "seller";
}

function userCreated(event: BusinessEvent): UserCreated {
  const { payload } = event;
  // Payloads arrive through sync from other Devices, so they are checked.
  if (
    typeof payload === "object" &&
    payload !== null &&
    "name" in payload &&
    typeof payload.name === "string" &&
    "role" in payload &&
    isRole(payload.role) &&
    "pin" in payload &&
    isPinHash(payload.pin)
  )
    return { name: payload.name, role: payload.role, pin: payload.pin };
  throw new Error(`Business Event ${event.id} is not a valid User.`);
}

function userPinChanged(event: BusinessEvent): UserPinChanged {
  const { payload } = event;
  if (
    typeof payload === "object" &&
    payload !== null &&
    "userId" in payload &&
    typeof payload.userId === "string" &&
    "pin" in payload &&
    isPinHash(payload.pin)
  )
    return { userId: payload.userId, pin: payload.pin };
  throw new Error(`Business Event ${event.id} is not a valid PIN change.`);
}

function userRemoved(event: BusinessEvent): UserRemoved {
  const { payload } = event;
  if (
    typeof payload === "object" &&
    payload !== null &&
    "userId" in payload &&
    typeof payload.userId === "string"
  )
    return { userId: payload.userId };
  throw new Error(`Business Event ${event.id} is not a valid User removal.`);
}
