import { openingState } from "@velkra/core/opening-state";

import { deviceEvents } from "./device-ports";
import { listedCollection } from "./event-collection";

/** The confirmed Opening State, as its one item; empty until the Administrator confirms it. */
export const openingStateCollection = listedCollection(
  "opening-state",
  async () => {
    const confirmed = await openingState({ events: deviceEvents });
    return confirmed ? [confirmed] : [];
  },
);
