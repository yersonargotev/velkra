import { describe, expect, test } from "bun:test";

import { listExpenses, recordExpense } from "@velkra/core/cash";

import { businessEvents } from "../src/schema";
import { fixedClock, inMemoryCore, seller } from "./support";

const electricityBill = {
  category: "Servicios",
  amount: 85_000,
  description: "Recibo de luz",
  paidWith: "cash",
} as const;

describe("recording an Expense", () => {
  test("a Seller's Expense appears in the Expense list", async () => {
    const { ports } = await inMemoryCore(fixedClock("2026-12-15T20:41:00Z"));

    const result = await recordExpense(ports, seller, electricityBill);

    expect(result.ok).toBe(true);
    const expenses: unknown = await listExpenses(ports);
    expect(expenses).toEqual([
      {
        id: expect.any(String),
        category: "Servicios",
        amount: 85_000,
        description: "Recibo de luz",
        paidWith: "cash",
        recordedAt: new Date("2026-12-15T20:41:00Z"),
        recordedBy: "user-seller",
        deviceId: "device-a",
      },
    ]);
  });

  test("is stored as one insert-only Business Event with its provenance", async () => {
    const { db, ports } = await inMemoryCore(
      fixedClock("2026-12-15T20:41:00Z"),
    );

    await recordExpense(ports, seller, electricityBill);

    const rows = await db.select().from(businessEvents);
    expect(rows).toEqual([
      {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        type: "ExpenseRecorded",
        domain: "cash",
        payload: {
          category: "Servicios",
          amount: 85_000,
          description: "Recibo de luz",
          paidWith: "cash",
        },
        corrects: null,
        userId: "user-seller",
        deviceId: "device-a",
        deviceTime: new Date("2026-12-15T20:41:00Z"),
        deviceSeq: 1,
        authorizedBy: null,
        authorizationReason: null,
      },
    ]);
  });

  test("numbers each Device's events in its own sequence", async () => {
    const { db, ports } = await inMemoryCore();
    const otherDevice = { ...seller, deviceId: "device-b" };

    await recordExpense(ports, seller, electricityBill);
    await recordExpense(ports, otherDevice, electricityBill);
    await recordExpense(ports, seller, electricityBill);

    const rows = await db.select().from(businessEvents);
    expect(rows.map((row) => [row.deviceId, row.deviceSeq])).toEqual([
      ["device-a", 1],
      ["device-b", 1],
      ["device-a", 2],
    ]);
  });

  test("lists Expenses oldest first", async () => {
    const clock = fixedClock("2026-12-15T14:00:00Z");
    const { ports } = await inMemoryCore(clock);

    await recordExpense(ports, seller, {
      ...electricityBill,
      description: "Luz",
    });
    clock.set("2026-12-15T16:30:00Z");
    await recordExpense(ports, seller, {
      ...electricityBill,
      description: "Taxi",
      category: "Transporte",
    });

    expect((await listExpenses(ports)).map((e) => e.description)).toEqual([
      "Luz",
      "Taxi",
    ]);
  });

  test("trims the category and description", async () => {
    const { ports } = await inMemoryCore();

    await recordExpense(ports, seller, {
      ...electricityBill,
      category: " Aseo ",
      description: "  Escoba ",
    });

    const [expense] = await listExpenses(ports);
    expect(expense).toMatchObject({ category: "Aseo", description: "Escoba" });
  });
});

describe("an invalid Expense is rejected and records nothing", () => {
  test.each([
    ["zero pesos", 0],
    ["negative pesos", -5_000],
    ["a fraction of a peso", 1_250.5],
    ["beyond exact integer arithmetic", 2 ** 53],
    ["not a number", Number.NaN],
  ])("an amount of %s", async (_, amount) => {
    const { ports } = await inMemoryCore();

    const result = await recordExpense(ports, seller, {
      ...electricityBill,
      amount,
    });

    expect(result).toEqual({
      ok: false,
      error: { kind: "AmountNotPositivePesos" },
    });
    expect(await listExpenses(ports)).toEqual([]);
  });

  test("a blank category", async () => {
    const { ports } = await inMemoryCore();

    const result = await recordExpense(ports, seller, {
      ...electricityBill,
      category: "  ",
    });

    expect(result).toEqual({ ok: false, error: { kind: "CategoryMissing" } });
    expect(await listExpenses(ports)).toEqual([]);
  });

  test("a blank description", async () => {
    const { ports } = await inMemoryCore();

    const result = await recordExpense(ports, seller, {
      ...electricityBill,
      description: " ",
    });

    expect(result).toEqual({
      ok: false,
      error: { kind: "DescriptionMissing" },
    });
    expect(await listExpenses(ports)).toEqual([]);
  });
});
