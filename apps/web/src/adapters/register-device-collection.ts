import { registerDevice } from "@velkra/core/access";

import { deviceEvents } from "./device-ports";
import { listedCollection } from "./event-collection";

/** The Register Device, as its one item, or no item until the Administrator designates one. */
export const registerDeviceCollection = listedCollection(
  "register-device",
  async () => {
    const designated = await registerDevice({ events: deviceEvents });
    return designated ? [{ ...designated, id: "register-device" }] : [];
  },
);
