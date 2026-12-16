import { describe, expect, test } from "bun:test";

import {
  changePin,
  createFirstAdministrator,
  createUser,
  listUsers,
  removeUser,
  sessionIdle,
  unlockSession,
} from "@velkra/core/access";
import type { Actor } from "@velkra/core/events";

import { businessEvents } from "../src/schema";
import { inMemoryCore, seller } from "./support";

/** A Device whose first Administrator, Marta (PIN 4821), is unlocked. */
async function storeWithAdministrator() {
  const core = await inMemoryCore();
  const created = await createFirstAdministrator(core.ports, "device-a", {
    name: "Marta",
    pin: "4821",
  });
  if (!created.ok) throw new Error("No first Administrator.");
  const marta: Actor = {
    userId: created.user.id,
    role: "administrator",
    deviceId: "device-a",
  };
  return { ...core, marta };
}

describe("the Store's first Administrator", () => {
  test("is created on a Device with no Users and unlocks with her PIN", async () => {
    const { ports } = await inMemoryCore();

    const created = await createFirstAdministrator(ports, "device-a", {
      name: "Marta",
      pin: "4821",
    });

    expect(created.ok).toBe(true);
    expect(await listUsers(ports)).toEqual([
      { id: expect.any(String), name: "Marta", role: "administrator" },
    ]);
    const [marta] = await listUsers(ports);
    const unlocked = await unlockSession(ports, "device-a", {
      userId: marta!.id,
      pin: "4821",
    });
    expect(unlocked).toEqual({
      ok: true,
      session: {
        actor: {
          userId: marta!.id,
          role: "administrator",
          deviceId: "device-a",
        },
        name: "Marta",
      },
    });
  });

  test("cannot be created once the Device knows a User", async () => {
    const { ports } = await storeWithAdministrator();

    const result = await createFirstAdministrator(ports, "device-a", {
      name: "Intruso",
      pin: "0000",
    });

    expect(result).toEqual({ ok: false, error: { kind: "UsersExist" } });
    expect((await listUsers(ports)).map((user) => user.name)).toEqual([
      "Marta",
    ]);
  });
});

describe("the Administrator creates Users", () => {
  test("a Seller she creates unlocks a Seller session with his own PIN", async () => {
    const { ports, marta } = await storeWithAdministrator();

    const created = await createUser(ports, marta, {
      name: "Beto",
      role: "seller",
      pin: "1357",
    });

    expect(created).toEqual({
      ok: true,
      user: { id: expect.any(String), name: "Beto", role: "seller" },
    });
    const betoId = created.ok ? created.user.id : "";
    expect(
      await unlockSession(ports, "device-a", { userId: betoId, pin: "1357" }),
    ).toEqual({
      ok: true,
      session: {
        actor: { userId: betoId, role: "seller", deviceId: "device-a" },
        name: "Beto",
      },
    });
  });

  test("another Administrator she creates unlocks an Administrator session", async () => {
    const { ports, marta } = await storeWithAdministrator();

    const created = await createUser(ports, marta, {
      name: "Lucía",
      role: "administrator",
      pin: "2468",
    });

    const id = created.ok ? created.user.id : "";
    const unlocked = await unlockSession(ports, "device-b", {
      userId: id,
      pin: "2468",
    });
    expect(unlocked.ok && unlocked.session.actor.role).toBe("administrator");
  });

  test("records who created the User, on which Device", async () => {
    const { db, ports, marta } = await storeWithAdministrator();

    await createUser(ports, marta, {
      name: "Beto",
      role: "seller",
      pin: "1357",
    });

    const rows = await db.select().from(businessEvents);
    expect(rows.at(-1)).toMatchObject({
      type: "UserCreated",
      domain: "access",
      userId: marta.userId,
      deviceId: "device-a",
    });
  });

  test("keeps only a slow, salted hash of each PIN", async () => {
    const { db, ports, marta } = await storeWithAdministrator();

    await createUser(ports, marta, {
      name: "Beto",
      role: "seller",
      pin: "4821",
    });

    const pins = (await db.select().from(businessEvents)).map(
      (row) => (row.payload as { pin: unknown }).pin,
    );
    expect(JSON.stringify(pins)).not.toContain("4821");
    const [first, second] = pins as { salt: string; hash: string }[];
    expect(first).toMatchObject({
      algorithm: "PBKDF2-SHA256",
      iterations: 600_000,
    });
    // The same PIN under two salts hashes differently.
    expect(first!.salt).not.toBe(second!.salt);
    expect(first!.hash).not.toBe(second!.hash);
  });

  test("lists Users by name", async () => {
    const { ports, marta } = await storeWithAdministrator();
    await createUser(ports, marta, {
      name: "Zoe",
      role: "seller",
      pin: "1111",
    });
    await createUser(ports, marta, {
      name: "Ana",
      role: "seller",
      pin: "2222",
    });

    expect((await listUsers(ports)).map((user) => user.name)).toEqual([
      "Ana",
      "Marta",
      "Zoe",
    ]);
  });
});

describe("the Administrator changes a User's PIN", () => {
  test("the new PIN unlocks and the old one no longer does", async () => {
    const { ports, marta } = await storeWithAdministrator();
    const created = await createUser(ports, marta, {
      name: "Beto",
      role: "seller",
      pin: "1357",
    });
    const userId = created.ok ? created.user.id : "";

    expect(await changePin(ports, marta, { userId, pin: "9753" })).toEqual({
      ok: true,
    });

    expect(
      (await unlockSession(ports, "device-a", { userId, pin: "9753" })).ok,
    ).toBe(true);
    expect(
      await unlockSession(ports, "device-a", { userId, pin: "1357" }),
    ).toEqual({ ok: false, error: { kind: "PinIncorrect" } });
  });

  test("her own PIN too", async () => {
    const { ports, marta } = await storeWithAdministrator();

    await changePin(ports, marta, { userId: marta.userId, pin: "0000" });

    expect(
      (
        await unlockSession(ports, "device-a", {
          userId: marta.userId,
          pin: "0000",
        })
      ).ok,
    ).toBe(true);
  });

  test("a Seller cannot change a PIN, not even his own", async () => {
    const { ports, marta } = await storeWithAdministrator();
    const created = await createUser(ports, marta, {
      name: "Beto",
      role: "seller",
      pin: "1357",
    });
    const beto: Actor = {
      userId: created.ok ? created.user.id : "",
      role: "seller",
      deviceId: "device-a",
    };

    expect(
      await changePin(ports, beto, { userId: beto.userId, pin: "0000" }),
    ).toEqual({ ok: false, error: { kind: "AdministratorOnly" } });
    expect(
      (
        await unlockSession(ports, "device-a", {
          userId: beto.userId,
          pin: "1357",
        })
      ).ok,
    ).toBe(true);
  });

  test("an unknown User or an invalid PIN is refused", async () => {
    const { ports, marta } = await storeWithAdministrator();

    expect(
      await changePin(ports, marta, { userId: "nobody", pin: "0000" }),
    ).toEqual({ ok: false, error: { kind: "UserNotFound" } });
    expect(
      await changePin(ports, marta, { userId: marta.userId, pin: "12" }),
    ).toEqual({ ok: false, error: { kind: "PinInvalid" } });
  });
});

describe("the Administrator removes a User", () => {
  test("a removed User is no longer listed and can no longer unlock", async () => {
    const { ports, marta } = await storeWithAdministrator();
    const created = await createUser(ports, marta, {
      name: "Beto",
      role: "seller",
      pin: "1357",
    });
    const userId = created.ok ? created.user.id : "";

    expect(await removeUser(ports, marta, { userId })).toEqual({ ok: true });

    expect((await listUsers(ports)).map((user) => user.name)).toEqual([
      "Marta",
    ]);
    expect(
      await unlockSession(ports, "device-a", { userId, pin: "1357" }),
    ).toEqual({ ok: false, error: { kind: "UserNotFound" } });
  });

  test("records who removed the User, on which Device", async () => {
    const { db, ports, marta } = await storeWithAdministrator();
    const created = await createUser(ports, marta, {
      name: "Beto",
      role: "seller",
      pin: "1357",
    });

    await removeUser(ports, marta, {
      userId: created.ok ? created.user.id : "",
    });

    const rows = await db.select().from(businessEvents);
    expect(rows.at(-1)).toMatchObject({
      type: "UserRemoved",
      domain: "access",
      userId: marta.userId,
      deviceId: "device-a",
    });
  });

  test("she cannot remove herself, so the Store keeps an Administrator", async () => {
    const { ports, marta } = await storeWithAdministrator();

    expect(await removeUser(ports, marta, { userId: marta.userId })).toEqual({
      ok: false,
      error: { kind: "RemovingSelf" },
    });
    expect(await listUsers(ports)).toHaveLength(1);
  });

  test("removing Users never reopens the Store to a new first Administrator", async () => {
    const { ports, marta } = await storeWithAdministrator();
    const created = await createUser(ports, marta, {
      name: "Beto",
      role: "seller",
      pin: "1357",
    });
    await removeUser(ports, marta, {
      userId: created.ok ? created.user.id : "",
    });

    expect(
      await createFirstAdministrator(ports, "device-a", {
        name: "Intruso",
        pin: "0000",
      }),
    ).toEqual({ ok: false, error: { kind: "UsersExist" } });
  });

  test("a Seller cannot remove Users", async () => {
    const { ports, marta } = await storeWithAdministrator();

    expect(await removeUser(ports, seller, { userId: marta.userId })).toEqual({
      ok: false,
      error: { kind: "AdministratorOnly" },
    });
    expect(await listUsers(ports)).toHaveLength(1);
  });

  test("an unknown or already removed User is refused", async () => {
    const { ports, marta } = await storeWithAdministrator();
    const created = await createUser(ports, marta, {
      name: "Beto",
      role: "seller",
      pin: "1357",
    });
    const userId = created.ok ? created.user.id : "";
    await removeUser(ports, marta, { userId });

    expect(await removeUser(ports, marta, { userId })).toEqual({
      ok: false,
      error: { kind: "UserNotFound" },
    });
    expect(await removeUser(ports, marta, { userId: "nobody" })).toEqual({
      ok: false,
      error: { kind: "UserNotFound" },
    });
  });

  test("a removed User's PIN can no longer be changed", async () => {
    const { ports, marta } = await storeWithAdministrator();
    const created = await createUser(ports, marta, {
      name: "Beto",
      role: "seller",
      pin: "1357",
    });
    const userId = created.ok ? created.user.id : "";
    await removeUser(ports, marta, { userId });

    expect(await changePin(ports, marta, { userId, pin: "0000" })).toEqual({
      ok: false,
      error: { kind: "UserNotFound" },
    });
  });
});

describe("an unlocked session", () => {
  test("locks after 10 idle minutes", () => {
    const lastActiveAt = new Date("2026-12-15T15:00:00Z");

    expect(sessionIdle(lastActiveAt, new Date("2026-12-15T15:09:59Z"))).toBe(
      false,
    );
    expect(sessionIdle(lastActiveAt, new Date("2026-12-15T15:10:00Z"))).toBe(
      true,
    );
  });
});

describe("a User is refused and nothing is recorded", () => {
  test("a Seller cannot create Users", async () => {
    const { ports } = await storeWithAdministrator();

    const result = await createUser(ports, seller, {
      name: "Beto",
      role: "seller",
      pin: "1357",
    });

    expect(result).toEqual({
      ok: false,
      error: { kind: "AdministratorOnly" },
    });
    expect(await listUsers(ports)).toHaveLength(1);
  });

  test.each([
    ["a blank name", { name: "  ", pin: "1357" }, "NameMissing"],
    ["a PIN of three digits", { name: "Beto", pin: "135" }, "PinInvalid"],
    ["a PIN of five digits", { name: "Beto", pin: "13579" }, "PinInvalid"],
    ["a PIN with letters", { name: "Beto", pin: "13a7" }, "PinInvalid"],
  ] as const)("a User with %s", async (_, input, kind) => {
    const { ports, marta } = await storeWithAdministrator();

    const result = await createUser(ports, marta, { ...input, role: "seller" });

    expect(result).toEqual({ ok: false, error: { kind } });
    expect(await listUsers(ports)).toHaveLength(1);
  });

  test("a wrong PIN does not unlock", async () => {
    const { ports, marta } = await storeWithAdministrator();

    expect(
      await unlockSession(ports, "device-a", {
        userId: marta.userId,
        pin: "4822",
      }),
    ).toEqual({ ok: false, error: { kind: "PinIncorrect" } });
  });
});
