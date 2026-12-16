import { describe, expect, test } from "bun:test";

import {
  createCategory,
  deactivateCategory,
  editCategory,
  listCategories,
} from "@velkra/core/catalog";

import { administrator, fixedClock, inMemoryCore, seller } from "./support";

const appliances = {
  name: "Neveras",
  attributes: ["Capacidad", "Tipo"],
  serializedByDefault: true,
};

describe("the Administrator manages Categories", () => {
  test("a Category records its suggested attributes and whether its Products are Serialized by default", async () => {
    const { ports } = await inMemoryCore(fixedClock("2026-12-15T15:00:00Z"));

    const result = await createCategory(ports, administrator, {
      name: " Neveras ",
      attributes: [" Capacidad ", "", "Tipo", "capacidad"],
      serializedByDefault: true,
    });

    expect(result.ok).toBe(true);
    expect(await listCategories(ports)).toEqual([
      {
        id: expect.any(String),
        name: "Neveras",
        attributes: ["Capacidad", "Tipo"],
        serializedByDefault: true,
        active: true,
        history: [
          {
            id: expect.any(String),
            change: "created",
            by: "user-administrator",
            at: new Date("2026-12-15T15:00:00Z"),
            details: appliances,
          },
        ],
      },
    ]);
  });

  test("an edit changes the Category and keeps the change history", async () => {
    const clock = fixedClock("2026-12-15T15:00:00Z");
    const { ports } = await inMemoryCore(clock);
    const created = await createCategory(ports, administrator, appliances);
    if (!created.ok) throw new Error("No Category.");
    clock.set("2026-12-16T13:00:00Z");

    const result = await editCategory(ports, administrator, {
      categoryId: created.category.id,
      name: "Neveras y congeladores",
      attributes: ["Capacidad", "Puertas"],
      serializedByDefault: false,
    });

    expect(result).toEqual({ ok: true });
    const [category] = await listCategories(ports);
    const edited = {
      name: "Neveras y congeladores",
      attributes: ["Capacidad", "Puertas"],
      serializedByDefault: false,
    };
    expect(category).toMatchObject(edited);
    expect(category?.history).toEqual([
      {
        id: expect.any(String),
        change: "created",
        by: "user-administrator",
        at: new Date("2026-12-15T15:00:00Z"),
        details: appliances,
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

  test("a deactivated Category stays listed, inactive, and no longer changes", async () => {
    const { ports } = await inMemoryCore();
    const created = await createCategory(ports, administrator, appliances);
    if (!created.ok) throw new Error("No Category.");
    const categoryId = created.category.id;

    expect(
      await deactivateCategory(ports, administrator, { categoryId }),
    ).toEqual({ ok: true });

    expect((await listCategories(ports))[0]?.active).toBe(false);
    expect(
      await editCategory(ports, administrator, {
        categoryId,
        ...appliances,
        name: "Otra",
      }),
    ).toEqual({ ok: false, error: { kind: "CategoryInactive" } });
    expect(
      await deactivateCategory(ports, administrator, { categoryId }),
    ).toEqual({
      ok: false,
      error: { kind: "CategoryInactive" },
    });
  });

  test("Categories are listed by name", async () => {
    const { ports } = await inMemoryCore();
    await createCategory(ports, administrator, {
      ...appliances,
      name: "Televisores",
    });
    await createCategory(ports, administrator, {
      ...appliances,
      name: "Colchones",
    });
    await createCategory(ports, administrator, appliances);

    expect((await listCategories(ports)).map((c) => c.name)).toEqual([
      "Colchones",
      "Neveras",
      "Televisores",
    ]);
  });
});

describe("a Category change that breaks the rules is refused and records nothing", () => {
  test("only the Administrator creates, edits, or deactivates a Category", async () => {
    const { ports } = await inMemoryCore();
    const created = await createCategory(ports, administrator, appliances);
    if (!created.ok) throw new Error("No Category.");
    const categoryId = created.category.id;
    const refused = {
      ok: false,
      error: { kind: "AdministratorOnly" },
    } as const;

    expect(
      await createCategory(ports, seller, { ...appliances, name: "Sofás" }),
    ).toEqual(refused);
    expect(
      await editCategory(ports, seller, {
        categoryId,
        ...appliances,
        name: "Sofás",
      }),
    ).toEqual(refused);
    expect(await deactivateCategory(ports, seller, { categoryId })).toEqual(
      refused,
    );
    expect(
      (await listCategories(ports)).map((c) => [c.name, c.active]),
    ).toEqual([["Neveras", true]]);
  });

  test.each([
    ["without a name", { name: "  " }, "NameMissing"],
    [
      "with the name of another active Category",
      { name: "NEVERAS" },
      "NameTaken",
    ],
  ] as const)("a new Category %s", async (_, change, kind) => {
    const { ports } = await inMemoryCore();
    await createCategory(ports, administrator, appliances);

    const result = await createCategory(ports, administrator, {
      ...appliances,
      ...change,
    });

    expect(result).toEqual({ ok: false, error: { kind } });
    expect(await listCategories(ports)).toHaveLength(1);
  });

  test("an edit that changes nothing", async () => {
    const { ports } = await inMemoryCore();
    const created = await createCategory(ports, administrator, appliances);
    if (!created.ok) throw new Error("No Category.");

    const result = await editCategory(ports, administrator, {
      categoryId: created.category.id,
      ...appliances,
      attributes: ["Capacidad ", "Tipo"],
    });

    expect(result).toEqual({ ok: false, error: { kind: "NothingChanged" } });
  });
});
