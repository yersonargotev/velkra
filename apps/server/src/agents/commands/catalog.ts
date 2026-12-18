import { z } from "zod";

import {
  createCategory,
  createProduct,
  deactivateCategory,
  detailsInput,
  editCategory,
  editProduct,
  listCategories,
  listProducts,
  productSearch,
  setProductSerialized,
  setReferencePrice,
} from "@velkra/core/catalog";
import { listSales } from "@velkra/core/sales";
import { listStock, serialsByProduct } from "@velkra/core/stock";

import {
  defineWrite,
  listed,
  noInput,
  read,
  write,
  WRITE_NOTE,
  writeEach,
} from "./command";

const productId = z.string().describe("The Product's id.");
const categoryId = z.string().describe("The Category's id.");

/** A Product's details as an agent gives them; a field left out is blank when creating, unchanged when editing. */
const productDetails = {
  name: z.string().describe("Its name, as the phone shows it."),
  brand: z.string().nullable().describe("Its brand; null or blank for none."),
  reference: z
    .string()
    .nullable()
    .describe("The maker's reference; null or blank for none."),
  color: z.string().nullable().describe("Its color; null or blank for none."),
  categoryId: z
    .string()
    .nullable()
    .describe("The id of an active Category; null for none."),
  attributes: z
    .array(z.strictObject({ name: z.string(), value: z.string() }))
    .describe(
      "Values of its Category's attributes, as { name: 'Capacidad', value: '260 L' }; blank ones are left out.",
    ),
};

/** A Category's details as an agent gives them. */
const categoryDetails = {
  name: z.string().describe("Its name, which no other active Category has."),
  attributes: z
    .array(z.string())
    .describe("The attributes its Products are asked for, as 'Capacidad'."),
  serializedByDefault: z
    .boolean()
    .describe("Whether its Products are Serialized unless one says otherwise."),
};

/** Optional text as core's fields hold it: blank for none. */
const text = (value: string | null | undefined, current: string) =>
  value === undefined ? current : (value ?? "");

const CREATE_PRODUCT = defineWrite({
  domain: "catalog",
  does: "create_product",
  title: "Create a Product",
  description: `Creates a Product, which starts as an Uncounted Product. Without a Reference Price it enters the Review List. Its id is the id of the ProductCreated event it answers.${WRITE_NOTE}`,
  input: z.strictObject({
    name: productDetails.name,
    brand: productDetails.brand.default(null),
    reference: productDetails.reference.default(null),
    color: productDetails.color.default(null),
    categoryId: productDetails.categoryId.default(null),
    attributes: productDetails.attributes.default([]),
    serialized: z
      .boolean()
      .nullable()
      .default(null)
      .describe(
        "Whether each unit is identified by its serial; null follows its Category.",
      ),
    referencePrice: z
      .number()
      .nullable()
      .default(null)
      .describe("Its Reference Price in whole pesos; null for none yet."),
  }),
  run: ({ ports, actor }, input) =>
    createProduct(ports, actor, {
      ...input,
      brand: text(input.brand, ""),
      reference: text(input.reference, ""),
      color: text(input.color, ""),
      photo: null,
    }),
});

const EDIT_PRODUCT = defineWrite({
  domain: "catalog",
  does: "edit_product",
  title: "Edit a Product",
  description: `Changes a Product's details: the fields given replace its own, and the rest stay. The earlier details stay in its history.${WRITE_NOTE}`,
  input: z.strictObject({
    productId,
    name: productDetails.name.optional(),
    brand: productDetails.brand.optional(),
    reference: productDetails.reference.optional(),
    color: productDetails.color.optional(),
    categoryId: productDetails.categoryId.optional(),
    attributes: productDetails.attributes.optional(),
  }),
  async run({ ports, actor }, input) {
    const product = (await listProducts(ports)).find(
      ({ id }) => id === input.productId,
    );
    if (!product) return { ok: false, error: { kind: "ProductNotFound" } };
    const current = detailsInput(product);
    return editProduct(ports, actor, {
      productId: product.id,
      name: input.name ?? current.name,
      brand: text(input.brand, current.brand),
      reference: text(input.reference, current.reference),
      color: text(input.color, current.color),
      categoryId:
        input.categoryId === undefined ? current.categoryId : input.categoryId,
      attributes: input.attributes ?? current.attributes,
    });
  },
});

const SET_REFERENCE_PRICE = defineWrite({
  domain: "catalog",
  does: "set_reference_price",
  title: "Set a Reference Price",
  description: `Sets or changes a Product's Reference Price, in whole pesos.${WRITE_NOTE}`,
  input: z.strictObject({
    productId,
    price: z.number().describe("The Reference Price in whole pesos."),
  }),
  run: ({ ports, actor }, input) => setReferencePrice(ports, actor, input),
});

const WRITES = [
  write(CREATE_PRODUCT),
  writeEach(CREATE_PRODUCT, {
    does: "create_products",
    title: "Create Products",
    description:
      "Creates a list of Products, as from a Supplier's price sheet, each as catalog_create_product does.",
  }),
  write(EDIT_PRODUCT),
  writeEach(EDIT_PRODUCT, {
    does: "edit_products",
    title: "Edit Products",
    description:
      "Changes the details of a list of Products, each as catalog_edit_product does.",
  }),
  write(SET_REFERENCE_PRICE),
  writeEach(SET_REFERENCE_PRICE, {
    does: "set_reference_prices",
    title: "Set Reference Prices",
    description:
      "Sets or changes the Reference Prices of a list of Products, as when repricing a Category, each as catalog_set_reference_price does.",
  }),
  write({
    domain: "catalog",
    does: "set_product_serialized",
    title: "Mark a Product Serialized",
    description: `Decides whether one Product is Serialized, whatever its Category says; null makes it follow its Category again.${WRITE_NOTE}`,
    input: z.strictObject({
      productId,
      serialized: z
        .boolean()
        .nullable()
        .describe("Serialized or not; null follows its Category."),
    }),
    run: ({ ports, actor }, input) => setProductSerialized(ports, actor, input),
  }),
  write({
    domain: "catalog",
    does: "create_category",
    title: "Create a Category",
    description: `Creates an active Category. Its id is the id of the CategoryCreated event it answers.${WRITE_NOTE}`,
    input: z.strictObject({
      name: categoryDetails.name,
      attributes: categoryDetails.attributes.default([]),
      serializedByDefault: categoryDetails.serializedByDefault.default(false),
    }),
    run: ({ ports, actor }, input) => createCategory(ports, actor, input),
  }),
  write({
    domain: "catalog",
    does: "edit_category",
    title: "Edit a Category",
    description: `Changes an active Category: the fields given replace its own, and the rest stay.${WRITE_NOTE}`,
    input: z.strictObject({
      categoryId,
      name: categoryDetails.name.optional(),
      attributes: categoryDetails.attributes.optional(),
      serializedByDefault: categoryDetails.serializedByDefault.optional(),
    }),
    async run({ ports, actor }, input) {
      const category = (await listCategories(ports)).find(
        ({ id }) => id === input.categoryId,
      );
      if (!category) return { ok: false, error: { kind: "CategoryNotFound" } };
      return editCategory(ports, actor, {
        categoryId: category.id,
        name: input.name ?? category.name,
        attributes: input.attributes ?? category.attributes,
        serializedByDefault:
          input.serializedByDefault ?? category.serializedByDefault,
      });
    },
  }),
  write({
    domain: "catalog",
    does: "deactivate_category",
    title: "Deactivate a Category",
    description: `Deactivates a Category for good: it is no longer offered, and its Products keep it.${WRITE_NOTE}`,
    destructive: true,
    input: z.strictObject({ categoryId }),
    run: ({ ports, actor }, input) => deactivateCategory(ports, actor, input),
  }),
];

export const CATALOG = [
  read({
    domain: "catalog",
    does: "list_products",
    title: "Products",
    description:
      "Searches the Products as the phone's search box does: every word of the query appears, whole or in part, in a Product's name, brand, reference, color, Category, or the serial of one of its units. A blank query lists them all, by name. Answers the first `limit` found and how many were found in all.",
    input: z.strictObject({
      query: z
        .string()
        .default("")
        .describe("The words to find; blank finds every Product."),
      limit: z
        .int()
        .min(1)
        .max(500)
        .default(50)
        .describe("The most Products to answer."),
    }),
    async run({ ports }, { query, limit }) {
      const [products, stock, sales] = await Promise.all([
        listProducts(ports),
        listStock(ports),
        listSales(ports),
      ]);
      const found = productSearch(
        products,
        serialsByProduct(stock, sales),
      )(query);
      return {
        ok: true,
        value: { products: found.slice(0, limit), found: found.length },
      };
    },
  }),
  read({
    domain: "catalog",
    does: "list_categories",
    title: "Categories",
    description:
      "Every Category, active or not, with its attributes and whether its Products are Serialized by default.",
    input: noInput,
    run: async ({ ports }) => listed("categories", await listCategories(ports)),
  }),
  ...WRITES,
];
