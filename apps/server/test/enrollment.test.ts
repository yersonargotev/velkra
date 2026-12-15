import { describe, expect, test } from "bun:test";

import { inProcessApi } from "./support";

async function enrolledAdministratorDevice(
  api: Awaited<ReturnType<typeof inProcessApi>>,
) {
  const { body } = await api.post("/devices", {
    code: await api.bootstrapCode("A"),
  });
  return body as { deviceId: string; deviceSecret: string };
}

describe("enrolling the first Device with a bootstrap code", () => {
  test("redeeming the bootstrap code online enrolls the Device with its receipt prefix", async () => {
    const api = await inProcessApi();
    const code = await api.bootstrapCode("A");

    const { status, body } = await api.post("/devices", { code });

    expect(status).toBe(201);
    expect(body).toEqual({
      deviceId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      deviceSecret: expect.any(String),
      receiptPrefix: "A",
      syncUrl: "libsql://velkra-store.turso.io",
    });
  });

  test("a bootstrap code enrolls only one Device", async () => {
    const api = await inProcessApi();
    const code = await api.bootstrapCode("A");
    await api.post("/devices", { code });

    const second = await api.post("/devices", { code });

    expect(second).toEqual({
      status: 400,
      body: { error: "CodeNotRedeemable" },
    });
  });

  test("a bootstrap code expires after 24 hours", async () => {
    const api = await inProcessApi();
    const code = await api.bootstrapCode("A");

    api.clock.advanceMinutes(24 * 60);
    const redeemed = await api.post("/devices", { code });

    expect(redeemed).toEqual({
      status: 400,
      body: { error: "CodeNotRedeemable" },
    });
  });

  test("a code is accepted as people type it: lower case, without the dash", async () => {
    const api = await inProcessApi();
    const code = await api.bootstrapCode("A");

    const { status } = await api.post("/devices", {
      code: ` ${code.replace("-", "").toLowerCase()} `,
    });

    expect(status).toBe(201);
  });

  test("an unknown code enrolls nothing", async () => {
    const api = await inProcessApi();

    const { status, body } = await api.post("/devices", { code: "ABCD-EFGH" });

    expect(status).toBe(400);
    expect(body).toEqual({ error: "CodeNotRedeemable" });
  });
});

describe("an Administrator Device enrolls another Device", () => {
  test("its enrollment code enrolls the new Device with the prefix the Administrator assigned", async () => {
    const api = await inProcessApi();
    const admin = await enrolledAdministratorDevice(api);

    const issued = await api.post(
      "/enrollment-codes",
      { receiptPrefix: "b" },
      admin.deviceSecret,
    );
    const redeemed = await api.post("/devices", { code: issued.body.code });

    expect(issued).toEqual({
      status: 201,
      body: {
        code: expect.stringMatching(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/),
        expiresAt: "2026-12-15T15:10:00.000Z",
      },
    });
    expect(redeemed.status).toBe(201);
    expect(redeemed.body.receiptPrefix).toBe("B");
    expect(redeemed.body.deviceId).not.toBe(admin.deviceId);
  });

  test("an enrollment code expires after 10 minutes", async () => {
    const api = await inProcessApi();
    const admin = await enrolledAdministratorDevice(api);
    const issued = await api.post(
      "/enrollment-codes",
      { receiptPrefix: "B" },
      admin.deviceSecret,
    );

    api.clock.advanceMinutes(10);
    const redeemed = await api.post("/devices", { code: issued.body.code });

    expect(redeemed).toEqual({
      status: 400,
      body: { error: "CodeNotRedeemable" },
    });
  });

  test("an enrollment code still works just before it expires", async () => {
    const api = await inProcessApi();
    const admin = await enrolledAdministratorDevice(api);
    const issued = await api.post(
      "/enrollment-codes",
      { receiptPrefix: "B" },
      admin.deviceSecret,
    );

    api.clock.advanceMinutes(9.9);
    const redeemed = await api.post("/devices", { code: issued.body.code });

    expect(redeemed.status).toBe(201);
  });

  test("an enrollment code enrolls only one Device", async () => {
    const api = await inProcessApi();
    const admin = await enrolledAdministratorDevice(api);
    const issued = await api.post(
      "/enrollment-codes",
      { receiptPrefix: "B" },
      admin.deviceSecret,
    );
    await api.post("/devices", { code: issued.body.code });

    const second = await api.post("/devices", { code: issued.body.code });

    expect(second).toEqual({
      status: 400,
      body: { error: "CodeNotRedeemable" },
    });
  });

  test("only an enrolled Device issues enrollment codes", async () => {
    const api = await inProcessApi();

    const anonymous = await api.post("/enrollment-codes", {
      receiptPrefix: "B",
    });
    const forged = await api.post(
      "/enrollment-codes",
      { receiptPrefix: "B" },
      "not-a-device-secret",
    );

    expect(anonymous).toEqual({
      status: 401,
      body: { error: "DeviceNotEnrolled" },
    });
    expect(forged).toEqual({
      status: 401,
      body: { error: "DeviceNotEnrolled" },
    });
  });

  test("a receipt prefix belongs to one Device, so receipt numbers never collide", async () => {
    const api = await inProcessApi();
    const admin = await enrolledAdministratorDevice(api);
    const first = await api.post(
      "/enrollment-codes",
      { receiptPrefix: "B" },
      admin.deviceSecret,
    );

    const takenByDevice = await api.post(
      "/enrollment-codes",
      { receiptPrefix: "A" },
      admin.deviceSecret,
    );
    const takenByCode = await api.post(
      "/enrollment-codes",
      { receiptPrefix: "B" },
      admin.deviceSecret,
    );

    expect(first.status).toBe(201);
    expect(takenByDevice).toEqual({
      status: 409,
      body: { error: "ReceiptPrefixTaken" },
    });
    expect(takenByCode).toEqual({
      status: 409,
      body: { error: "ReceiptPrefixTaken" },
    });
  });

  test("the prefix of an expired, unused code can be assigned again", async () => {
    const api = await inProcessApi();
    const admin = await enrolledAdministratorDevice(api);
    await api.post(
      "/enrollment-codes",
      { receiptPrefix: "B" },
      admin.deviceSecret,
    );

    api.clock.advanceMinutes(10);
    const again = await api.post(
      "/enrollment-codes",
      { receiptPrefix: "B" },
      admin.deviceSecret,
    );

    expect(again.status).toBe(201);
  });

  test.each(["", "A1", "ABCD", "Ñ"])(
    "a receipt prefix of %p is refused",
    async (receiptPrefix) => {
      const api = await inProcessApi();
      const admin = await enrolledAdministratorDevice(api);

      const issued = await api.post(
        "/enrollment-codes",
        { receiptPrefix },
        admin.deviceSecret,
      );

      expect(issued).toEqual({
        status: 400,
        body: { error: "ReceiptPrefixInvalid" },
      });
    },
  );
});
