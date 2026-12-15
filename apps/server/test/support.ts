import { createClient } from "@libsql/client";

import { createApp } from "../src/app";
import { createDeviceRegistry } from "../src/devices/registry";

/** A Clock the test moves by hand. */
export function fixedClock(iso: string) {
  let now = new Date(iso);
  return {
    now: () => new Date(now),
    advanceMinutes: (minutes: number) => {
      now = new Date(now.getTime() + minutes * 60_000);
    },
  };
}

/** The API in process, on a fresh in-memory access database. */
export async function inProcessApi() {
  const clock = fixedClock("2026-12-15T15:00:00Z");
  const devices = createDeviceRegistry(
    createClient({ url: ":memory:" }),
    clock,
  );
  await devices.prepare();
  const app = createApp({
    devices,
    syncUrl: "libsql://velkra-store.turso.io",
    tokens: {
      // Shaped like the Turso Platform API's answer: a JWT that lasts one hour.
      issue: async () => ({
        token: "turso-jwt",
        expiresAt: new Date(clock.now().getTime() + 60 * 60_000),
      }),
    },
  });

  async function post(path: string, request: unknown, deviceSecret?: string) {
    const response = await app.request(path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(deviceSecret ? { authorization: `Bearer ${deviceSecret}` } : {}),
      },
      body: JSON.stringify(request),
    });
    // Tests read the answer's fields directly.
    // oxlint-disable-next-line typescript/no-explicit-any
    const body: Record<string, any> = JSON.parse(await response.text());
    return { status: response.status, body };
  }

  /** What the developer runs on the server to enroll the first Device. */
  async function bootstrapCode(prefix: string) {
    const result = await devices.issueBootstrapCode(prefix);
    if (!result.ok) throw new Error(result.error.kind);
    return result.issued.code;
  }

  return { clock, post, bootstrapCode };
}
