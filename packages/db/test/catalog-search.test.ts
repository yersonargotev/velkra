import { describe, expect, test } from "bun:test";

import {
  createCategory,
  createProduct,
  listProducts,
  type NewProductInput,
  productSearch,
} from "@velkra/core/catalog";
import type { Ports } from "@velkra/core/events";

import { administrator, inMemoryCore, seller } from "./support";

const blank: NewProductInput = {
  name: "",
  brand: "",
  reference: "",
  color: "",
  categoryId: null,
  attributes: [],
  photo: null,
  serialized: null,
  referencePrice: null,
};

async function recorded(ports: Ports, input: Partial<NewProductInput>) {
  const result = await createProduct(ports, seller, { ...blank, ...input });
  if (!result.ok) throw new Error(`No Product: ${result.error.kind}`);
}

/** A Store with fridges, a TV, and a sofa, two of them in Categories. */
async function catalog() {
  const { ports } = await inMemoryCore();
  const fridges = await createCategory(ports, administrator, {
    name: "Neveras",
    attributes: [],
    serializedByDefault: true,
  });
  const furniture = await createCategory(ports, administrator, {
    name: "Muebles de sala",
    attributes: [],
    serializedByDefault: false,
  });
  if (!fridges.ok || !furniture.ok) throw new Error("No Category.");
  await recorded(ports, {
    name: "Nevera Haceb 260 L",
    brand: "Haceb",
    reference: "N260",
    color: "Blanca",
    categoryId: fridges.category.id,
  });
  await recorded(ports, {
    name: "Nevecón Samsung",
    brand: "Samsung",
    reference: "RT38",
    color: "Gris",
    categoryId: fridges.category.id,
  });
  await recorded(ports, {
    name: "Televisor LG 50",
    brand: "LG",
    reference: "50UR8750",
    color: "Negro",
  });
  await recorded(ports, {
    name: "Sofá cama",
    color: "Café",
    categoryId: furniture.category.id,
  });
  return listProducts(ports);
}

const names = (products: { details: { name: string } }[]) =>
  products.map((product) => product.details.name);

describe("one search box finds Products", () => {
  test("by name, brand, reference, color, or Category, ignoring case", async () => {
    const search = productSearch(await catalog());

    expect(names(search("televisor"))).toEqual(["Televisor LG 50"]);
    expect(names(search("SAMSUNG"))).toEqual(["Nevecón Samsung"]);
    expect(names(search("n260"))).toEqual(["Nevera Haceb 260 L"]);
    expect(names(search("negro"))).toEqual(["Televisor LG 50"]);
    expect(names(search("neveras"))).toEqual([
      "Nevecón Samsung",
      "Nevera Haceb 260 L",
    ]);
  });

  test("by part of any word, ignoring accents both ways", async () => {
    const search = productSearch(await catalog());

    expect(names(search("nev"))).toEqual([
      "Nevecón Samsung",
      "Nevera Haceb 260 L",
    ]);
    expect(names(search("sofa"))).toEqual(["Sofá cama"]);
    expect(names(search("nevecon"))).toEqual(["Nevecón Samsung"]);
    expect(names(search("Café"))).toEqual(["Sofá cama"]);
  });

  test("matching every word typed, in any field and any order", async () => {
    const search = productSearch(await catalog());

    expect(names(search("blanca haceb"))).toEqual(["Nevera Haceb 260 L"]);
    expect(names(search("  sala   cama "))).toEqual(["Sofá cama"]);
    expect(names(search("haceb gris"))).toEqual([]);
  });

  test("by the serial of one of its units", async () => {
    const products = await catalog();
    const tv = products.find((p) => p.details.name === "Televisor LG 50");
    if (!tv) throw new Error("No TV.");
    const search = productSearch(
      products,
      new Map([[tv.id, ["TV50-0091", "TV50-0093"]]]),
    );

    expect(names(search("tv50-0093"))).toEqual(["Televisor LG 50"]);
    expect(names(search("0091"))).toEqual(["Televisor LG 50"]);
  });

  test("lists every Product, by name, while nothing is typed", async () => {
    const search = productSearch(await catalog());

    expect(names(search(" "))).toEqual([
      "Nevecón Samsung",
      "Nevera Haceb 260 L",
      "Sofá cama",
      "Televisor LG 50",
    ]);
  });
});
