import { afterAll, describe, expect, test } from "bun:test";

import {
  anonymizeCustomer,
  editCustomer,
  eraseAnonymizedCustomerData,
  listCustomers,
  recordCustomer,
} from "@velkra/core/customers";

import { businessEvents } from "../src/schema";
import {
  administrator,
  fixedClock,
  inMemoryCore,
  scratchSpace,
  seller,
} from "./support";

const laura = {
  name: "Laura Gómez",
  phone: "300 123 4567",
  address: "",
  identityDocument: "",
  dataConsent: true,
};

describe("recording a Customer", () => {
  test("a Seller records a Customer with Data Consent, who captured it, and when", async () => {
    const { ports } = await inMemoryCore(fixedClock("2026-12-15T20:41:00Z"));

    const result = await recordCustomer(ports, seller, laura);

    expect(result.ok).toBe(true);
    const customers: unknown = await listCustomers(ports);
    expect(customers).toEqual([
      {
        id: expect.any(String),
        details: {
          name: "Laura Gómez",
          phone: "3001234567",
          address: null,
          identityDocument: null,
        },
        dataConsent: {
          capturedBy: "user-seller",
          capturedAt: new Date("2026-12-15T20:41:00Z"),
        },
        anonymized: false,
        history: [
          {
            id: expect.any(String),
            change: "recorded",
            by: "user-seller",
            at: new Date("2026-12-15T20:41:00Z"),
            details: {
              name: "Laura Gómez",
              phone: "3001234567",
              address: null,
              identityDocument: null,
            },
          },
        ],
      },
    ]);
  });

  test("records the optional address and identity document, trimmed", async () => {
    const { ports } = await inMemoryCore();

    await recordCustomer(ports, seller, {
      ...laura,
      name: "  Laura Gómez ",
      phone: "(300) 123-4567",
      address: " Calle 10 # 4-32 ",
      identityDocument: " CC 52.123.456 ",
    });

    const [customer] = await listCustomers(ports);
    expect(customer?.details).toEqual({
      name: "Laura Gómez",
      phone: "3001234567",
      address: "Calle 10 # 4-32",
      identityDocument: "CC 52.123.456",
    });
  });

  test("lists Customers by name", async () => {
    const { ports } = await inMemoryCore();

    await recordCustomer(ports, seller, { ...laura, name: "Óscar Ruiz" });
    await recordCustomer(ports, seller, { ...laura, name: "Ana Pérez" });
    await recordCustomer(ports, seller, laura);

    expect(
      (await listCustomers(ports)).map((customer) => customer.details?.name),
    ).toEqual(["Ana Pérez", "Laura Gómez", "Óscar Ruiz"]);
  });
});

describe("a Customer without the required data is refused and records nothing", () => {
  test.each([
    ["without Data Consent", { dataConsent: false }, "DataConsentMissing"],
    ["without a name", { name: "  " }, "NameMissing"],
    ["without a phone", { phone: " " }, "PhoneMissing"],
    ["with a phone too short", { phone: "12 34" }, "PhoneInvalid"],
    ["with letters in the phone", { phone: "300 ABC 4567" }, "PhoneInvalid"],
  ] as const)("%s", async (_, change, kind) => {
    const { ports } = await inMemoryCore();

    const result = await recordCustomer(ports, seller, { ...laura, ...change });

    expect(result).toEqual({ ok: false, error: { kind } });
    expect(await listCustomers(ports)).toEqual([]);
  });
});

/** A Device holding Laura, recorded by the Seller at 15:00 UTC. */
async function storeWithLaura() {
  const clock = fixedClock("2026-12-15T15:00:00Z");
  const core = await inMemoryCore(clock);
  const recorded = await recordCustomer(core.ports, seller, {
    ...laura,
    identityDocument: "52123456",
  });
  if (!recorded.ok) throw new Error("Laura was not recorded.");
  return { ...core, clock, lauraId: recorded.customer.id };
}

const lauraDetails = {
  name: "Laura Gómez",
  phone: "3001234567",
  address: null,
  identityDocument: "52123456",
};

describe("editing a Customer keeps the change history", () => {
  test("the new details replace the old ones, and both stay in the history", async () => {
    const { ports, clock, lauraId } = await storeWithLaura();
    clock.set("2026-12-16T13:00:00Z");

    const result = await editCustomer(ports, administrator, {
      customerId: lauraId,
      name: "Laura Gómez",
      phone: "310 555 0000",
      address: "Calle 10 # 4-32",
      identityDocument: "52123456",
    });

    expect(result).toEqual({ ok: true });
    const [customer] = await listCustomers(ports);
    const edited = {
      ...lauraDetails,
      phone: "3105550000",
      address: "Calle 10 # 4-32",
    };
    expect(customer?.details).toEqual(edited);
    expect(customer?.dataConsent).toEqual({
      capturedBy: "user-seller",
      capturedAt: new Date("2026-12-15T15:00:00Z"),
    });
    expect(customer?.history).toEqual([
      {
        id: expect.any(String),
        change: "recorded",
        by: "user-seller",
        at: new Date("2026-12-15T15:00:00Z"),
        details: lauraDetails,
      },
      {
        id: expect.any(String),
        change: "edited",
        by: "user-administrator",
        at: new Date("2026-12-16T13:00:00Z"),
        details: edited,
      },
    ]);
  });

  test("an edit that changes nothing is refused", async () => {
    const { ports, lauraId } = await storeWithLaura();

    const result = await editCustomer(ports, seller, {
      customerId: lauraId,
      ...laura,
      identityDocument: " 52123456 ",
    });

    expect(result).toEqual({ ok: false, error: { kind: "NothingChanged" } });
    expect((await listCustomers(ports))[0]?.history).toHaveLength(1);
  });

  test("an edit keeps the required data required", async () => {
    const { ports, lauraId } = await storeWithLaura();

    const result = await editCustomer(ports, seller, {
      customerId: lauraId,
      ...laura,
      phone: "",
    });

    expect(result).toEqual({ ok: false, error: { kind: "PhoneMissing" } });
    expect((await listCustomers(ports))[0]?.details).toEqual(lauraDetails);
  });

  test("an unknown Customer is refused", async () => {
    const { ports } = await storeWithLaura();

    const result = await editCustomer(ports, seller, {
      customerId: "nobody",
      ...laura,
    });

    expect(result).toEqual({ ok: false, error: { kind: "CustomerNotFound" } });
  });
});

/** Every stored payload, as the database holds it. */
async function storedPayloads(
  db: Awaited<ReturnType<typeof inMemoryCore>>["db"],
) {
  const rows = await db.select().from(businessEvents);
  return JSON.stringify(rows.map((row) => row.payload));
}

describe("anonymizing a Customer", () => {
  test("removes their personal data from every stored event and keeps the Customer", async () => {
    const { db, ports, clock, lauraId } = await storeWithLaura();
    await editCustomer(ports, seller, {
      customerId: lauraId,
      ...laura,
      address: "Calle 10 # 4-32",
    });
    clock.set("2026-12-16T13:00:00Z");

    const result = await anonymizeCustomer(ports, administrator, {
      customerId: lauraId,
    });

    expect(result).toEqual({ ok: true });
    expect(await listCustomers(ports)).toEqual([
      {
        id: lauraId,
        details: null,
        dataConsent: {
          capturedBy: "user-seller",
          capturedAt: new Date("2026-12-15T15:00:00Z"),
        },
        anonymized: true,
        history: [
          {
            id: expect.any(String),
            change: "recorded",
            by: "user-seller",
            at: new Date("2026-12-15T15:00:00Z"),
            details: null,
          },
          {
            id: expect.any(String),
            change: "edited",
            by: "user-seller",
            at: new Date("2026-12-15T15:00:00Z"),
            details: null,
          },
          {
            id: expect.any(String),
            change: "anonymized",
            by: "user-administrator",
            at: new Date("2026-12-16T13:00:00Z"),
            details: null,
          },
        ],
      },
    ]);
    const stored = await storedPayloads(db);
    for (const personal of ["Laura", "3001234567", "52123456", "Calle 10"])
      expect(stored).not.toContain(personal);
  });

  test("only the Administrator anonymizes", async () => {
    const { db, ports, lauraId } = await storeWithLaura();

    const result = await anonymizeCustomer(ports, seller, {
      customerId: lauraId,
    });

    expect(result).toEqual({ ok: false, error: { kind: "AdministratorOnly" } });
    expect((await listCustomers(ports))[0]?.details).toEqual(lauraDetails);
    expect(await storedPayloads(db)).toContain("Laura");
  });

  test("an anonymized Customer is neither edited nor anonymized again", async () => {
    const { ports, lauraId } = await storeWithLaura();
    await anonymizeCustomer(ports, administrator, { customerId: lauraId });

    const edited = await editCustomer(ports, seller, {
      customerId: lauraId,
      ...laura,
    });
    const again = await anonymizeCustomer(ports, administrator, {
      customerId: lauraId,
    });

    const refused = {
      ok: false,
      error: { kind: "CustomerAnonymized" },
    } as const;
    expect(edited).toEqual(refused);
    expect(again).toEqual(refused);
    expect((await listCustomers(ports))[0]?.details).toBeNull();
  });

  test("other Customers keep their data", async () => {
    const { ports, lauraId } = await storeWithLaura();
    await recordCustomer(ports, seller, { ...laura, name: "Ana Pérez" });

    await anonymizeCustomer(ports, administrator, { customerId: lauraId });

    expect(
      (await listCustomers(ports)).map((customer) => customer.details?.name),
    ).toEqual(["Ana Pérez", undefined]);
  });
});

const scratch = scratchSpace();
afterAll(scratch.cleanUp);

type Device = Awaited<ReturnType<typeof scratch.device>>;

/**
 * Everything a Device stores about its events: their payloads, and Turso
 * Sync's log of changes, which keeps each row's values until a pull confirms
 * the Store has them.
 */
async function storedOn(device: Device) {
  const read = async (sql: string) =>
    (await (await device.client.prepare(sql)).all()) as Record<
      string,
      unknown
    >[];
  const decoder = new TextDecoder();
  const text = (value: unknown) =>
    value instanceof Uint8Array ? decoder.decode(value) : String(value);
  const rows = [
    ...(await read("SELECT payload FROM business_events")),
    ...(await read("SELECT before, after FROM turso_cdc")),
  ];
  return rows.map((row) => Object.values(row).map(text).join(" ")).join("\n");
}

async function twoDevicesWithLaura() {
  const url = await scratch.syncServer(scratch.file("store.db"));
  const a = await scratch.device(url, 1);
  const recorded = await recordCustomer(a.ports, seller, laura);
  if (!recorded.ok) throw new Error("Laura was not recorded.");
  await a.client.push();
  const b = await scratch.device(url, 2);
  return { a, b, lauraId: recorded.customer.id };
}

describe("an anonymization reaches every Device through Turso Sync", () => {
  test("the other Device loses the personal data at its next sync", async () => {
    const { a, b, lauraId } = await twoDevicesWithLaura();
    expect(await storedOn(b)).toContain("Laura");

    await anonymizeCustomer(a.ports, administrator, { customerId: lauraId });
    await a.client.push();
    await a.client.pull();
    await b.client.pull();

    expect((await listCustomers(b.ports))[0]?.anonymized).toBe(true);
    expect(await storedOn(a)).not.toContain("Laura");
    expect(await storedOn(b)).not.toContain("Laura");
  });

  test("an edit made offline before the anonymization arrived is erased too", async () => {
    const { a, b, lauraId } = await twoDevicesWithLaura();
    await anonymizeCustomer(a.ports, administrator, { customerId: lauraId });
    await a.client.push();
    // Offline, B corrects Laura's phone before learning of the anonymization.
    await editCustomer(
      b.ports,
      { ...seller, deviceId: "device-b" },
      { customerId: lauraId, ...laura, phone: "310 555 0000" },
    );

    await b.client.push();
    await b.client.pull();
    await eraseAnonymizedCustomerData(b.ports);
    await b.client.push();
    await b.client.pull();
    await a.client.pull();

    for (const device of [a, b]) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one Device at a time
      const stored = await storedOn(device);
      expect(stored).not.toContain("Laura");
      expect(stored).not.toContain("3105550000");
    }
    expect((await listCustomers(b.ports))[0]?.history).toHaveLength(3);
  });
});
