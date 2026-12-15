import { describe, expect, test } from "bun:test";

import { inProcessApi } from "./support";

describe("Turso tokens", () => {
  test("an enrolled Device gets a token that lasts 60 minutes or less", async () => {
    const api = await inProcessApi();
    const { body: device } = await api.post("/devices", {
      code: await api.bootstrapCode("A"),
    });

    const { status, body } = await api.post(
      "/sync/token",
      {},
      device.deviceSecret,
    );

    expect(status).toBe(200);
    expect(body.token).toBe("turso-jwt");
    const lifetime =
      new Date(body.expiresAt).getTime() - api.clock.now().getTime();
    expect(lifetime).toBeGreaterThan(0);
    expect(lifetime).toBeLessThanOrEqual(60 * 60_000);
  });

  test("a Device that is not enrolled gets no token", async () => {
    const api = await inProcessApi();

    const anonymous = await api.post("/sync/token", {});
    const forged = await api.post("/sync/token", {}, "not-a-device-secret");

    expect(anonymous).toEqual({
      status: 401,
      body: { error: "DeviceNotEnrolled" },
    });
    expect(forged).toEqual({
      status: 401,
      body: { error: "DeviceNotEnrolled" },
    });
  });
});
