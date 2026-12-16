/**
 * Photos Users attach to records, such as the evidence of a Cash Movement.
 * Each photo is its own Business Event, so listing records never loads their
 * photos: a screen reads one photo when it shows it.
 */
import type { Actor, Ports } from "../events";

const PHOTO_TAKEN = "PhotoTaken";

/**
 * The longest photo a record keeps, as a data URL: about 450 KB of image.
 * Devices compress photos well below it before storing them.
 */
export const MAX_PHOTO_LENGTH = 600_000;

const DATA_URL = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

/** Whether `value` is a photo a record can keep: a JPEG, PNG, or WebP data URL within the limit. */
export function isPhoto(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= MAX_PHOTO_LENGTH &&
    DATA_URL.test(value)
  );
}

/** Stores a photo checked with `isPhoto` and returns its id, for the record that names it. */
export async function storePhoto(
  { events, clock, ids }: Ports,
  actor: Actor,
  photo: string,
) {
  if (!isPhoto(photo)) throw new Error("Not a photo a record can keep.");
  const event = await events.append({
    id: ids.next(),
    type: PHOTO_TAKEN,
    domain: "photos",
    payload: { photo },
    corrects: null,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: clock.now(),
    authorization: null,
  });
  return event.id;
}

/** The photo with that id, as a data URL, or null when this Device does not have it. */
export async function readPhoto(
  { events }: Pick<Ports, "events">,
  id: string,
): Promise<string | null> {
  const event = await events.byId(id);
  if (event?.type !== PHOTO_TAKEN) return null;
  const { payload } = event;
  const photo: unknown =
    typeof payload === "object" && payload !== null && "photo" in payload
      ? payload.photo
      : null;
  return isPhoto(photo) ? photo : null;
}
