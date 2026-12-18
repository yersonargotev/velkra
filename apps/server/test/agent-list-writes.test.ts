import { describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import { createProduct, listProducts } from "@velkra/core/catalog";

import { connectedAgent as agent } from "./agent-login";

/**
 * Bulk catalog work in one call (#125): a list write runs every item through
 * the single write, in order and all or nothing, and records the list's
 * events in one request to the Store.
 */
const LISTS = [
  "catalog_create_products",
  "catalog_edit_products",
  "catalog_set_reference_prices",
];

/** A Store whose catalog holds `count` Products without a Reference Price, made on the Administrator's phone. */
async function withProducts(count: number) {
  const setup = await agent();
  const ids: string[] = [];
  for (let n = 1; n <= count; n++) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one Product at a time, as the phone makes them
    const created = await createProduct(setup.api.ports, setup.martaOnA, {
      name: `Nevera ${n}`,
      brand: "Frío Andino",
      reference: `N${n}`,
      color: "",
      categoryId: null,
      attributes: [],
      photo: null,
      serialized: null,
      referencePrice: null,
    });
    if (!created.ok) throw new Error(created.error.kind);
    ids.push(created.product.id);
  }
  return { ...setup, ids };
}

describe("the list writes are MCP tools and REST routes like every write", () => {
  test("each takes a list of the single write's inputs, a dry run, and a request id", async () => {
    const { client, rest } = await agent();

    const { tools } = await client.listTools();

    for (const name of LISTS) {
      const tool = tools.find((candidate) => candidate.name === name);
      expect(tool?.annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: false,
      });
      expect(tool?.inputSchema).toMatchObject({
        additionalProperties: false,
        required: ["items"],
        properties: {
          items: { type: "array", minItems: 1, maxItems: 500 },
          dryRun: { type: "boolean", default: false },
          requestId: { type: "string", format: "uuid" },
        },
      });
    }
    const prices = tools.find(
      ({ name }) => name === "catalog_set_reference_prices",
    );
    expect(prices?.inputSchema.properties?.["items"]).toMatchObject({
      items: { required: ["productId", "price"] },
    });
    const empty = await rest("catalog_set_reference_prices", { items: [] });
    expect(empty).toMatchObject({
      status: 400,
      body: { error: "InputInvalid", issues: [{ field: "items" }] },
    });
  });
});

describe("one call applies a whole list", () => {
  test("one call sets Reference Prices for many Products, one event each, on the Agent Connection, in one request to the Store", async () => {
    const { call, stored, api, ids, agentConnectionId, marta } =
      await withProducts(40);
    const before = (await stored()).length;
    const appendsBefore = api.storeAppends().length;

    const answer = await call("catalog_set_reference_prices", {
      items: ids.map((productId, n) => ({ productId, price: 1_000_000 + n })),
    });

    expect(answer.isError).toBe(false);
    expect(answer.body.events).toHaveLength(40);
    const recorded = (await stored()).slice(before);
    expect(recorded).toHaveLength(40);
    for (const [n, event] of recorded.entries())
      expect(event).toMatchObject({
        type: "ReferencePriceSet",
        payload: { productId: ids[n], price: 1_000_000 + n },
        userId: marta.id,
        deviceId: agentConnectionId,
        deviceSeq: n + 1,
      });
    expect(api.storeAppends().slice(appendsBefore)).toEqual([40]);
    const products = await listProducts(api.ports);
    expect(
      ids.map((id) =>
        Number(products.find((product) => product.id === id)?.referencePrice),
      ),
    ).toEqual(ids.map((_, n) => 1_000_000 + n));
  });

  test("each item sees what the ones before it recorded", async () => {
    const { rest, stored } = await agent();
    const before = (await stored()).length;
    const requestId = randomUUID();

    const created = await rest("catalog_create_products", {
      requestId,
      items: [
        { name: "Sofá 3 puestos", color: "Gris", referencePrice: 1_200_000 },
        { name: "Sofá 2 puestos", color: "Gris" },
      ],
    });
    const [sofa, , loveseat] = created.body.events;
    const edited = await rest("catalog_edit_products", {
      items: [
        { productId: sofa.id, color: "Azul" },
        { productId: sofa.id, brand: "Muebles Andes" },
        { productId: loveseat.id, color: "Azul" },
      ],
    });

    expect(created.status).toBe(200);
    expect(
      created.body.events.map(({ type }: { type: string }) => type),
    ).toEqual(["ProductCreated", "ReferencePriceSet", "ProductCreated"]);
    expect(sofa.id).toBe(requestId);
    expect(edited.status).toBe(200);
    expect(edited.body.events[1].payload.details).toMatchObject({
      color: "Azul",
      brand: "Muebles Andes",
    });
    expect((await stored()).slice(before)).toHaveLength(6);
  });
});

describe("a list is all or nothing", () => {
  test("a list with one refused item records nothing and names that item's index", async () => {
    const { call, rest, stored, ids } = await withProducts(3);
    const before = await stored();

    const unknown = await rest("catalog_set_reference_prices", {
      items: [
        { productId: ids[0], price: 500_000 },
        { productId: ids[1], price: 600_000 },
        { productId: randomUUID(), price: 700_000 },
      ],
    });
    // The second item sets what the first did, as each sees the ones before it.
    const unchanged = await call("catalog_set_reference_prices", {
      items: [
        { productId: ids[2], price: 500_000 },
        { productId: ids[2], price: 500_000 },
      ],
    });

    expect(unknown).toEqual({
      status: 400,
      body: { error: "ProductNotFound", index: 2 },
    });
    expect(unchanged).toEqual({
      isError: true,
      body: { error: "NothingChanged", index: 1 },
    });
    expect(await stored()).toEqual(before);
  });

  test("an invalid item names its index in the field it got wrong, and nothing runs", async () => {
    const { rest, stored, ids } = await withProducts(2);
    const before = await stored();

    const invalid = await rest("catalog_set_reference_prices", {
      items: [
        { productId: ids[0], price: 500_000 },
        { productId: ids[1], price: "600000" },
      ],
    });

    expect(invalid).toMatchObject({
      status: 400,
      body: { error: "InputInvalid", issues: [{ field: "items.1.price" }] },
    });
    expect(await stored()).toEqual(before);
  });
});

describe("a list's dry run and request id cover the whole list", () => {
  test("a dry run of a list records nothing and answers the events a real call then records", async () => {
    const { call, stored, ids } = await withProducts(5);
    const before = await stored();
    const requestId = randomUUID();
    const items = ids.map((productId) => ({ productId, price: 899_000 }));

    const dry = await call("catalog_set_reference_prices", {
      items,
      requestId,
      dryRun: true,
    });

    expect(await stored()).toEqual(before);
    expect(dry.body.dryRun).toBe(true);
    expect(dry.body.events).toHaveLength(5);
    expect(dry.body.events[0].id).toBe(requestId);

    const real = await call("catalog_set_reference_prices", {
      items,
      requestId,
    });

    expect(real.body).toEqual({ ...dry.body, dryRun: false });
    expect((await stored()).slice(before.length).map(({ id }) => id)).toEqual(
      dry.body.events.map(({ id }: { id: string }) => id),
    );
  });

  test("repeating a list with the same request id records it once", async () => {
    const { call, rest, stored, ids, api } = await withProducts(4);
    const requestId = randomUUID();
    const items = ids.map((productId) => ({ productId, price: 1_499_000 }));

    const first = await rest("catalog_set_reference_prices", {
      items,
      requestId,
    });
    const afterFirst = await stored();
    api.clock.advanceMinutes(5);
    const overRest = await rest("catalog_set_reference_prices", {
      items,
      requestId,
    });
    const overMcp = await call("catalog_set_reference_prices", {
      items,
      requestId,
    });

    expect(first.status).toBe(200);
    expect(first.body.events).toHaveLength(4);
    expect(await stored()).toEqual(afterFirst);
    expect(overRest).toEqual({
      status: 200,
      body: { ...first.body, repeated: true },
    });
    expect(overMcp.body).toEqual(overRest.body);
  });
});
