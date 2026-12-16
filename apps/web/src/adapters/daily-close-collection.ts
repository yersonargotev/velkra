import {
  listDailyCloses,
  listDeviceLastRecords,
  openDailyClose,
} from "@velkra/core/daily-close";

import { deviceEvents } from "./device-ports";
import { listedCollection } from "./event-collection";

/**
 * What the next Daily Close covers, as its one item: it changes with every
 * record made here or synced in, and empties once a close confirms it.
 */
export const openDailyCloseCollection = listedCollection(
  "open-daily-close",
  async () => [
    { ...(await openDailyClose({ events: deviceEvents })), id: "open" },
  ],
);

/** Every confirmed Daily Close, oldest first. None of them ever changes. */
export const dailyClosesCollection = listedCollection("daily-closes", () =>
  listDailyCloses({ events: deviceEvents }),
);

/**
 * Each Device's latest record here, keyed by Device. It reads every Business
 * Event, so only the close's screen subscribes to it, never Home.
 */
export const deviceLastRecordsCollection = listedCollection(
  "device-last-records",
  async () =>
    (await listDeviceLastRecords({ events: deviceEvents })).map(
      ({ deviceId, lastRecordAt }) => ({
        id: deviceId,
        deviceId,
        lastRecordAt,
      }),
    ),
);
