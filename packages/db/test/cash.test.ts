import { describe, expect, test } from "bun:test";

import {
  createTransferAccount,
  deactivateExpenseCategory,
  deactivateTransferAccount,
  listExpenses,
  recordExpense,
  renameExpenseCategory,
  renameTransferAccount,
} from "@velkra/core/cash";

import { businessEvents } from "../src/schema";
import {
  administrator,
  expenseCategoryId,
  fixedClock,
  inMemoryCore,
  seller,
} from "./support";

const electricityBill = {
  expenseCategoryId: "starting-servicios",
  amount: 85_000,
  description: "Recibo de luz",
  paidWith: "cash",
} as const;

/** A Store with the Transfer Account Nequi, by its id. */
async function createNequi(
  ports: Awaited<ReturnType<typeof inMemoryCore>>["ports"],
) {
  const created = await createTransferAccount(ports, administrator, {
    name: "Nequi",
  });
  if (!created.ok) throw new Error("Nequi was not created.");
  return created.item.id;
}

describe("recording an Expense", () => {
  test("a Seller's Expense appears in the Expense list", async () => {
    const { ports } = await inMemoryCore(fixedClock("2026-12-15T20:41:00Z"));

    const result = await recordExpense(ports, seller, electricityBill);

    expect(result.ok).toBe(true);
    const expenses: unknown = await listExpenses(ports);
    expect(expenses).toEqual([
      {
        id: expect.any(String),
        category: { id: "starting-servicios", name: "Servicios" },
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
          expenseCategoryId: "starting-servicios",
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
      expenseCategoryId: await expenseCategoryId(ports, "Transporte"),
    });

    expect((await listExpenses(ports)).map((e) => e.description)).toEqual([
      "Luz",
      "Taxi",
    ]);
  });

  test("trims the description", async () => {
    const { ports } = await inMemoryCore();

    await recordExpense(ports, seller, {
      ...electricityBill,
      description: "  Escoba ",
    });

    const [expense] = await listExpenses(ports);
    expect(expense?.description).toBe("Escoba");
  });

  test("paid from a Transfer Account, it records that one account", async () => {
    const { db, ports } = await inMemoryCore();
    const nequi = await createNequi(ports);

    const result = await recordExpense(ports, seller, {
      ...electricityBill,
      paidWith: { transferAccountId: nequi },
    });

    expect(result.ok).toBe(true);
    const [expense] = await listExpenses(ports);
    expect(expense?.paidWith).toEqual({ id: nequi, name: "Nequi" });
    const rows = await db.select().from(businessEvents);
    expect(rows.find((row) => row.type === "ExpenseRecorded")?.payload).toEqual(
      {
        expenseCategoryId: "starting-servicios",
        amount: 85_000,
        description: "Recibo de luz",
        paidWith: { transferAccountId: nequi },
      },
    );
  });

  test("shows the current names of its category and Transfer Account after a rename", async () => {
    const { ports } = await inMemoryCore();
    const nequi = await createNequi(ports);
    await recordExpense(ports, seller, {
      ...electricityBill,
      paidWith: { transferAccountId: nequi },
    });

    await renameExpenseCategory(ports, administrator, {
      id: "starting-servicios",
      name: "Servicios públicos",
    });
    await renameTransferAccount(ports, administrator, {
      id: nequi,
      name: "Nequi de la tienda",
    });

    const [expense] = await listExpenses(ports);
    expect(expense?.category.name).toBe("Servicios públicos");
    expect(expense?.paidWith).toEqual({
      id: nequi,
      name: "Nequi de la tienda",
    });
  });

  test("keeps its category and Transfer Account once they are deactivated", async () => {
    const { ports } = await inMemoryCore();
    const nequi = await createNequi(ports);
    await recordExpense(ports, seller, {
      ...electricityBill,
      paidWith: { transferAccountId: nequi },
    });

    await deactivateExpenseCategory(ports, administrator, {
      id: "starting-servicios",
    });
    await deactivateTransferAccount(ports, administrator, { id: nequi });

    const [expense] = await listExpenses(ports);
    expect(expense?.category).toEqual({
      id: "starting-servicios",
      name: "Servicios",
    });
    expect(expense?.paidWith).toEqual({ id: nequi, name: "Nequi" });
  });
});

describe("Expenses recorded before Expense Categories were managed", () => {
  test("read as their starting Expense Category, paid in cash", async () => {
    const { ports } = await inMemoryCore();
    // As the Expense screen recorded them, with one of five preset names.
    await ports.events.append({
      id: "00000000-0000-4000-8999-000000000001",
      type: "ExpenseRecorded",
      domain: "cash",
      payload: {
        category: "Transporte",
        amount: 12_000,
        description: "Taxi al banco",
        paidWith: "cash",
      },
      corrects: null,
      userId: "user-seller",
      deviceId: "device-a",
      deviceTime: new Date("2026-12-15T20:41:00Z"),
      authorization: null,
    });
    await renameExpenseCategory(ports, administrator, {
      id: "starting-transporte",
      name: "Transporte y fletes",
    });

    const [expense] = await listExpenses(ports);

    expect(expense?.category).toEqual({
      id: "starting-transporte",
      name: "Transporte y fletes",
    });
    expect(expense?.paidWith).toBe("cash");
    expect(expense?.description).toBe("Taxi al banco");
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

  test("no category", async () => {
    const { ports } = await inMemoryCore();

    const result = await recordExpense(ports, seller, {
      ...electricityBill,
      expenseCategoryId: "",
    });

    expect(result).toEqual({ ok: false, error: { kind: "CategoryMissing" } });
    expect(await listExpenses(ports)).toEqual([]);
  });

  test.each([
    ["no Device knows", async () => "unknown"],
    [
      "was deactivated",
      async (ports: Awaited<ReturnType<typeof inMemoryCore>>["ports"]) => {
        await deactivateExpenseCategory(ports, administrator, {
          id: "starting-aseo",
        });
        return "starting-aseo";
      },
    ],
  ])("a category that %s", async (_, category) => {
    const { ports } = await inMemoryCore();
    const id = await category(ports);

    const result = await recordExpense(ports, seller, {
      ...electricityBill,
      expenseCategoryId: id,
    });

    expect(result).toEqual({
      ok: false,
      error: { kind: "CategoryUnavailable" },
    });
    expect(await listExpenses(ports)).toEqual([]);
  });

  test.each([
    ["no Device knows", async () => "unknown"],
    [
      "was deactivated",
      async (ports: Awaited<ReturnType<typeof inMemoryCore>>["ports"]) => {
        const nequi = await createNequi(ports);
        await deactivateTransferAccount(ports, administrator, { id: nequi });
        return nequi;
      },
    ],
  ])("a Transfer Account that %s", async (_, account) => {
    const { ports } = await inMemoryCore();
    const id = await account(ports);

    const result = await recordExpense(ports, seller, {
      ...electricityBill,
      paidWith: { transferAccountId: id },
    });

    expect(result).toEqual({
      ok: false,
      error: { kind: "TransferAccountUnavailable" },
    });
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
