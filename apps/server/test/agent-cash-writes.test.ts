import { describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import { designateRegisterDevice } from "@velkra/core/access";
import { createTransferAccount } from "@velkra/core/cash";
import { confirmDailyClose, openDailyClose } from "@velkra/core/daily-close";

import { connectedAgent } from "./agent-login";

/** Every write on Expenses, Cash Movements, and the Expense Threshold agents reach. */
const WRITES = [
  "cash_record_expense",
  "cash_void_expense",
  "cash_record_worker_payment",
  "cash_record_owner_withdrawal",
  "cash_record_owner_contribution",
  "cash_record_internal_transfer",
  "cash_record_other_income",
  "cash_void_cash_movement",
  "cash_reverse",
  "oversight_set_expense_threshold",
];

const DESTRUCTIVE = new Set([
  "cash_void_expense",
  "cash_void_cash_movement",
  "cash_reverse",
]);

/**
 * Claude Code connected to Marta's Store, whose Register is her phone, A,
 * and which keeps a Bancolombia account.
 */
async function agent() {
  const setup = await connectedAgent();
  const { call, api, a, martaOnA } = setup;
  await designateRegisterDevice(api.ports, martaOnA, {
    deviceId: a.deviceId,
    receiptPrefix: "A",
  });
  const created = await createTransferAccount(api.ports, martaOnA, {
    name: "Bancolombia",
  });
  if (!created.ok) throw new Error(created.error.kind);
  const bank = { transferAccountId: created.item.id };
  const { body } = await call("cash_list_expense_categories", {});
  const transporte = String(
    body.expenseCategories.find(
      ({ name }: { name: string }) => name === "Transporte",
    ).id,
  );

  /** A write's first event's id, which names what it recorded. */
  async function recorded(name: string, input: Record<string, unknown>) {
    api.clock.advanceMinutes(1);
    const result = await call(name, input);
    if (result.isError) throw new Error(JSON.stringify(result.body));
    api.clock.advanceMinutes(1);
    return String(result.body.events[0].id);
  }

  /** A read an agent gets, as its list by id. */
  async function byId(name: string, list: string) {
    const { body: read } = await call(name, {});
    // Tests read the items' fields directly.
    // oxlint-disable-next-line typescript/no-explicit-any
    return new Map<string, any>(
      // oxlint-disable-next-line typescript/no-explicit-any
      read[list].map((item: any) => [item.id, item]),
    );
  }
  const expenses = () => byId("cash_list_expenses", "expenses");
  const movements = () => byId("cash_list_cash_movements", "cashMovements");

  /**
   * Marta confirms the Daily Close on her phone, covering everything open,
   * each method as expected; cash the Register lacks counts as none.
   */
  async function closeTheDay() {
    const open = await openDailyClose(api.ports);
    const closed = await confirmDailyClose(api.ports, martaOnA, {
      entryIds: open.entries.map(({ id }) => id),
      counted: open.methods.map(({ method, expected }) => ({
        method: method === "cash" ? "cash" : { transferAccountId: method.id },
        amount: method === "cash" ? Math.max(0, expected) : expected,
      })),
      explanation: "Faltaba efectivo",
    });
    if (!closed.ok) throw new Error(closed.error.kind);
    api.clock.advanceMinutes(1);
  }

  return {
    ...setup,
    bank,
    transporte,
    recorded,
    expenses,
    movements,
    closeTheDay,
  };
}

describe("cash's writes are MCP tools that are not read-only", () => {
  test("each is listed with its dry run and request id, destructive where it voids or reverses", async () => {
    const { client } = await agent();

    const { tools } = await client.listTools();

    const writes = tools.filter(
      ({ name, annotations }) =>
        annotations?.readOnlyHint === false &&
        (name.startsWith("cash_") ||
          name === "oversight_set_expense_threshold"),
    );
    expect(writes.map(({ name }) => name).toSorted()).toEqual(
      WRITES.toSorted(),
    );
    for (const tool of writes) {
      expect(tool.annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: DESTRUCTIVE.has(tool.name),
      });
      expect(tool.inputSchema).toMatchObject({
        additionalProperties: false,
        properties: {
          dryRun: { type: "boolean", default: false },
          requestId: { type: "string", format: "uuid" },
        },
      });
    }
  });
});

describe("the Administrator records Expenses and Cash Movements through her agent", () => {
  test("an Expense is read back with its category and payment method", async () => {
    const { rest, transporte, bank, expenses, marta, agentConnectionId } =
      await agent();

    const paid = await rest("cash_record_expense", {
      expenseCategoryId: transporte,
      amount: 35_000,
      description: "  Flete del sofá  ",
      paidWith: bank,
    });

    expect(paid).toMatchObject({
      status: 200,
      body: {
        dryRun: false,
        events: [
          {
            type: "ExpenseRecorded",
            userId: marta.id,
            deviceId: agentConnectionId,
          },
        ],
      },
    });
    const id = String(paid.body.events[0].id);
    expect((await expenses()).get(id)).toMatchObject({
      category: { id: transporte, name: "Transporte" },
      amount: 35_000,
      description: "Flete del sofá",
      paidWith: { id: bank.transferAccountId, name: "Bancolombia" },
      recordedBy: marta.id,
      voided: null,
      reversed: null,
    });
  });

  test("each kind of Cash Movement is read back with where its money moved", async () => {
    const { recorded, bank, movements } = await agent();

    const worker = await recorded("cash_record_worker_payment", {
      worker: " Luis ",
      amount: 120_000,
      paidWith: "cash",
    });
    const withdrawal = await recorded("cash_record_owner_withdrawal", {
      amount: 200_000,
      paidWith: bank,
      description: "Mercado",
    });
    const contribution = await recorded("cash_record_owner_contribution", {
      amount: 500_000,
      receivedIn: "cash",
    });
    const transfer = await recorded("cash_record_internal_transfer", {
      amount: 300_000,
      from: "cash",
      to: bank,
    });
    const income = await recorded("cash_record_other_income", {
      amount: 40_000,
      receivedIn: "cash",
      description: "Devolución de Muebles Andinos",
    });

    const listed = await movements();
    const account = { id: bank.transferAccountId, name: "Bancolombia" };
    expect([...listed.values()]).toMatchObject([
      {
        id: worker,
        kind: "workerPayment",
        amount: 120_000,
        from: "cash",
        to: null,
        worker: "Luis",
        description: "",
        evidencePhotoId: null,
      },
      {
        id: withdrawal,
        kind: "ownerWithdrawal",
        from: account,
        to: null,
        worker: null,
        description: "Mercado",
      },
      { id: contribution, kind: "ownerContribution", from: null, to: "cash" },
      { id: transfer, kind: "internalTransfer", from: "cash", to: account },
      {
        id: income,
        kind: "otherIncome",
        from: null,
        to: "cash",
        description: "Devolución de Muebles Andinos",
      },
    ]);
  });

  test("what an agent records counts in the next Daily Close a phone computes after sync", async () => {
    const { recorded, api, transporte } = await agent();
    const taxi = await recorded("cash_record_expense", {
      expenseCategoryId: transporte,
      amount: 20_000,
      description: "Taxi",
      paidWith: "cash",
    });
    const contribution = await recorded("cash_record_owner_contribution", {
      amount: 100_000,
      receivedIn: "cash",
    });

    const close = await openDailyClose(api.ports);

    const ids = close.entries.map(({ id }) => id);
    expect(ids).toContain(taxi);
    expect(ids).toContain(contribution);
    expect(close.methods[0]).toMatchObject({
      method: "cash",
      expected: 80_000,
    });
  });
});

describe("the Administrator voids and reverses through her agent", () => {
  test("a void with a reason marks the Expense or Cash Movement voided", async () => {
    const { call, recorded, transporte, expenses, movements } = await agent();
    const expenseId = await recorded("cash_record_expense", {
      expenseCategoryId: transporte,
      amount: 20_000,
      description: "Taxi",
      paidWith: "cash",
    });
    const cashMovementId = await recorded("cash_record_owner_withdrawal", {
      amount: 50_000,
      paidWith: "cash",
    });

    const voidedExpense = await call("cash_void_expense", {
      expenseId,
      reason: "  Se registró dos veces ",
    });
    const voidedMovement = await call("cash_void_cash_movement", {
      cashMovementId,
      reason: "Monto equivocado",
    });

    expect(voidedExpense).toMatchObject({
      isError: false,
      body: {
        events: [
          {
            type: "ExpenseVoided",
            corrects: expenseId,
            payload: { reason: "Se registró dos veces" },
          },
        ],
      },
    });
    expect(voidedMovement).toMatchObject({
      isError: false,
      body: {
        events: [{ type: "CashMovementVoided", corrects: cashMovementId }],
      },
    });
    expect((await expenses()).get(expenseId).voided).toMatchObject({
      reason: "Se registró dos veces",
    });
    expect((await movements()).get(cashMovementId).voided).toMatchObject({
      reason: "Monto equivocado",
    });
  });

  test("a reversal after the Daily Close gives the money back in the next one", async () => {
    const {
      rest,
      api,
      recorded,
      transporte,
      expenses,
      movements,
      closeTheDay,
    } = await agent();
    const expenseId = await recorded("cash_record_expense", {
      expenseCategoryId: transporte,
      amount: 20_000,
      description: "Taxi",
      paidWith: "cash",
    });
    const cashMovementId = await recorded("cash_record_worker_payment", {
      worker: "Luis",
      amount: 120_000,
      paidWith: "cash",
    });
    await closeTheDay();

    const reversals = [
      await rest("cash_reverse", { recordId: expenseId, reason: "Error" }),
      await rest("cash_reverse", {
        recordId: cashMovementId,
        reason: "Era de otra tienda",
      }),
    ];

    expect(reversals).toMatchObject([
      {
        status: 200,
        body: {
          events: [{ type: "CashMovementReversed", corrects: expenseId }],
        },
      },
      {
        status: 200,
        body: {
          events: [{ type: "CashMovementReversed", corrects: cashMovementId }],
        },
      },
    ]);
    expect((await expenses()).get(expenseId).reversed).toMatchObject({
      reason: "Error",
    });
    expect((await movements()).get(cashMovementId).reversed).toMatchObject({
      reason: "Era de otra tienda",
    });
    // The close counted no cash, so the next opens from none.
    const next = await openDailyClose(api.ports);
    expect(next.openingCash).toBe(0);
    expect(next.methods[0]).toMatchObject({
      method: "cash",
      expected: 20_000 + 120_000,
    });
  });
});

describe("an agent's Expense above the Expense Threshold enters the Review List", () => {
  test("as one recorded on the phone does", async () => {
    const { call, recorded, transporte } = await agent();
    const set = await call("oversight_set_expense_threshold", {
      amount: 100_000,
    });
    expect(set).toMatchObject({
      isError: false,
      body: {
        events: [{ type: "ExpenseThresholdSet", payload: { amount: 100_000 } }],
      },
    });

    const above = await recorded("cash_record_expense", {
      expenseCategoryId: transporte,
      amount: 150_000,
      description: "Flete a Medellín",
      paidWith: "cash",
    });
    const below = await recorded("cash_record_expense", {
      expenseCategoryId: transporte,
      amount: 20_000,
      description: "Taxi",
      paidWith: "cash",
    });

    const { body } = await call("oversight_review_list", {});
    const flagged = body.items.filter(
      ({ flag }: { flag: { reason: string } }) =>
        flag.reason === "ExpenseAboveThreshold",
    );
    expect(flagged).toMatchObject([
      {
        flag: { reason: "ExpenseAboveThreshold", threshold: 100_000 },
        record: { eventId: above, type: "ExpenseRecorded" },
        expense: { id: above, amount: 150_000 },
        reviewed: null,
      },
    ]);
    expect(JSON.stringify(body.items)).not.toContain(below);
  });
});

describe("cash's refusals come back structured, as on the phone", () => {
  test("each write refuses as core does", async () => {
    const { call, rest, recorded, transporte, bank, closeTheDay, stored } =
      await agent();
    const voided = await recorded("cash_record_expense", {
      expenseCategoryId: transporte,
      amount: 20_000,
      description: "Taxi",
      paidWith: "cash",
    });
    await call("cash_void_expense", { expenseId: voided, reason: "Repetido" });
    const closed = await recorded("cash_record_owner_withdrawal", {
      amount: 50_000,
      paidWith: "cash",
    });
    await closeTheDay();
    await rest("cash_reverse", { recordId: closed, reason: "Error" });
    const open = await recorded("cash_record_owner_contribution", {
      amount: 10_000,
      receivedIn: "cash",
    });
    const missing = randomUUID();
    const expense = {
      expenseCategoryId: transporte,
      amount: 20_000,
      description: "Taxi",
      paidWith: "cash",
    };
    const before = await stored();

    const refusals = await Promise.all([
      rest("cash_record_expense", { ...expense, amount: 0 }),
      rest("cash_record_expense", { ...expense, expenseCategoryId: "" }),
      rest("cash_record_expense", { ...expense, expenseCategoryId: missing }),
      rest("cash_record_expense", {
        ...expense,
        paidWith: { transferAccountId: missing },
      }),
      rest("cash_record_expense", { ...expense, description: " " }),
      rest("cash_void_expense", { expenseId: missing, reason: "X" }),
      rest("cash_void_expense", { expenseId: voided, reason: "X" }),
      rest("cash_record_worker_payment", {
        worker: " ",
        amount: 1000,
        paidWith: "cash",
      }),
      rest("cash_record_owner_withdrawal", { amount: 1.5, paidWith: "cash" }),
      rest("cash_record_internal_transfer", {
        amount: 1000,
        from: bank,
        to: bank,
      }),
      rest("cash_record_other_income", {
        amount: 1000,
        receivedIn: "cash",
        description: " ",
      }),
      rest("cash_void_cash_movement", { cashMovementId: missing, reason: "X" }),
      rest("cash_void_cash_movement", { cashMovementId: open, reason: " " }),
      rest("cash_reverse", { recordId: open, reason: "X" }),
      rest("cash_reverse", { recordId: closed, reason: "X" }),
      rest("cash_reverse", { recordId: voided, reason: "X" }),
      rest("cash_reverse", { recordId: missing, reason: "X" }),
      rest("oversight_set_expense_threshold", { amount: -5 }),
    ]);

    expect(refusals.map(({ body }) => body.error)).toEqual([
      "AmountNotPositivePesos",
      "CategoryMissing",
      "CategoryUnavailable",
      "TransferAccountUnavailable",
      "DescriptionMissing",
      "ExpenseNotFound",
      "ExpenseAlreadyVoided",
      "WorkerMissing",
      "AmountNotPositivePesos",
      "SameSourceAndDestination",
      "DescriptionMissing",
      "CashMovementNotFound",
      "ReasonMissing",
      "NotClosedYet",
      "AlreadyReversed",
      "AlreadyVoided",
      "CashMovementNotFound",
      "AmountNotPositivePesos",
    ]);
    for (const { status } of refusals) expect(status).toBe(400);
    expect(await stored()).toEqual(before);

    const overMcp = await call("cash_reverse", { recordId: open, reason: "X" });
    expect(overMcp).toEqual({ isError: true, body: { error: "NotClosedYet" } });
  });

  test("an invalid payment method names its field", async () => {
    const { rest, transporte } = await agent();

    const invalid = await rest("cash_record_expense", {
      expenseCategoryId: transporte,
      amount: 1000,
      description: "Taxi",
      paidWith: "card",
    });

    expect(invalid).toMatchObject({
      status: 400,
      body: { error: "InputInvalid", issues: [{ field: "paidWith" }] },
    });
  });
});

describe("cash's writes take dry runs and request ids as the catalog's do", () => {
  test("each dry-runs, and records once per request id", async () => {
    const { call, rest, api, recorded, transporte, bank, closeTheDay, stored } =
      await agent();
    const toVoid = await recorded("cash_record_expense", {
      expenseCategoryId: transporte,
      amount: 20_000,
      description: "Taxi",
      paidWith: "cash",
    });
    const movementToVoid = await recorded("cash_record_owner_withdrawal", {
      amount: 50_000,
      paidWith: "cash",
    });
    const toReverse = await recorded("cash_record_worker_payment", {
      worker: "Luis",
      amount: 10_000,
      paidWith: "cash",
    });
    await closeTheDay();

    /** A write's dry run records nothing, and its request id records once. */
    async function oncePerRequest(
      name: string,
      input: Record<string, unknown>,
      type: string,
    ) {
      const requestId = randomUUID();
      const before = await stored();

      const dry = await rest(name, { ...input, requestId, dryRun: true });
      expect(await stored()).toEqual(before);
      const real = await rest(name, { ...input, requestId });
      const again = await call(name, { ...input, requestId });

      expect(dry.body).toMatchObject({
        dryRun: true,
        events: [{ id: requestId, type }],
      });
      expect(real.body).toEqual({ ...dry.body, dryRun: false });
      expect(again).toEqual({
        isError: false,
        body: { ...real.body, repeated: true },
      });
      expect(await stored()).toHaveLength(before.length + 1);
      api.clock.advanceMinutes(1);
    }

    await oncePerRequest(
      "cash_record_expense",
      {
        expenseCategoryId: transporte,
        amount: 30_000,
        description: "Almuerzo",
        paidWith: bank,
      },
      "ExpenseRecorded",
    );
    await oncePerRequest(
      "cash_record_worker_payment",
      { worker: "Ana", amount: 80_000, paidWith: "cash" },
      "CashMovementRecorded",
    );
    await oncePerRequest(
      "cash_record_owner_withdrawal",
      { amount: 80_000, paidWith: bank },
      "CashMovementRecorded",
    );
    await oncePerRequest(
      "cash_record_owner_contribution",
      { amount: 80_000, receivedIn: "cash" },
      "CashMovementRecorded",
    );
    await oncePerRequest(
      "cash_record_internal_transfer",
      { amount: 80_000, from: bank, to: "cash" },
      "CashMovementRecorded",
    );
    await oncePerRequest(
      "cash_record_other_income",
      { amount: 80_000, receivedIn: bank, description: "Reembolso" },
      "CashMovementRecorded",
    );
    await oncePerRequest(
      "cash_void_expense",
      { expenseId: toVoid, reason: "Repetido" },
      "ExpenseVoided",
    );
    await oncePerRequest(
      "cash_void_cash_movement",
      { cashMovementId: movementToVoid, reason: "Repetido" },
      "CashMovementVoided",
    );
    await oncePerRequest(
      "cash_reverse",
      { recordId: toReverse, reason: "Error" },
      "CashMovementReversed",
    );
    await oncePerRequest(
      "oversight_set_expense_threshold",
      { amount: 200_000 },
      "ExpenseThresholdSet",
    );
  });

  test("a dry run answers the refusal a real call would get", async () => {
    const { rest, recorded, stored } = await agent();
    const open = await recorded("cash_record_owner_contribution", {
      amount: 10_000,
      receivedIn: "cash",
    });
    const before = await stored();

    const dry = await rest("cash_reverse", {
      recordId: open,
      reason: "Error",
      dryRun: true,
    });

    expect(dry).toEqual({ status: 400, body: { error: "NotClosedYet" } });
    expect(await stored()).toEqual(before);
  });
});
