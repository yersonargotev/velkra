import { activityHistory } from "@velkra/core/oversight";

import { deviceEvents } from "./device-ports";
import { listedCollection } from "./event-collection";
import { currentActor } from "./session";

/**
 * The Activity History of every Business Event this Device holds, for the
 * unlocked Administrator; empty for a Seller. An entry changes when its
 * arrival stamp syncs in.
 */
export const activityCollection = listedCollection("activity", async () => {
  const result = await activityHistory(
    { events: deviceEvents },
    currentActor(),
  );
  return result.ok ? result.entries : [];
});
