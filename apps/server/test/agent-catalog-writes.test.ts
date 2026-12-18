import { describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import { listCategories, listProducts } from "@velkra/core/catalog";

import { connected, mcpClient } from "./agent-login";

/** Every catalog write agents reach, by the name both MCP and REST answer to. */
const WRITES = [
  "catalog_create_product",
  "catalog_edit_product",
  "catalog_set_reference_price",
  "catalog_set_product_serialized",
  "catalog_create_category",
  "catalog_edit_category",
  "catalog_deactivate_category",
];

/** Claude Code connected to Marta's Store, over MCP and REST. */
async function agent() {
  const setup = await connected();
  const { api, tokens } = setup;
  const client = await mcpClient(api, tokens.access_token);

  /** A command over MCP: its JSON, and whether it was a tool error. */
  async function call(name: string, input: Record<string, unknown>) {
    const result = await client.callTool({ name, arguments: input });
    return {
      isError: result.isError === true,
      // Tests read the answer's fields directly.
      // oxlint-disable-next-line typescript/no-explicit-any
      body: result.structuredContent as Record<string, any>,
    };
  }

  /** A command over REST. */
  async function rest(name: string, input: unknown) {
    const response = await api.fetch(`/api/${name}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${tokens.access_token}`,
      },
      body: JSON.stringify(input),
    });
    // oxlint-disable-next-line typescript/no-explicit-any
    const body: Record<string, any> = JSON.parse(await response.text());
    return { status: response.status, body };
  }

  /** Every event in the Store, as phones receive them. */
  const stored = () => api.ports.events.all();

  return { ...setup, client, call, rest, stored };
}

const SOFA = {
  name: "Sofá 3 puestos",
  brand: "Muebles Andes",
  reference: "S3",
  color: "Gris",
  referencePrice: 1_200_000,
};

describe("the catalog's writes are MCP tools that are not read-only", () => {
  test("each write is listed with its dry run and request id, destructive only where it deactivates", async () => {
    const { client } = await agent();

    const { tools } = await client.listTools();

    const writes = tools.filter(
      ({ annotations }) => annotations?.readOnlyHint === false,
    );
    expect(writes.map(({ name }) => name)).toEqual(WRITES);
    for (const tool of writes) {
      expect(tool.annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: tool.name === "catalog_deactivate_category",
      });
      expect(tool.inputSchema).toMatchObject({
        additionalProperties: false,
        properties: {
          dryRun: { type: "boolean", default: false },
          requestId: { type: "string", format: "uuid" },
        },
      });
      expect(tool.inputSchema.required ?? []).not.toContain("dryRun");
    }
  });
});

describe("a dry run records nothing and shows what a real call records", () => {
  test("a dry run answers the events the same request then records", async () => {
    const { call, stored, agentConnectionId, marta } = await agent();
    const requestId = randomUUID();
    const before = await stored();

    const dry = await call("catalog_create_product", {
      ...SOFA,
      requestId,
      dryRun: true,
    });

    expect(await stored()).toEqual(before);
    expect(dry).toMatchObject({
      isError: false,
      body: {
        dryRun: true,
        events: [
          {
            id: requestId,
            type: "ProductCreated",
            payload: { details: { name: "Sofá 3 puestos" } },
            userId: marta.id,
            deviceId: agentConnectionId,
            deviceSeq: 1,
          },
          {
            type: "ReferencePriceSet",
            payload: { productId: requestId, price: 1_200_000 },
            deviceSeq: 2,
          },
        ],
      },
    });

    const real = await call("catalog_create_product", { ...SOFA, requestId });

    expect(real.body).toEqual({ ...dry.body, dryRun: false });
    expect((await stored()).slice(before.length)).toEqual(
      dry.body.events.map((event: { deviceTime: string }) =>
        Object.assign(structuredClone(event), {
          deviceTime: new Date(event.deviceTime),
          arrivedAt: null,
        }),
      ),
    );
  });

  test("a dry run without a request id records nothing either", async () => {
    const { rest, stored } = await agent();
    const before = await stored();

    const dry = await rest("catalog_create_category", {
      name: "Neveras",
      dryRun: true,
    });

    expect(dry).toMatchObject({
      status: 200,
      body: { dryRun: true, events: [{ type: "CategoryCreated" }] },
    });
    expect(await stored()).toEqual(before);
  });

  test("a dry run answers the refusal a real call would get", async () => {
    const { call, rest, stored } = await agent();
    await call("catalog_create_category", { name: "Neveras" });
    const before = await stored();

    const dry = await rest("catalog_create_category", {
      name: "neveras",
      dryRun: true,
    });

    expect(dry).toEqual({ status: 400, body: { error: "NameTaken" } });
    expect(await stored()).toEqual(before);
  });
});

describe("a request id records its events once", () => {
  test("repeating a write with the same request id answers the events it recorded, and records none", async () => {
    const { call, rest, stored, api } = await agent();
    const requestId = randomUUID();

    const first = await rest("catalog_create_product", { ...SOFA, requestId });
    const afterFirst = await stored();
    api.clock.advanceMinutes(5);
    const overRest = await rest("catalog_create_product", {
      ...SOFA,
      requestId,
    });
    const overMcp = await call("catalog_create_product", {
      ...SOFA,
      requestId,
    });

    expect(first.status).toBe(200);
    expect(first.body.events).toHaveLength(2);
    expect(await stored()).toEqual(afterFirst);
    expect(overRest).toEqual({
      status: 200,
      body: { ...first.body, repeated: true },
    });
    expect(overMcp.body).toEqual(overRest.body);
    expect(
      (await listProducts(api.ports)).filter(
        ({ details }) => details.name === SOFA.name,
      ),
    ).toHaveLength(1);
  });

  test("different request ids record different events", async () => {
    const { rest, stored } = await agent();
    const before = (await stored()).length;

    await rest("catalog_create_category", {
      name: "Neveras",
      requestId: randomUUID(),
    });
    await rest("catalog_create_category", {
      name: "Lavadoras",
      requestId: randomUUID(),
    });

    expect(await stored()).toHaveLength(before + 2);
  });

  test("a request id must be a UUID", async () => {
    const { rest } = await agent();

    const invalid = await rest("catalog_create_category", {
      name: "Neveras",
      requestId: "retry-1",
    });

    expect(invalid).toMatchObject({
      status: 400,
      body: { error: "InputInvalid", issues: [{ field: "requestId" }] },
    });
  });
});

describe("each catalog write records as the Administrator, on the Agent Connection", () => {
  test("every write records events whose Device is the Agent Connection and whose User is the Administrator", async () => {
    const { call, stored, api, agentConnectionId, marta } = await agent();
    const before = (await stored()).length;

    const category = await call("catalog_create_category", {
      name: "Neveras",
      attributes: ["Capacidad"],
    });
    const categoryId = category.body.events[0].id;
    const product = await call("catalog_create_product", {
      name: "Nevera 260 L",
      categoryId,
      attributes: [{ name: "Capacidad", value: "260 L" }],
    });
    const productId = product.body.events[0].id;
    const answers = [
      category,
      product,
      await call("catalog_edit_product", { productId, color: "Plata" }),
      await call("catalog_set_reference_price", {
        productId,
        price: 1_800_000,
      }),
      await call("catalog_set_product_serialized", {
        productId,
        serialized: true,
      }),
      await call("catalog_edit_category", {
        categoryId,
        serializedByDefault: true,
      }),
      await call("catalog_deactivate_category", { categoryId }),
    ];

    for (const answer of answers) expect(answer.isError).toBe(false);
    const recorded = (await stored()).slice(before);
    expect(recorded.map(({ type }) => type)).toEqual([
      "CategoryCreated",
      "ProductCreated",
      "ProductEdited",
      "ReferencePriceSet",
      "ProductSerializedSet",
      "CategoryEdited",
      "CategoryDeactivated",
    ]);
    for (const event of recorded)
      expect(event).toMatchObject({
        userId: marta.id,
        deviceId: agentConnectionId,
      });

    // The catalog reads as the phone does: an edit kept the fields it did not name.
    const nevera = (await listProducts(api.ports)).find(
      ({ id }) => id === productId,
    );
    expect(nevera).toMatchObject({
      details: {
        name: "Nevera 260 L",
        color: "Plata",
        categoryId,
        attributes: [{ name: "Capacidad", value: "260 L" }],
      },
      referencePrice: 1_800_000,
      serialized: true,
    });
    expect(
      (await listCategories(api.ports)).find(({ id }) => id === categoryId),
    ).toMatchObject({
      name: "Neveras",
      attributes: ["Capacidad"],
      serializedByDefault: true,
      active: false,
    });
  });
});

describe("core's refusals come back structured, as on the phone", () => {
  test("a duplicate Category is refused with its kind, over MCP and REST", async () => {
    const { call, rest } = await agent();
    await call("catalog_create_category", { name: "Neveras" });

    const overMcp = await call("catalog_create_category", { name: "NEVERAS" });
    const overRest = await rest("catalog_create_category", {
      name: "Nevéras",
    });

    expect(overMcp).toEqual({ isError: true, body: { error: "NameTaken" } });
    expect(overRest).toEqual({ status: 400, body: { error: "NameTaken" } });
  });

  test("a Product's refusals: a price that is no whole pesos, an unknown Product, an inactive Category, nothing changed", async () => {
    const { call, rest } = await agent();
    const created = await call("catalog_create_product", SOFA);
    const productId = created.body.events[0].id;
    const category = await call("catalog_create_category", { name: "Salas" });
    const categoryId = category.body.events[0].id;
    await call("catalog_deactivate_category", { categoryId });

    const refusals = await Promise.all([
      rest("catalog_create_product", { name: "Mesa", referencePrice: -5 }),
      rest("catalog_set_reference_price", { productId, price: 10.5 }),
      rest("catalog_edit_product", { productId: randomUUID(), name: "Mesa" }),
      rest("catalog_edit_product", { productId, categoryId }),
      rest("catalog_set_reference_price", {
        productId,
        price: SOFA.referencePrice,
      }),
      rest("catalog_edit_category", { categoryId, name: "Comedores" }),
      rest("catalog_create_product", { name: "  " }),
    ]);

    expect(refusals.map(({ body }) => body.error)).toEqual([
      "PriceNotPositivePesos",
      "PriceNotPositivePesos",
      "ProductNotFound",
      "CategoryUnavailable",
      "NothingChanged",
      "CategoryInactive",
      "NameMissing",
    ]);
    for (const { status } of refusals) expect(status).toBe(400);
  });
});
