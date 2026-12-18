import { describe, expect, test } from "bun:test";

import { createProduct } from "@velkra/core/catalog";
import { recordCustomer } from "@velkra/core/customers";
import { openLayaway } from "@velkra/core/layaways";

import { connectedAgent as agent } from "./agent-login";

/**
 * The API keeps the Store's event log between agent calls (store-events.ts):
 * each call reads only what the Store recorded or redacted since the last,
 * and still answers as the Store stands.
 */
const SOFA = {
  name: "Sofá 3 puestos",
  brand: "Muebles Andes",
  reference: "S3",
  color: "Gris",
  categoryId: null,
  attributes: [],
  photo: null,
  serialized: null,
  referencePrice: 1_200_000,
};

describe("each agent call reads only what changed in the Store since the last", () => {
  test("a Product a phone records between two calls is in the second, which reads only its events", async () => {
    const { api, call, martaOnA } = await agent();
    const first = await call("catalog_list_products", {});
    expect(first.body.products).toEqual([]);

    const sofa = await createProduct(api.ports, martaOnA, SOFA);
    if (!sofa.ok) throw new Error(sofa.error.kind);
    const readsBefore = api.storeReads().length;
    const second = await call("catalog_list_products", {});

    expect(second.body.products).toMatchObject([
      { id: sofa.product.id, details: { name: "Sofá 3 puestos" } },
    ]);
    // The Product and its Reference Price.
    expect(api.storeReads().slice(readsBefore)).toEqual([2]);
  });

  test("a redaction a phone makes between two calls is in the second", async () => {
    const { api, call, martaOnA } = await agent();
    const sofa = await createProduct(api.ports, martaOnA, SOFA);
    if (!sofa.ok) throw new Error(sofa.error.kind);
    const laura = await recordCustomer(api.ports, martaOnA, {
      name: "Laura Gómez",
      phone: "300 123 4567",
      address: "",
      identityDocument: "CC 52.123.456",
      dataConsent: true,
    });
    if (!laura.ok) throw new Error(laura.error.kind);
    const layaway = await openLayaway(api.ports, martaOnA, {
      customerId: laura.customer.id,
      lines: [
        { productId: sofa.product.id, quantity: 1, heldPrice: 1_100_000 },
      ],
    });
    if (!layaway.ok) throw new Error(layaway.error.kind);
    const first = await call("reports_layaways", {});
    expect(first.body.report.layaways).toMatchObject([
      { customerName: "Laura Gómez" },
    ]);

    // A phone erases the Customer's personal data in place (ADR 0004).
    const recorded = await api.ports.events.byId(laura.customer.id);
    if (!recorded) throw new Error("No CustomerRecorded event.");
    await api.ports.events.redact(recorded.id, {
      ...(recorded.payload as object),
      details: null,
    });
    const readsBefore = api.storeReads().length;
    const second = await call("reports_layaways", {});

    expect(second.body.report.layaways).toMatchObject([{ customerName: null }]);
    expect(api.storeReads().slice(readsBefore)).toEqual([1]);
  });
});
