import { describe, expect, test } from "bun:test";

import {
  createExpenseCategory,
  createTransferAccount,
  deactivateExpenseCategory,
  deactivateTransferAccount,
  listExpenseCategories,
  listTransferAccounts,
  renameExpenseCategory,
  renameTransferAccount,
} from "@velkra/core/cash";

import { administrator, fixedClock, inMemoryCore, seller } from "./support";

/** A Store with one Transfer Account, Nequi, created at 3:00 p. m. Bogota time. */
async function storeWithNequi() {
  const clock = fixedClock("2026-12-15T20:00:00Z");
  const { ports } = await inMemoryCore(clock);
  const created = await createTransferAccount(ports, administrator, {
    name: "Nequi",
  });
  if (!created.ok) throw new Error("Nequi was not created.");
  return { clock, ports, nequi: created.item.id };
}

describe("the Administrator manages Transfer Accounts", () => {
  test("a created Transfer Account is listed, active, with its creation in its history", async () => {
    const { ports } = await inMemoryCore(fixedClock("2026-12-15T20:41:00Z"));

    const result = await createTransferAccount(ports, administrator, {
      name: " Nequi ",
    });

    expect(result.ok).toBe(true);
    expect(await listTransferAccounts(ports)).toEqual([
      {
        id: expect.any(String),
        name: "Nequi",
        active: true,
        history: [
          {
            kind: "created",
            name: "Nequi",
            at: new Date("2026-12-15T20:41:00Z"),
            by: "user-administrator",
          },
        ],
      },
    ]);
  });
});

describe("Transfer Account changes keep their history", () => {
  test("a rename changes the name everywhere and records the old one", async () => {
    const { clock, ports, nequi } = await storeWithNequi();
    clock.set("2026-12-15T21:00:00Z");

    const result = await renameTransferAccount(ports, administrator, {
      id: nequi,
      name: "Nequi de la tienda",
    });

    expect(result).toEqual({ ok: true });
    const [account] = await listTransferAccounts(ports);
    expect(account?.name).toBe("Nequi de la tienda");
    expect(account?.history.slice(1)).toEqual([
      {
        kind: "renamed",
        from: "Nequi",
        to: "Nequi de la tienda",
        at: new Date("2026-12-15T21:00:00Z"),
        by: "user-administrator",
      },
    ]);
  });

  test("a deactivated Transfer Account stays listed, inactive, with its deactivation", async () => {
    const { clock, ports, nequi } = await storeWithNequi();
    clock.set("2026-12-15T22:00:00Z");

    const result = await deactivateTransferAccount(ports, administrator, {
      id: nequi,
    });

    expect(result).toEqual({ ok: true });
    const [account] = await listTransferAccounts(ports);
    expect(account?.active).toBe(false);
    expect(account?.history.map((change) => change.kind)).toEqual([
      "created",
      "deactivated",
    ]);
  });

  test("an inactive Transfer Account is neither renamed nor deactivated again", async () => {
    const { ports, nequi } = await storeWithNequi();
    await deactivateTransferAccount(ports, administrator, { id: nequi });

    expect(
      await renameTransferAccount(ports, administrator, {
        id: nequi,
        name: "Daviplata",
      }),
    ).toEqual({ ok: false, error: { kind: "Inactive" } });
    expect(
      await deactivateTransferAccount(ports, administrator, { id: nequi }),
    ).toEqual({ ok: false, error: { kind: "Inactive" } });
    expect((await listTransferAccounts(ports))[0]?.history).toHaveLength(2);
  });

  test("renaming to the same name records nothing", async () => {
    const { ports, nequi } = await storeWithNequi();

    expect(
      await renameTransferAccount(ports, administrator, {
        id: nequi,
        name: " Nequi ",
      }),
    ).toEqual({ ok: true });
    expect((await listTransferAccounts(ports))[0]?.history).toHaveLength(1);
  });

  test("an inactive Transfer Account's name can be used again", async () => {
    const { ports, nequi } = await storeWithNequi();
    await deactivateTransferAccount(ports, administrator, { id: nequi });

    const result = await createTransferAccount(ports, administrator, {
      name: "Nequi",
    });

    expect(result.ok).toBe(true);
    expect(
      (await listTransferAccounts(ports)).map((a) => [a.name, a.active]),
    ).toEqual([
      ["Nequi", false],
      ["Nequi", true],
    ]);
  });
});

describe("a Transfer Account change is refused and records nothing", () => {
  test.each([
    ["a blank name", "  ", "NameMissing"],
    [
      "the name of another active account, in other case and accents",
      "NÉQUI",
      "NameTaken",
    ],
  ] as const)("creating one with %s", async (_, name, kind) => {
    const { ports } = await storeWithNequi();

    const result = await createTransferAccount(ports, administrator, { name });

    expect(result).toEqual({ ok: false, error: { kind } });
    expect(await listTransferAccounts(ports)).toHaveLength(1);
  });

  test("renaming one to another active account's name", async () => {
    const { ports, nequi } = await storeWithNequi();
    await createTransferAccount(ports, administrator, { name: "Bancolombia" });

    const result = await renameTransferAccount(ports, administrator, {
      id: nequi,
      name: "bancolombia",
    });

    expect(result).toEqual({ ok: false, error: { kind: "NameTaken" } });
  });

  test("changing one no Device knows", async () => {
    const { ports } = await storeWithNequi();

    expect(
      await renameTransferAccount(ports, administrator, {
        id: "unknown",
        name: "Daviplata",
      }),
    ).toEqual({ ok: false, error: { kind: "NotFound" } });
    expect(
      await deactivateTransferAccount(ports, administrator, { id: "unknown" }),
    ).toEqual({ ok: false, error: { kind: "NotFound" } });
  });
});

describe("Sellers cannot manage Transfer Accounts or Expense Categories", () => {
  test("every change a Seller attempts is refused", async () => {
    const { ports, nequi } = await storeWithNequi();
    const [servicios] = await listExpenseCategories(ports);
    if (!servicios) throw new Error("The Store has no Expense Categories.");
    const refused = {
      ok: false,
      error: { kind: "AdministratorOnly" },
    } as const;

    expect(
      await Promise.all([
        createTransferAccount(ports, seller, { name: "Daviplata" }),
        renameTransferAccount(ports, seller, { id: nequi, name: "Daviplata" }),
        deactivateTransferAccount(ports, seller, { id: nequi }),
        createExpenseCategory(ports, seller, { name: "Papelería" }),
        renameExpenseCategory(ports, seller, {
          id: servicios.id,
          name: "Luz y agua",
        }),
        deactivateExpenseCategory(ports, seller, { id: servicios.id }),
      ]),
    ).toEqual([refused, refused, refused, refused, refused, refused]);
    expect(await listTransferAccounts(ports)).toHaveLength(1);
    expect(
      (await listExpenseCategories(ports)).map((c) => [c.name, c.active]),
    ).toEqual([
      ["Servicios", true],
      ["Transporte", true],
      ["Aseo", true],
      ["Arriendo", true],
      ["Otro", true],
    ]);
  });
});

describe("the Administrator manages Expense Categories", () => {
  test("a Store starts with five active Expense Categories and no history", async () => {
    const { ports } = await inMemoryCore();

    const categories = await listExpenseCategories(ports);

    expect(categories.map((c) => [c.name, c.active, c.history])).toEqual([
      ["Servicios", true, []],
      ["Transporte", true, []],
      ["Aseo", true, []],
      ["Arriendo", true, []],
      ["Otro", true, []],
    ]);
  });

  test("a starting Expense Category is renamed and deactivated like a created one", async () => {
    const clock = fixedClock("2026-12-15T20:00:00Z");
    const { ports } = await inMemoryCore(clock);
    const created = await createExpenseCategory(ports, administrator, {
      name: "Papelería",
    });
    const [servicios] = await listExpenseCategories(ports);
    if (!servicios || !created.ok) throw new Error("No categories to change.");

    await renameExpenseCategory(ports, administrator, {
      id: servicios.id,
      name: "Servicios públicos",
    });
    await deactivateExpenseCategory(ports, administrator, {
      id: created.item.id,
    });

    const categories = await listExpenseCategories(ports);
    expect(categories.map((c) => [c.name, c.active])).toEqual([
      ["Servicios públicos", true],
      ["Transporte", true],
      ["Aseo", true],
      ["Arriendo", true],
      ["Otro", true],
      ["Papelería", false],
    ]);
  });
});
