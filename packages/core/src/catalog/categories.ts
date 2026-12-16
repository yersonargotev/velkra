/**
 * Categories: the Store-managed groupings of Products. Each suggests the
 * attributes its Products record beyond brand, reference, and color, and
 * whether they are Serialized by default. The Administrator creates, edits,
 * and deactivates them; each change is a Business Event, so every Category
 * keeps its change history.
 */
import type { Actor, BusinessEvent, Ports } from "../events";
import {
  append,
  inDeviceTime,
  invalid,
  isObject,
  provenance,
  sameName,
} from "./records";

const CATEGORY_CREATED = "CategoryCreated";
const CATEGORY_EDITED = "CategoryEdited";
const CATEGORY_DEACTIVATED = "CategoryDeactivated";

export type CategoryDetails = {
  name: string;
  /** The attributes its Products are asked for, as "Capacidad" or "Tamaño". */
  attributes: string[];
  /** Whether its Products are Serialized unless a Product says otherwise. */
  serializedByDefault: boolean;
};

export type CategoryChange =
  | {
      id: string;
      change: "created" | "edited";
      by: string;
      at: Date;
      details: CategoryDetails;
    }
  | { id: string; change: "deactivated"; by: string; at: Date };

export type Category = CategoryDetails & {
  id: string;
  /** A deactivated Category is no longer offered; its Products keep it. */
  active: boolean;
  /** Every change, oldest first. */
  history: CategoryChange[];
};

type AdministratorOnly = { kind: "AdministratorOnly" };
type DetailsError = { kind: "NameMissing" } | { kind: "NameTaken" };
type NotActive = { kind: "CategoryNotFound" } | { kind: "CategoryInactive" };

export type CreateCategoryError = AdministratorOnly | DetailsError;
export type EditCategoryError =
  AdministratorOnly | NotActive | DetailsError | { kind: "NothingChanged" };
export type DeactivateCategoryError = AdministratorOnly | NotActive;

type CategoryEdited = CategoryDetails & { categoryId: string };

/**
 * The details as typed, trimmed: blank attributes and repeated ones, ignoring
 * case and accents, are left out. The name must be one no other active
 * Category has.
 */
function readDetails(
  input: CategoryDetails,
  categories: Category[],
  except?: string,
): { ok: true; details: CategoryDetails } | { ok: false; error: DetailsError } {
  const name = input.name.trim();
  if (!name) return { ok: false, error: { kind: "NameMissing" } };
  if (
    categories.some(
      (category) =>
        category.active &&
        category.id !== except &&
        sameName(category.name, name),
    )
  )
    return { ok: false, error: { kind: "NameTaken" } };
  const attributes: string[] = [];
  for (const attribute of input.attributes.map((typed) => typed.trim()))
    if (attribute && !attributes.some((kept) => sameName(kept, attribute)))
      attributes.push(attribute);
  return {
    ok: true,
    details: {
      name,
      attributes,
      serializedByDefault: input.serializedByDefault,
    },
  };
}

/** The Administrator creates a Category, active. */
export async function createCategory(
  ports: Ports,
  actor: Actor,
  input: CategoryDetails,
): Promise<
  { ok: true; category: Category } | { ok: false; error: CreateCategoryError }
> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const checked = readDetails(input, await listCategories(ports));
  if (!checked.ok) return checked;

  const event = await append(ports, actor, CATEGORY_CREATED, checked.details);
  return { ok: true, category: newCategory(event, checked.details) };
}

/** The Administrator changes an active Category's name, attributes, or Serialized default. */
export async function editCategory(
  ports: Ports,
  actor: Actor,
  input: CategoryDetails & { categoryId: string },
): Promise<{ ok: true } | { ok: false; error: EditCategoryError }> {
  const found = await activeCategory(ports, actor, input.categoryId);
  if (!found.ok) return found;
  const checked = readDetails(input, found.categories, input.categoryId);
  if (!checked.ok) return checked;
  if (sameDetails(checked.details, found.category))
    return { ok: false, error: { kind: "NothingChanged" } };

  const payload: CategoryEdited = {
    categoryId: input.categoryId,
    ...checked.details,
  };
  await append(ports, actor, CATEGORY_EDITED, payload);
  return { ok: true };
}

/** The Administrator deactivates a Category for good; its Products keep it. */
export async function deactivateCategory(
  ports: Ports,
  actor: Actor,
  input: { categoryId: string },
): Promise<{ ok: true } | { ok: false; error: DeactivateCategoryError }> {
  const found = await activeCategory(ports, actor, input.categoryId);
  if (!found.ok) return found;

  await append(ports, actor, CATEGORY_DEACTIVATED, {
    categoryId: input.categoryId,
  });
  return { ok: true };
}

/** Every Category, active or not, by name. */
export async function listCategories({
  events,
}: Pick<Ports, "events">): Promise<Category[]> {
  const [created, edited, deactivated] = await Promise.all([
    events.ofType(CATEGORY_CREATED),
    events.ofType(CATEGORY_EDITED),
    events.ofType(CATEGORY_DEACTIVATED),
  ]);
  const categories = new Map<string, Category>();
  for (const event of created)
    categories.set(event.id, newCategory(event, categoryDetails(event)));
  // Applied after every creation, so clock skew between Devices cannot put a
  // change before its Category. The latest edit in Device time wins.
  for (const event of [...edited, ...deactivated].toSorted(inDeviceTime)) {
    const category = categories.get(categoryIdOf(event));
    if (!category) continue;
    if (event.type === CATEGORY_EDITED) {
      const details = categoryDetails(event);
      Object.assign(category, details);
      category.history.push({
        change: "edited",
        ...provenance(event),
        details,
      });
    } else {
      category.active = false;
      category.history.push({ change: "deactivated", ...provenance(event) });
    }
  }
  return [...categories.values()].toSorted((a, b) =>
    a.name.localeCompare(b.name, "es"),
  );
}

async function activeCategory(
  ports: Ports,
  actor: Actor,
  categoryId: string,
): Promise<
  | { ok: true; category: Category; categories: Category[] }
  | { ok: false; error: AdministratorOnly | NotActive }
> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const categories = await listCategories(ports);
  const category = categories.find((candidate) => candidate.id === categoryId);
  if (!category) return { ok: false, error: { kind: "CategoryNotFound" } };
  if (!category.active)
    return { ok: false, error: { kind: "CategoryInactive" } };
  return { ok: true, category, categories };
}

function newCategory(event: BusinessEvent, details: CategoryDetails): Category {
  return {
    id: event.id,
    ...details,
    attributes: [...details.attributes],
    active: true,
    history: [{ change: "created", ...provenance(event), details }],
  };
}

function sameDetails(a: CategoryDetails, b: CategoryDetails) {
  return (
    a.name === b.name &&
    a.serializedByDefault === b.serializedByDefault &&
    a.attributes.length === b.attributes.length &&
    a.attributes.every((attribute, i) => attribute === b.attributes[i])
  );
}

function categoryDetails(event: BusinessEvent): CategoryDetails {
  const { payload } = event;
  if (
    isObject(payload) &&
    typeof payload.name === "string" &&
    Array.isArray(payload.attributes) &&
    payload.attributes.every((a) => typeof a === "string") &&
    typeof payload.serializedByDefault === "boolean"
  )
    return {
      name: payload.name,
      attributes: payload.attributes,
      serializedByDefault: payload.serializedByDefault,
    };
  return invalid(event);
}

function categoryIdOf(event: BusinessEvent) {
  const { payload } = event;
  return isObject(payload) && typeof payload.categoryId === "string"
    ? payload.categoryId
    : invalid(event);
}
