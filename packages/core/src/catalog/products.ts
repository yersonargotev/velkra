/**
 * Products: the sellable models, each one appliance or furniture model in one
 * color and size. Any User creates, edits, and duplicates them and attaches
 * one photo; the Administrator alone sets their Reference Price and overrides
 * whether one is Serialized. Every change is a Business Event, so each Product
 * keeps its change history.
 */
import type { Actor, BusinessEvent, Ports } from "../events";
import { isPesos, type Pesos } from "../money";
import { isPhoto, storePhoto } from "../photos";
import { type Category, listCategories } from "./categories";
import {
  append,
  inDeviceTime,
  invalid,
  isObject,
  isOptionalText,
  provenance,
  sameName,
} from "./records";

const PRODUCT_CREATED = "ProductCreated";
const PRODUCT_EDITED = "ProductEdited";
const PRODUCT_PHOTO_CHANGED = "ProductPhotoChanged";
const PRODUCT_SERIALIZED_SET = "ProductSerializedSet";
const REFERENCE_PRICE_SET = "ReferencePriceSet";

/** One of the Category's attributes, as "Capacidad: 260 L". */
export type ProductAttribute = { name: string; value: string };

/** What describes a Product. Only the name is required. */
export type ProductDetails = {
  name: string;
  brand: string | null;
  reference: string | null;
  color: string | null;
  categoryId: string | null;
  /** Only the attributes with a value. */
  attributes: ProductAttribute[];
};

/** The details as typed; blank fields and attributes are left out. */
export type ProductDetailsInput = {
  name: string;
  brand: string;
  reference: string;
  color: string;
  categoryId: string | null;
  attributes: ProductAttribute[];
};

export type NewProductInput = ProductDetailsInput & {
  /** One photo, compressed on the Device, as a data URL. */
  photo: string | null;
  /** The Administrator's override of the Category's Serialized default. */
  serialized: boolean | null;
  /** Set by the Administrator alone. */
  referencePrice: number | null;
};

type Change = { id: string; by: string; at: Date };

export type ProductHistoryEntry = Change &
  (
    | { change: "created"; details: ProductDetails }
    | { change: "edited"; details: ProductDetails }
    | { change: "photoChanged"; photoId: string | null }
    | { change: "serializedSet"; serialized: boolean | null }
    | { change: "referencePriceSet"; price: Pesos }
  );

export type Product = {
  id: string;
  details: ProductDetails;
  /** Its Category as it is named now, active or not. */
  category: { id: string; name: string } | null;
  /** Its one photo, read with `readPhoto`. */
  photoId: string | null;
  /** Whether each unit is identified by its serial. */
  serialized: boolean;
  /** The Administrator's choice; null follows the Category. */
  serializedOverride: boolean | null;
  /** Null until the Administrator sets it: the Product is in her Review List. */
  referencePrice: Pesos | null;
  /** Every change, oldest first. */
  history: ProductHistoryEntry[];
};

type AdministratorOnly = { kind: "AdministratorOnly" };
type ProductNotFound = { kind: "ProductNotFound" };
type NothingChanged = { kind: "NothingChanged" };
type PriceError = { kind: "PriceNotPositivePesos" };
type PhotoError = { kind: "PhotoInvalid" };
/** A Category that does not exist, or that is no longer active. */
type DetailsError = { kind: "NameMissing" } | { kind: "CategoryUnavailable" };

export type CreateProductError =
  AdministratorOnly | DetailsError | PhotoError | PriceError;
export type EditProductError = DetailsError | ProductNotFound | NothingChanged;
export type ChangeProductPhotoError =
  PhotoError | ProductNotFound | NothingChanged;
export type SetProductSerializedError =
  AdministratorOnly | ProductNotFound | NothingChanged;
export type SetReferencePriceError =
  AdministratorOnly | PriceError | ProductNotFound | NothingChanged;

type ProductCreated = {
  details: ProductDetails;
  photoId: string | null;
  serialized: boolean | null;
};
type ProductEdited = { productId: string; details: ProductDetails };
type ProductPhotoChanged = { productId: string; photoId: string | null };
type ProductSerializedSet = { productId: string; serialized: boolean | null };
type ReferencePriceSet = { productId: string; price: Pesos };

/**
 * The details as typed, trimmed. The Category must be active, unless it is
 * the one the Product already has.
 */
function readDetails(
  input: ProductDetailsInput,
  categories: Category[],
  current?: string | null,
): { ok: true; details: ProductDetails } | { ok: false; error: DetailsError } {
  const name = input.name.trim();
  if (!name) return { ok: false, error: { kind: "NameMissing" } };
  const { categoryId } = input;
  if (
    categoryId !== null &&
    categoryId !== current &&
    !categories.some((c) => c.id === categoryId && c.active)
  )
    return { ok: false, error: { kind: "CategoryUnavailable" } };
  const attributes: ProductAttribute[] = [];
  for (const typed of input.attributes) {
    const attribute = { name: typed.name.trim(), value: typed.value.trim() };
    if (
      attribute.name &&
      attribute.value &&
      !attributes.some((kept) => sameName(kept.name, attribute.name))
    )
      attributes.push(attribute);
  }
  return {
    ok: true,
    details: {
      name,
      brand: input.brand.trim() || null,
      reference: input.reference.trim() || null,
      color: input.color.trim() || null,
      categoryId,
      attributes,
    },
  };
}

/**
 * Any User creates a Product, which starts as an Uncounted Product. Only the
 * Administrator gives it a Reference Price or overrides whether it is
 * Serialized; without a price it enters her Review List.
 */
export async function createProduct(
  ports: Ports,
  actor: Actor,
  input: NewProductInput,
): Promise<
  { ok: true; product: Product } | { ok: false; error: CreateProductError }
> {
  const categories = await listCategories(ports);
  const checked = readDetails(input, categories);
  if (!checked.ok) return checked;
  if (input.photo !== null && !isPhoto(input.photo))
    return { ok: false, error: { kind: "PhotoInvalid" } };
  const { referencePrice, serialized } = input;
  if (
    (referencePrice !== null || serialized !== null) &&
    actor.role !== "administrator"
  )
    return { ok: false, error: { kind: "AdministratorOnly" } };
  if (referencePrice !== null && !isPositivePesos(referencePrice))
    return { ok: false, error: { kind: "PriceNotPositivePesos" } };

  const photoId =
    input.photo === null ? null : await storePhoto(ports, actor, input.photo);
  const payload: ProductCreated = {
    details: checked.details,
    photoId,
    serialized,
  };
  const event = await append(ports, actor, PRODUCT_CREATED, payload);
  const product = newProduct(event, payload);
  if (referencePrice !== null) {
    const priced: ReferencePriceSet = {
      productId: product.id,
      price: referencePrice,
    };
    applyPrice(
      product,
      await append(ports, actor, REFERENCE_PRICE_SET, priced),
      priced,
    );
  }
  return { ok: true, product: withCategory(product, categories) };
}

/**
 * The input to create another Product like this one, as another color or
 * size: the same description, without its photo, its price, or the
 * Administrator's Serialized override.
 */
export function duplicateInput(product: Product): NewProductInput {
  return {
    ...detailsInput(product),
    photo: null,
    serialized: null,
    referencePrice: null,
  };
}

/** A Product's details as the fields that edit them hold them. */
export function detailsInput({ details }: Product): ProductDetailsInput {
  return {
    name: details.name,
    brand: details.brand ?? "",
    reference: details.reference ?? "",
    color: details.color ?? "",
    categoryId: details.categoryId,
    attributes: details.attributes.map(({ name, value }) => ({ name, value })),
  };
}

/** Any User corrects a Product's details; the earlier ones stay in the history. */
export async function editProduct(
  ports: Ports,
  actor: Actor,
  input: ProductDetailsInput & { productId: string },
): Promise<{ ok: true } | { ok: false; error: EditProductError }> {
  const [products, categories] = await Promise.all([
    knownProducts(ports),
    listCategories(ports),
  ]);
  const product = products.get(input.productId);
  if (!product) return { ok: false, error: { kind: "ProductNotFound" } };
  const checked = readDetails(input, categories, product.details.categoryId);
  if (!checked.ok) return checked;
  if (JSON.stringify(checked.details) === JSON.stringify(product.details))
    return { ok: false, error: { kind: "NothingChanged" } };

  const payload: ProductEdited = {
    productId: product.id,
    details: checked.details,
  };
  await append(ports, actor, PRODUCT_EDITED, payload);
  return { ok: true };
}

/** Any User replaces a Product's one photo, or removes it with null. */
export async function changeProductPhoto(
  ports: Ports,
  actor: Actor,
  input: { productId: string; photo: string | null },
): Promise<{ ok: true } | { ok: false; error: ChangeProductPhotoError }> {
  const product = (await knownProducts(ports)).get(input.productId);
  if (!product) return { ok: false, error: { kind: "ProductNotFound" } };
  if (input.photo !== null && !isPhoto(input.photo))
    return { ok: false, error: { kind: "PhotoInvalid" } };
  if (input.photo === null && product.photoId === null)
    return { ok: false, error: { kind: "NothingChanged" } };

  const photoId =
    input.photo === null ? null : await storePhoto(ports, actor, input.photo);
  const payload: ProductPhotoChanged = { productId: product.id, photoId };
  await append(ports, actor, PRODUCT_PHOTO_CHANGED, payload);
  return { ok: true };
}

/**
 * The Administrator decides whether one Product is Serialized, whatever its
 * Category says; null makes it follow its Category again.
 */
export async function setProductSerialized(
  ports: Ports,
  actor: Actor,
  input: { productId: string; serialized: boolean | null },
): Promise<{ ok: true } | { ok: false; error: SetProductSerializedError }> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const product = (await knownProducts(ports)).get(input.productId);
  if (!product) return { ok: false, error: { kind: "ProductNotFound" } };
  if (product.serializedOverride === input.serialized)
    return { ok: false, error: { kind: "NothingChanged" } };

  const payload: ProductSerializedSet = {
    productId: product.id,
    serialized: input.serialized,
  };
  await append(ports, actor, PRODUCT_SERIALIZED_SET, payload);
  return { ok: true };
}

/** The Administrator sets or changes a Product's Reference Price. */
export async function setReferencePrice(
  ports: Ports,
  actor: Actor,
  input: { productId: string; price: number },
): Promise<{ ok: true } | { ok: false; error: SetReferencePriceError }> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const { price } = input;
  if (!isPositivePesos(price))
    return { ok: false, error: { kind: "PriceNotPositivePesos" } };
  const product = (await knownProducts(ports)).get(input.productId);
  if (!product) return { ok: false, error: { kind: "ProductNotFound" } };
  if (product.referencePrice === price)
    return { ok: false, error: { kind: "NothingChanged" } };

  const payload: ReferencePriceSet = { productId: product.id, price };
  await append(ports, actor, REFERENCE_PRICE_SET, payload);
  return { ok: true };
}

/** Every Product, by name. */
export async function listProducts({
  events,
}: Pick<Ports, "events">): Promise<Product[]> {
  const [products, categories] = await Promise.all([
    knownProducts({ events }),
    listCategories({ events }),
  ]);
  return [...products.values()]
    .map((product) => withCategory(product, categories))
    .toSorted((a, b) => a.details.name.localeCompare(b.details.name, "es"));
}

/**
 * A unit's serial as kept: trimmed and in capitals, so "lg300-4412 " is
 * "LG300-4412". A blank serial is a pending one.
 */
export function serialOf(typed: string) {
  return typed.trim().toUpperCase();
}

function isPositivePesos(value: number): value is Pesos {
  return isPesos(value) && value > 0;
}

/** The Product as its events made it, before its Category is looked up. */
function newProduct(event: BusinessEvent, payload: ProductCreated): Product {
  return {
    id: event.id,
    details: payload.details,
    category: null,
    photoId: payload.photoId,
    serialized: false,
    serializedOverride: payload.serialized,
    referencePrice: null,
    history: [
      { change: "created", ...provenance(event), details: payload.details },
    ],
  };
}

function applyPrice(
  product: Product,
  event: BusinessEvent,
  { price }: ReferencePriceSet,
) {
  product.referencePrice = price;
  product.history.push({
    change: "referencePriceSet",
    ...provenance(event),
    price,
  });
}

/** Names its Category, and settles whether it is Serialized. */
function withCategory(product: Product, categories: Category[]): Product {
  const category = categories.find(
    (candidate) => candidate.id === product.details.categoryId,
  );
  return {
    ...product,
    category: category ? { id: category.id, name: category.name } : null,
    serialized:
      product.serializedOverride ?? category?.serializedByDefault ?? false,
  };
}

async function knownProducts({ events }: Pick<Ports, "events">) {
  const [created, ...changes] = await Promise.all([
    events.ofType(PRODUCT_CREATED),
    events.ofType(PRODUCT_EDITED),
    events.ofType(PRODUCT_PHOTO_CHANGED),
    events.ofType(PRODUCT_SERIALIZED_SET),
    events.ofType(REFERENCE_PRICE_SET),
  ]);
  const products = new Map<string, Product>();
  for (const event of created)
    products.set(event.id, newProduct(event, productCreated(event)));
  // Applied after every creation, so clock skew between Devices cannot put a
  // change before its Product. Each kind of change wins by Device time.
  for (const event of changes.flat().toSorted(inDeviceTime)) {
    const product = products.get(productIdOf(event));
    if (!product) continue;
    const { payload } = event;
    if (event.type === PRODUCT_EDITED) {
      const details = readStoredDetails(
        event,
        isObject(payload) ? payload.details : null,
      );
      product.details = details;
      product.history.push({ change: "edited", ...provenance(event), details });
    } else if (event.type === PRODUCT_PHOTO_CHANGED) {
      const photoId = isObject(payload) ? payload.photoId : undefined;
      if (!isOptionalText(photoId)) return invalid(event);
      product.photoId = photoId;
      product.history.push({
        change: "photoChanged",
        ...provenance(event),
        photoId,
      });
    } else if (event.type === PRODUCT_SERIALIZED_SET) {
      const serialized = isObject(payload) ? payload.serialized : undefined;
      if (serialized !== null && typeof serialized !== "boolean")
        return invalid(event);
      product.serializedOverride = serialized;
      product.history.push({
        change: "serializedSet",
        ...provenance(event),
        serialized,
      });
    } else {
      const price = isObject(payload) ? payload.price : undefined;
      if (!isPesos(price)) return invalid(event);
      applyPrice(product, event, { productId: product.id, price });
    }
  }
  return products;
}

function isAttribute(value: unknown): value is ProductAttribute {
  return (
    isObject(value) &&
    typeof value.name === "string" &&
    typeof value.value === "string"
  );
}

// Payloads arrive through sync from other Devices, so they are checked.
function readStoredDetails(
  event: BusinessEvent,
  value: unknown,
): ProductDetails {
  if (
    isObject(value) &&
    typeof value.name === "string" &&
    isOptionalText(value.brand) &&
    isOptionalText(value.reference) &&
    isOptionalText(value.color) &&
    isOptionalText(value.categoryId) &&
    Array.isArray(value.attributes) &&
    value.attributes.every(isAttribute)
  )
    return {
      name: value.name,
      brand: value.brand,
      reference: value.reference,
      color: value.color,
      categoryId: value.categoryId,
      attributes: value.attributes,
    };
  return invalid(event);
}

function productCreated(event: BusinessEvent): ProductCreated {
  const { payload } = event;
  if (
    isObject(payload) &&
    isOptionalText(payload.photoId) &&
    (payload.serialized === null || typeof payload.serialized === "boolean")
  )
    return {
      details: readStoredDetails(event, payload.details),
      photoId: payload.photoId,
      serialized: payload.serialized,
    };
  return invalid(event);
}

function productIdOf(event: BusinessEvent) {
  const { payload } = event;
  return isObject(payload) && typeof payload.productId === "string"
    ? payload.productId
    : invalid(event);
}
