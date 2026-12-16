import { describe, expect, test } from "bun:test";

import {
  changeProductPhoto,
  createCategory,
  createProduct,
  deactivateCategory,
  duplicateInput,
  editCategory,
  editProduct,
  listProducts,
  type NewProductInput,
  setProductSerialized,
  setReferencePrice,
} from "@velkra/core/catalog";
import type { Ports } from "@velkra/core/events";
import { readPhoto } from "@velkra/core/photos";
import { listStock } from "@velkra/core/stock";

import { administrator, fixedClock, inMemoryCore, seller } from "./support";

/** A tiny JPEG data URL, as a Device stores a compressed photo. */
const photo = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==";
const otherPhoto = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAg==";

const fridge: NewProductInput = {
  name: "Nevera Haceb 260 L",
  brand: "Haceb",
  reference: "N260",
  color: "Blanca",
  categoryId: null,
  attributes: [],
  photo: null,
  serialized: null,
  referencePrice: null,
};

/** A Store with the Category Neveras, Serialized by default, asking for capacity. */
async function storeWithFridges() {
  const clock = fixedClock("2026-12-15T15:00:00Z");
  const core = await inMemoryCore(clock);
  const created = await createCategory(core.ports, administrator, {
    name: "Neveras",
    attributes: ["Capacidad"],
    serializedByDefault: true,
  });
  if (!created.ok) throw new Error("No Category.");
  return { ...core, clock, fridgesId: created.category.id };
}

async function recorded(ports: Ports, input: NewProductInput, by = seller) {
  const result = await createProduct(ports, by, input);
  if (!result.ok) throw new Error(`No Product: ${result.error.kind}`);
  return result.product;
}

describe("any User creates a Product", () => {
  test("with its name, brand, reference, and color, and no Reference Price yet", async () => {
    const { ports } = await inMemoryCore(fixedClock("2026-12-15T20:41:00Z"));

    const result = await createProduct(ports, seller, {
      ...fridge,
      name: " Nevera Haceb 260 L ",
      color: " ",
    });

    expect(result.ok).toBe(true);
    const details = {
      name: "Nevera Haceb 260 L",
      brand: "Haceb",
      reference: "N260",
      color: null,
      categoryId: null,
      attributes: [],
    };
    expect(await listProducts(ports)).toEqual([
      {
        id: expect.any(String),
        details,
        category: null,
        photoId: null,
        serialized: false,
        serializedOverride: null,
        referencePrice: null,
        history: [
          {
            id: expect.any(String),
            change: "created",
            by: "user-seller",
            at: new Date("2026-12-15T20:41:00Z"),
            details,
          },
        ],
      },
    ]);
  });

  test("in a Category, with its attributes, Serialized as the Category says", async () => {
    const { ports, fridgesId } = await storeWithFridges();

    const product = await recorded(ports, {
      ...fridge,
      categoryId: fridgesId,
      attributes: [
        { name: "Capacidad", value: " 260 L " },
        { name: "Puertas", value: "" },
      ],
    });

    expect(product.details.attributes).toEqual([
      { name: "Capacidad", value: "260 L" },
    ]);
    expect(product.category).toEqual({ id: fridgesId, name: "Neveras" });
    expect(product.serialized).toBe(true);
  });

  test("a new Product starts as an Uncounted Product: its Stock is unknown, not zero", async () => {
    const { ports } = await inMemoryCore();

    const product = await recorded(ports, fridge);

    expect(await listStock(ports)).toEqual([
      {
        productId: product.id,
        quantity: null,
        negativeSince: null,
        serials: [],
        pendingSerials: 0,
      },
    ]);
  });

  test("with one compressed photo, stored on its own", async () => {
    const { ports } = await inMemoryCore();

    const product = await recorded(ports, { ...fridge, photo });

    expect(product.photoId).not.toBeNull();
    expect(await readPhoto(ports, product.photoId ?? "")).toBe(photo);
    expect((await listProducts(ports))[0]?.photoId).toBe(product.photoId);
  });

  test("Products are listed by name", async () => {
    const { ports } = await inMemoryCore();
    await recorded(ports, { ...fridge, name: "Televisor 50" });
    await recorded(ports, { ...fridge, name: "Colchón doble" });
    await recorded(ports, fridge);

    expect((await listProducts(ports)).map((p) => p.details.name)).toEqual([
      "Colchón doble",
      "Nevera Haceb 260 L",
      "Televisor 50",
    ]);
  });
});

describe("a Product that breaks the rules is refused and records nothing", () => {
  test.each([
    ["without a name", { name: " " }, "NameMissing"],
    [
      "in an unknown Category",
      { categoryId: "nowhere" },
      "CategoryUnavailable",
    ],
    [
      "with something that is not a photo",
      { photo: "data:text/plain;base64,AA==" },
      "PhotoInvalid",
    ],
    [
      "with a Reference Price set by a Seller",
      { referencePrice: 1_500_000 },
      "AdministratorOnly",
    ],
    [
      "Serialized by a Seller's choice",
      { serialized: true },
      "AdministratorOnly",
    ],
  ] as const)("%s", async (_, change, kind) => {
    const { ports } = await inMemoryCore();

    const result = await createProduct(ports, seller, { ...fridge, ...change });

    expect(result).toEqual({ ok: false, error: { kind } });
    expect(await listProducts(ports)).toEqual([]);
    expect(await ports.events.all()).toEqual([]);
  });

  test("in a deactivated Category", async () => {
    const { ports, fridgesId } = await storeWithFridges();
    await deactivateCategory(ports, administrator, { categoryId: fridgesId });

    const result = await createProduct(ports, seller, {
      ...fridge,
      categoryId: fridgesId,
    });

    expect(result).toEqual({
      ok: false,
      error: { kind: "CategoryUnavailable" },
    });
  });

  test("with a Reference Price that is not a positive whole number of pesos", async () => {
    const { ports } = await inMemoryCore();

    const result = await createProduct(ports, administrator, {
      ...fridge,
      referencePrice: 0,
    });

    expect(result).toEqual({
      ok: false,
      error: { kind: "PriceNotPositivePesos" },
    });
  });
});

describe("editing a Product keeps its change history", () => {
  test("any User corrects its attributes; the earlier ones stay in the history", async () => {
    const { ports, clock, fridgesId } = await storeWithFridges();
    const product = await recorded(ports, fridge);
    clock.set("2026-12-16T13:00:00Z");

    const result = await editProduct(ports, seller, {
      productId: product.id,
      ...fridge,
      color: "Gris",
      categoryId: fridgesId,
      attributes: [{ name: "Capacidad", value: "260 L" }],
    });

    expect(result).toEqual({ ok: true });
    const [edited] = await listProducts(ports);
    expect(edited?.details.color).toBe("Gris");
    expect(edited?.serialized).toBe(true);
    expect(edited?.history.map((change) => [change.change, change.at])).toEqual(
      [
        ["created", new Date("2026-12-15T15:00:00Z")],
        ["edited", new Date("2026-12-16T13:00:00Z")],
      ],
    );
    expect(edited?.history[0]).toMatchObject({ details: { color: "Blanca" } });
  });

  test("an edit that changes nothing is refused", async () => {
    const { ports } = await inMemoryCore();
    const product = await recorded(ports, fridge);

    const result = await editProduct(ports, seller, {
      productId: product.id,
      ...fridge,
      brand: " Haceb ",
    });

    expect(result).toEqual({ ok: false, error: { kind: "NothingChanged" } });
  });

  test("a Product keeps a Category deactivated after it was put in it", async () => {
    const { ports, fridgesId } = await storeWithFridges();
    const product = await recorded(ports, { ...fridge, categoryId: fridgesId });
    await deactivateCategory(ports, administrator, { categoryId: fridgesId });

    const result = await editProduct(ports, seller, {
      productId: product.id,
      ...fridge,
      categoryId: fridgesId,
      color: "Gris",
    });

    expect(result).toEqual({ ok: true });
  });

  test("an unknown Product is refused", async () => {
    const { ports } = await inMemoryCore();

    const result = await editProduct(ports, seller, {
      productId: "nothing",
      ...fridge,
    });

    expect(result).toEqual({ ok: false, error: { kind: "ProductNotFound" } });
  });

  test("its one photo is replaced or removed, each change in the history", async () => {
    const { ports } = await inMemoryCore();
    const product = await recorded(ports, { ...fridge, photo });

    expect(
      await changeProductPhoto(ports, seller, {
        productId: product.id,
        photo: otherPhoto,
      }),
    ).toEqual({ ok: true });
    const replaced = (await listProducts(ports))[0];
    expect(await readPhoto(ports, replaced?.photoId ?? "")).toBe(otherPhoto);

    expect(
      await changeProductPhoto(ports, seller, {
        productId: product.id,
        photo: null,
      }),
    ).toEqual({ ok: true });
    const removed = (await listProducts(ports))[0];
    expect(removed?.photoId).toBeNull();
    expect(removed?.history.map((change) => change.change)).toEqual([
      "created",
      "photoChanged",
      "photoChanged",
    ]);
    expect(
      await changeProductPhoto(ports, seller, {
        productId: product.id,
        photo: null,
      }),
    ).toEqual({ ok: false, error: { kind: "NothingChanged" } });
  });
});

describe("duplicating a Product", () => {
  test("creates another color quickly from the same description", async () => {
    const { ports, fridgesId } = await storeWithFridges();
    const white = await recorded(ports, {
      ...fridge,
      categoryId: fridgesId,
      attributes: [{ name: "Capacidad", value: "260 L" }],
      photo,
    });

    const copy = duplicateInput(white);
    const gray = await recorded(ports, { ...copy, color: "Gris" });

    expect(gray.id).not.toBe(white.id);
    expect(gray.details).toEqual({ ...white.details, color: "Gris" });
    expect(gray.photoId).toBeNull();
    expect(await listProducts(ports)).toHaveLength(2);
  });
});

describe("whether a Product is Serialized", () => {
  test("follows its Category's default until the Administrator overrides it", async () => {
    const { ports, fridgesId } = await storeWithFridges();
    const product = await recorded(ports, { ...fridge, categoryId: fridgesId });

    expect(
      await setProductSerialized(ports, administrator, {
        productId: product.id,
        serialized: false,
      }),
    ).toEqual({ ok: true });
    await editCategory(ports, administrator, {
      categoryId: fridgesId,
      name: "Neveras",
      attributes: ["Capacidad"],
      serializedByDefault: false,
    });
    await setProductSerialized(ports, administrator, {
      productId: product.id,
      serialized: true,
    });

    const [serialized] = await listProducts(ports);
    expect(serialized?.serialized).toBe(true);
    expect(serialized?.serializedOverride).toBe(true);

    await setProductSerialized(ports, administrator, {
      productId: product.id,
      serialized: null,
    });
    const [following] = await listProducts(ports);
    expect(following?.serialized).toBe(false);
    expect(following?.history.map((change) => change.change)).toEqual([
      "created",
      "serializedSet",
      "serializedSet",
      "serializedSet",
    ]);
  });

  test("the Administrator may override it when she creates the Product", async () => {
    const { ports, fridgesId } = await storeWithFridges();

    const product = await recorded(
      ports,
      { ...fridge, categoryId: fridgesId, serialized: false },
      administrator,
    );

    expect(product.serialized).toBe(false);
  });

  test("a Seller cannot override it", async () => {
    const { ports } = await inMemoryCore();
    const product = await recorded(ports, fridge);

    expect(
      await setProductSerialized(ports, seller, {
        productId: product.id,
        serialized: true,
      }),
    ).toEqual({ ok: false, error: { kind: "AdministratorOnly" } });
  });
});

describe("only the Administrator sets or changes a Reference Price", () => {
  test("she sets it when she creates the Product", async () => {
    const { ports } = await inMemoryCore();

    const product = await recorded(
      ports,
      { ...fridge, referencePrice: 1_450_000 },
      administrator,
    );

    const prices: unknown = [
      product.referencePrice,
      (await listProducts(ports))[0]?.referencePrice,
    ];
    expect(prices).toEqual([1_450_000, 1_450_000]);
  });

  test("she sets and changes it later, each price in the history", async () => {
    const clock = fixedClock("2026-12-15T15:00:00Z");
    const { ports } = await inMemoryCore(clock);
    const product = await recorded(ports, fridge);
    clock.set("2026-12-16T13:00:00Z");

    expect(
      await setReferencePrice(ports, administrator, {
        productId: product.id,
        price: 1_450_000,
      }),
    ).toEqual({ ok: true });
    await setReferencePrice(ports, administrator, {
      productId: product.id,
      price: 1_390_000,
    });

    const [priced] = await listProducts(ports);
    const price: unknown = priced?.referencePrice;
    expect(price).toBe(1_390_000);
    const changes: unknown = priced?.history.slice(1);
    expect(changes).toEqual([
      {
        id: expect.any(String),
        change: "referencePriceSet",
        by: "user-administrator",
        at: new Date("2026-12-16T13:00:00Z"),
        price: 1_450_000,
      },
      {
        id: expect.any(String),
        change: "referencePriceSet",
        by: "user-administrator",
        at: new Date("2026-12-16T13:00:00Z"),
        price: 1_390_000,
      },
    ]);
  });

  test.each([
    ["by a Seller", seller, 1_450_000, "AdministratorOnly"],
    ["at zero", administrator, 0, "PriceNotPositivePesos"],
    ["with cents", administrator, 1_450_000.5, "PriceNotPositivePesos"],
  ] as const)("a price set %s is refused", async (_, actor, price, kind) => {
    const { ports } = await inMemoryCore();
    const product = await recorded(ports, fridge);

    const result = await setReferencePrice(ports, actor, {
      productId: product.id,
      price,
    });

    expect(result).toEqual({ ok: false, error: { kind } });
    expect((await listProducts(ports))[0]?.referencePrice).toBeNull();
  });
});
