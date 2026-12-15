import type { Actor } from "@velkra/core/events";

const DEVICE_ID_KEY = "velkra.deviceId";

function deviceId() {
  let id = localStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(DEVICE_ID_KEY, id);
  }
  return id;
}

/**
 * Who is using this Device. Until enrollment and PIN unlock exist, every
 * record is attributed to one provisional Administrator on a Device id this
 * browser keeps.
 */
export function currentActor(): Actor {
  return {
    userId: "provisional-administrator",
    role: "administrator",
    deviceId: deviceId(),
  };
}
