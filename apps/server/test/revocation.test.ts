import { describe, expect, test } from "bun:test";

import { createClient } from "@libsql/client";

import { inProcessApi } from "./support";

/** An Administrator's Device, A, and another Device, B, it enrolled. */
async function storeWithTwoDevices() {
  const api = await inProcessApi();
  const a = await api.enrolledDevice("A");
  const issued = await api.post(
    "/enrollment-codes",
    { receiptPrefix: "B" },
    a.deviceSecret,
  );
  const { body: b } = await api.post("/devices", { code: issued.body.code });
  return { api, a, b };
}

describe("an Administrator's Device lists the Store's Devices", () => {
  test("each with its receipt prefix and when it was enrolled", async () => {
    const { api, a, b } = await storeWithTwoDevices();

    const listed = await api.get("/devices", a.deviceSecret);

    expect(listed).toEqual({
      status: 200,
      body: {
        devices: [
          {
            deviceId: a.deviceId,
            receiptPrefix: "A",
            enrolledAt: "2026-12-15T15:00:00.000Z",
            revokedAt: null,
          },
          {
            deviceId: b.deviceId,
            receiptPrefix: "B",
            enrolledAt: "2026-12-15T15:00:00.000Z",
            revokedAt: null,
          },
        ],
        agentConnections: [],
      },
    });
  });

  test("only for enrolled Devices", async () => {
    const api = await inProcessApi();

    expect(await api.get("/devices")).toEqual({
      status: 401,
      body: { error: "DeviceNotEnrolled" },
    });
  });
});

describe("an Administrator's Device revokes a lost Device", () => {
  test("the revoked Device is refused new Turso tokens; the others keep getting them", async () => {
    const { api, a, b } = await storeWithTwoDevices();
    api.clock.advanceMinutes(30);

    const revoked = await api.post(
      `/devices/${b.deviceId}/revoke`,
      {},
      a.deviceSecret,
    );

    expect(revoked).toEqual({
      status: 200,
      body: { deviceId: b.deviceId, revokedAt: "2026-12-15T15:30:00.000Z" },
    });
    expect(await api.post("/sync/token", {}, b.deviceSecret)).toEqual({
      status: 403,
      body: { error: "DeviceRevoked" },
    });
    expect((await api.post("/sync/token", {}, a.deviceSecret)).status).toBe(
      200,
    );
  });

  test("the list shows when it was revoked", async () => {
    const { api, a, b } = await storeWithTwoDevices();
    await api.post(`/devices/${b.deviceId}/revoke`, {}, a.deviceSecret);

    const { body } = await api.get("/devices", a.deviceSecret);

    expect(body.devices[1]).toEqual({
      deviceId: b.deviceId,
      receiptPrefix: "B",
      enrolledAt: "2026-12-15T15:00:00.000Z",
      revokedAt: "2026-12-15T15:00:00.000Z",
    });
  });

  test("the revoked Device can no longer list, revoke, or enroll Devices", async () => {
    const { api, a, b } = await storeWithTwoDevices();
    await api.post(`/devices/${b.deviceId}/revoke`, {}, a.deviceSecret);

    const refused = { status: 403, body: { error: "DeviceRevoked" } };
    expect(await api.get("/devices", b.deviceSecret)).toEqual(refused);
    expect(
      await api.post(`/devices/${a.deviceId}/revoke`, {}, b.deviceSecret),
    ).toEqual(refused);
    expect(
      await api.post(
        "/enrollment-codes",
        { receiptPrefix: "C" },
        b.deviceSecret,
      ),
    ).toEqual(refused);
  });

  test("an unused code the revoked Device issued no longer enrolls", async () => {
    const { api, a, b } = await storeWithTwoDevices();
    const issued = await api.post(
      "/enrollment-codes",
      { receiptPrefix: "C" },
      b.deviceSecret,
    );
    await api.post(`/devices/${b.deviceId}/revoke`, {}, a.deviceSecret);

    expect(await api.post("/devices", { code: issued.body.code })).toEqual({
      status: 400,
      body: { error: "CodeNotRedeemable" },
    });
  });

  test("its receipt prefix stays taken, so receipt numbers never collide", async () => {
    const { api, a, b } = await storeWithTwoDevices();
    await api.post(`/devices/${b.deviceId}/revoke`, {}, a.deviceSecret);

    expect(
      await api.post(
        "/enrollment-codes",
        { receiptPrefix: "B" },
        a.deviceSecret,
      ),
    ).toEqual({ status: 409, body: { error: "ReceiptPrefixTaken" } });
  });

  test("revoking it again keeps the first revocation time", async () => {
    const { api, a, b } = await storeWithTwoDevices();
    await api.post(`/devices/${b.deviceId}/revoke`, {}, a.deviceSecret);
    api.clock.advanceMinutes(5);

    const again = await api.post(
      `/devices/${b.deviceId}/revoke`,
      {},
      a.deviceSecret,
    );

    expect(again.body.revokedAt).toBe("2026-12-15T15:00:00.000Z");
  });

  test("a Device cannot revoke itself", async () => {
    const { api, a } = await storeWithTwoDevices();

    expect(
      await api.post(`/devices/${a.deviceId}/revoke`, {}, a.deviceSecret),
    ).toEqual({ status: 409, body: { error: "RevokingThisDevice" } });
    expect((await api.post("/sync/token", {}, a.deviceSecret)).status).toBe(
      200,
    );
  });

  test("an unknown Device is not found", async () => {
    const { api, a } = await storeWithTwoDevices();

    expect(
      await api.post("/devices/no-such-device/revoke", {}, a.deviceSecret),
    ).toEqual({ status: 404, body: { error: "DeviceNotFound" } });
  });
});

test("an access database from before revocation keeps its Devices and can revoke them", async () => {
  const accessDatabase = createClient({ url: ":memory:" });
  const before = await inProcessApi(accessDatabase);
  const a = await before.enrolledDevice("A");
  const b = await before.enrolledDevice("B");
  // The devices table as it was created before revocation existed.
  await accessDatabase.execute("pragma foreign_keys = off");
  await accessDatabase.batch(
    [
      "alter table devices rename to devices_now",
      `create table devices (
        id text primary key,
        secret_hash text not null unique,
        receipt_prefix text not null unique,
        enrolled_at integer not null
      )`,
      "insert into devices select id, secret_hash, receipt_prefix, enrolled_at from devices_now",
      "drop table devices_now",
    ],
    "write",
  );

  const api = await inProcessApi(accessDatabase);
  await api.post(`/devices/${b.deviceId}/revoke`, {}, a.deviceSecret);

  expect((await api.post("/sync/token", {}, a.deviceSecret)).status).toBe(200);
  expect((await api.post("/sync/token", {}, b.deviceSecret)).status).toBe(403);
});
