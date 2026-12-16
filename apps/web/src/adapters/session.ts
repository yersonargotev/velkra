import type { Actor } from "@velkra/core/events";

import { enrollment } from "./enrollment";

/**
 * Who is using this Device. Until PIN unlock exists, every record is
 * attributed to one provisional Administrator on the enrolled Device.
 */
export function currentActor(): Actor {
  const enrolled = enrollment();
  if (!enrolled) throw new Error("This Device is not enrolled.");
  return {
    userId: "provisional-administrator",
    role: "administrator",
    deviceId: enrolled.deviceId,
  };
}
