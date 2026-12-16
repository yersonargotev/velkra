import { describe, expect, test } from "bun:test";

import {
  type CashMovementInput,
  createTransferAccount,
  deactivateTransferAccount,
  listCashMovements,
  recordCashMovement,
  voidCashMovement,
} from "@velkra/core/cash";
import { readPhoto } from "@velkra/core/photos";

import { businessEvents } from "../src/schema";
import { administrator, fixedClock, inMemoryCore, seller } from "./support";

type CorePorts = Awaited<ReturnType<typeof inMemoryCore>>["ports"];

/** A small JPEG, as the Device's camera hands it over once compressed. */
const RECEIPT_PHOTO = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==";

const ownerWithdrawal: CashMovementInput = {
  kind: "ownerWithdrawal",
  amount: 200_000,
  paidWith: "cash",
  description: "",
  evidencePhoto: null,
};

/** A Store with the Transfer Account Nequi, by its id. */
async function createNequi(ports: CorePorts) {
  const created = await createTransferAccount(ports, administrator, {
    name: "Nequi",
  });
  if (!created.ok) throw new Error("Nequi was not created.");
  return created.item.id;
}

/** Records the movement as the Administrator and returns its id. */
async function recorded(ports: CorePorts, input: CashMovementInput) {
  const result = await recordCashMovement(ports, administrator, input);
  if (!result.ok) throw new Error(`Not recorded: ${result.error.kind}`);
  return result.cashMovement.id;
}

describe("the Administrator records a Cash Movement", () => {
  test("an Owner Withdrawal appears in the Cash Movement list with its provenance", async () => {
    const { ports } = await inMemoryCore(fixedClock("2026-12-15T22:10:00Z"));

    const result = await recordCashMovement(ports, administrator, {
      ...ownerWithdrawal,
      description: "  Mercado de la semana ",
    });

    expect(result.ok).toBe(true);
    const movements: unknown = await listCashMovements(ports);
    expect(movements).toEqual([
      {
        id: expect.any(String),
        kind: "ownerWithdrawal",
        amount: 200_000,
        from: "cash",
        to: null,
        worker: null,
        description: "Mercado de la semana",
        evidencePhotoId: null,
        recordedAt: new Date("2026-12-15T22:10:00Z"),
        recordedBy: "user-administrator",
        deviceId: "device-a",
        voided: null,
        reversed: null,
      },
    ]);
  });

  test("is stored as one insert-only Business Event", async () => {
    const { db, ports } = await inMemoryCore();

    await recordCashMovement(ports, administrator, ownerWithdrawal);

    const rows = await db.select().from(businessEvents);
    expect(rows).toEqual([
      expect.objectContaining({
        type: "CashMovementRecorded",
        domain: "cash",
        payload: {
          kind: "ownerWithdrawal",
          amount: 200_000,
          from: "cash",
          to: null,
          worker: null,
          description: "",
          evidencePhotoId: null,
        },
        corrects: null,
        userId: "user-administrator",
        deviceId: "device-a",
      }),
    ]);
  });

  test("money leaving the Register comes from its one payment method", async () => {
    const { ports } = await inMemoryCore();
    const nequi = await createNequi(ports);

    await recorded(ports, {
      kind: "workerPayment",
      amount: 60_000,
      worker: " Luis ",
      paidWith: { transferAccountId: nequi },
      description: "Descargue del camión",
      evidencePhoto: null,
    });

    const [payment] = await listCashMovements(ports);
    expect(payment).toMatchObject({
      kind: "workerPayment",
      from: { id: nequi, name: "Nequi" },
      to: null,
      worker: "Luis",
    });
  });

  test.each([
    ["an Owner Contribution", "ownerContribution", ""],
    ["Other Income", "otherIncome", "Venta de cartón"],
  ] as const)(
    "money entering the Register with %s goes to its one payment method",
    async (_, kind, description) => {
      const { ports } = await inMemoryCore();
      const nequi = await createNequi(ports);

      await recorded(ports, {
        kind,
        amount: 35_000,
        receivedIn: { transferAccountId: nequi },
        description,
        evidencePhoto: null,
      });

      const [movement] = await listCashMovements(ports);
      expect(movement).toMatchObject({
        kind,
        from: null,
        to: { id: nequi, name: "Nequi" },
        description,
      });
    },
  );

  test("an Internal Transfer records its source and destination", async () => {
    const { ports } = await inMemoryCore();
    const nequi = await createNequi(ports);

    await recorded(ports, {
      kind: "internalTransfer",
      amount: 500_000,
      from: "cash",
      to: { transferAccountId: nequi },
      description: "Consignación",
      evidencePhoto: null,
    });

    const [transfer] = await listCashMovements(ports);
    expect(transfer).toMatchObject({
      kind: "internalTransfer",
      from: "cash",
      to: { id: nequi, name: "Nequi" },
    });
  });

  test("keeps an evidence photo, read apart from the list", async () => {
    const { ports } = await inMemoryCore();

    await recorded(ports, { ...ownerWithdrawal, evidencePhoto: RECEIPT_PHOTO });

    const [movement] = await listCashMovements(ports);
    expect(movement?.evidencePhotoId).toEqual(expect.any(String));
    expect(await readPhoto(ports, movement?.evidencePhotoId ?? "")).toBe(
      RECEIPT_PHOTO,
    );
  });

  test("lists Cash Movements oldest first", async () => {
    const clock = fixedClock("2026-12-15T14:00:00Z");
    const { ports } = await inMemoryCore(clock);

    await recorded(ports, { ...ownerWithdrawal, description: "Primero" });
    clock.set("2026-12-15T16:00:00Z");
    await recorded(ports, { ...ownerWithdrawal, description: "Segundo" });

    expect((await listCashMovements(ports)).map((m) => m.description)).toEqual([
      "Primero",
      "Segundo",
    ]);
  });
});

describe("a Cash Movement that cannot be recorded records nothing", () => {
  test.each([
    "workerPayment",
    "ownerWithdrawal",
    "ownerContribution",
    "internalTransfer",
    "otherIncome",
  ] as const)("a Seller's %s", async (kind) => {
    const { ports } = await inMemoryCore();
    const nequi = await createNequi(ports);
    const inputs: Record<typeof kind, CashMovementInput> = {
      workerPayment: {
        kind: "workerPayment",
        amount: 50_000,
        worker: "Luis",
        paidWith: "cash",
        description: "",
        evidencePhoto: null,
      },
      ownerWithdrawal,
      ownerContribution: {
        kind: "ownerContribution",
        amount: 50_000,
        receivedIn: "cash",
        description: "",
        evidencePhoto: null,
      },
      internalTransfer: {
        kind: "internalTransfer",
        amount: 50_000,
        from: "cash",
        to: { transferAccountId: nequi },
        description: "",
        evidencePhoto: null,
      },
      otherIncome: {
        kind: "otherIncome",
        amount: 50_000,
        receivedIn: "cash",
        description: "Venta de cartón",
        evidencePhoto: null,
      },
    };

    const result = await recordCashMovement(ports, seller, inputs[kind]);

    expect(result).toEqual({ ok: false, error: { kind: "AdministratorOnly" } });
    expect(await listCashMovements(ports)).toEqual([]);
  });

  test.each([
    ["zero pesos", 0],
    ["negative pesos", -5_000],
    ["a fraction of a peso", 1_250.5],
  ])("an amount of %s", async (_, amount) => {
    const { ports } = await inMemoryCore();

    const result = await recordCashMovement(ports, administrator, {
      ...ownerWithdrawal,
      amount,
    });

    expect(result).toEqual({
      ok: false,
      error: { kind: "AmountNotPositivePesos" },
    });
    expect(await listCashMovements(ports)).toEqual([]);
  });

  test("Other Income without a description", async () => {
    const { ports } = await inMemoryCore();

    const result = await recordCashMovement(ports, administrator, {
      kind: "otherIncome",
      amount: 20_000,
      receivedIn: "cash",
      description: "  ",
      evidencePhoto: null,
    });

    expect(result).toEqual({
      ok: false,
      error: { kind: "DescriptionMissing" },
    });
    expect(await listCashMovements(ports)).toEqual([]);
  });

  test("a Worker Payment that names no worker", async () => {
    const { ports } = await inMemoryCore();

    const result = await recordCashMovement(ports, administrator, {
      kind: "workerPayment",
      amount: 60_000,
      worker: " ",
      paidWith: "cash",
      description: "",
      evidencePhoto: null,
    });

    expect(result).toEqual({ ok: false, error: { kind: "WorkerMissing" } });
    expect(await listCashMovements(ports)).toEqual([]);
  });

  test("an Internal Transfer to where it comes from", async () => {
    const { ports } = await inMemoryCore();
    const nequi = await createNequi(ports);

    for (const method of ["cash", { transferAccountId: nequi }] as const) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one case after another
      const result = await recordCashMovement(ports, administrator, {
        kind: "internalTransfer",
        amount: 10_000,
        from: method,
        to: method,
        description: "",
        evidencePhoto: null,
      });
      expect(result).toEqual({
        ok: false,
        error: { kind: "SameSourceAndDestination" },
      });
    }
    expect(await listCashMovements(ports)).toEqual([]);
  });

  test("a Transfer Account that was deactivated", async () => {
    const { ports } = await inMemoryCore();
    const nequi = await createNequi(ports);
    await deactivateTransferAccount(ports, administrator, { id: nequi });

    const result = await recordCashMovement(ports, administrator, {
      kind: "internalTransfer",
      amount: 10_000,
      from: { transferAccountId: nequi },
      to: "cash",
      description: "",
      evidencePhoto: null,
    });

    expect(result).toEqual({
      ok: false,
      error: { kind: "TransferAccountUnavailable" },
    });
    expect(await listCashMovements(ports)).toEqual([]);
  });

  test.each([
    ["is not an image", "data:text/plain;base64,aGVsbG8="],
    ["is too large", `data:image/jpeg;base64,${"A".repeat(2_000_000)}`],
  ])("an evidence photo that %s", async (_, evidencePhoto) => {
    const { db, ports } = await inMemoryCore();

    const result = await recordCashMovement(ports, administrator, {
      ...ownerWithdrawal,
      evidencePhoto,
    });

    expect(result).toEqual({ ok: false, error: { kind: "PhotoInvalid" } });
    expect(await db.select().from(businessEvents)).toEqual([]);
  });
});

describe("the recorder voids a Cash Movement before its Daily Close", () => {
  test("it stays listed, voided with the reason, who voided it, and when", async () => {
    const clock = fixedClock("2026-12-15T14:00:00Z");
    const { db, ports } = await inMemoryCore(clock);
    const id = await recorded(ports, ownerWithdrawal);
    clock.set("2026-12-15T14:05:00Z");

    const result = await voidCashMovement(ports, administrator, {
      cashMovementId: id,
      reason: " Monto equivocado ",
    });

    expect(result).toEqual({ ok: true });
    const [movement] = await listCashMovements(ports);
    const rows = await db.select().from(businessEvents);
    const voided = rows.find((row) => row.type === "CashMovementVoided");
    expect(voided).toMatchObject({
      corrects: id,
      payload: { reason: "Monto equivocado" },
    });
    expect(movement?.voided).toEqual({
      id: voided?.id ?? "",
      reason: "Monto equivocado",
      at: new Date("2026-12-15T14:05:00Z"),
      by: "user-administrator",
    });
  });

  test("without a reason, it is refused", async () => {
    const { ports } = await inMemoryCore();
    const id = await recorded(ports, ownerWithdrawal);

    const result = await voidCashMovement(ports, administrator, {
      cashMovementId: id,
      reason: " ",
    });

    expect(result).toEqual({ ok: false, error: { kind: "ReasonMissing" } });
    expect((await listCashMovements(ports))[0]?.voided).toBeNull();
  });

  test("another User cannot void it, not even another Administrator", async () => {
    const { ports } = await inMemoryCore();
    const id = await recorded(ports, ownerWithdrawal);
    const otherAdministrator = { ...administrator, userId: "user-other" };

    const result = await voidCashMovement(ports, otherAdministrator, {
      cashMovementId: id,
      reason: "No lo reconozco",
    });

    expect(result).toEqual({ ok: false, error: { kind: "RecorderOnly" } });
    expect((await listCashMovements(ports))[0]?.voided).toBeNull();
  });

  test("a voided one cannot be voided again", async () => {
    const { ports } = await inMemoryCore();
    const id = await recorded(ports, ownerWithdrawal);
    await voidCashMovement(ports, administrator, {
      cashMovementId: id,
      reason: "Duplicado",
    });

    const result = await voidCashMovement(ports, administrator, {
      cashMovementId: id,
      reason: "Otra vez",
    });

    expect(result).toEqual({ ok: false, error: { kind: "AlreadyVoided" } });
    expect((await listCashMovements(ports))[0]?.voided?.reason).toBe(
      "Duplicado",
    );
  });

  test("an unknown Cash Movement cannot be voided", async () => {
    const { ports } = await inMemoryCore();

    const result = await voidCashMovement(ports, administrator, {
      cashMovementId: "unknown",
      reason: "Duplicado",
    });

    expect(result).toEqual({
      ok: false,
      error: { kind: "CashMovementNotFound" },
    });
  });
});
