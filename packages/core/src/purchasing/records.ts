/** What every purchasing command shares: recording a Business Event and reading synced payloads. */
import type { Actor, BusinessEvent, Ports } from "../events";

/** Records a purchasing Business Event by `actor`, now. */
export function append(
  { events, clock, ids }: Ports,
  actor: Actor,
  type: string,
  payload: unknown,
) {
  return events.append({
    id: ids.next(),
    type,
    domain: "purchasing",
    payload,
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: clock.now(),
    authorization: null,
  });
}

/** Oldest first in Device time, as Devices share no other clock. */
export function inDeviceTime(a: BusinessEvent, b: BusinessEvent) {
  return (
    a.deviceTime.getTime() - b.deviceTime.getTime() || a.id.localeCompare(b.id)
  );
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isOptionalText(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

export function invalid(event: BusinessEvent): never {
  // Payloads arrive through sync from other Devices, so they are checked.
  throw new Error(`Business Event ${event.id} is not a valid ${event.type}.`);
}
