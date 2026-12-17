import type { Client } from "@libsql/client";

import type { Clock } from "@velkra/core/events";

import { createAgentConnections } from "./agents/connections";
import { createDeviceRegistry } from "./devices/registry";

/**
 * The registries in the API's access database, its tables created: the
 * enrolled Devices and the Agent Connections they approve.
 */
export async function openAccess(db: Client, clock: Clock) {
  const devices = createDeviceRegistry(db, clock);
  const agents = createAgentConnections(db, clock);
  await devices.prepare();
  // Agent Connections name the Device that approved them.
  await agents.prepare();
  return { devices, agents };
}
