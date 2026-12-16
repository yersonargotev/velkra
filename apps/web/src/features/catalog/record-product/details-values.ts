import { useLiveQuery } from "@tanstack/react-db";

import type { Category, ProductDetailsInput } from "@velkra/core/catalog";

import { categoriesCollection } from "../../../adapters/categories-collection";

/** What the details fields hold: each attribute's value by its name. */
export type DetailsValues = Omit<ProductDetailsInput, "attributes"> & {
  attributes: Record<string, string>;
};

/** The command's details for what the fields hold, in the order they are shown. */
export function toDetailsInput(
  values: DetailsValues,
  categories: Category[],
): ProductDetailsInput {
  return {
    ...values,
    attributes: attributeNames(values, categories).map((name) => ({
      name,
      value: values.attributes[name] ?? "",
    })),
  };
}

/** The fields for a Product's details, as typed. */
export function toDetailsValues(details: ProductDetailsInput): DetailsValues {
  return {
    ...details,
    attributes: Object.fromEntries(
      details.attributes.map((attribute) => [attribute.name, attribute.value]),
    ),
  };
}

/** Its Category's attributes, then any other the Product already records. */
export function attributeNames(values: DetailsValues, categories: Category[]) {
  const category = categories.find(({ id }) => id === values.categoryId);
  const names = [...(category?.attributes ?? [])];
  for (const [name, value] of Object.entries(values.attributes))
    if (value && !names.includes(name)) names.push(name);
  return names;
}

/** The Categories a Product can be put in: the active ones, and the one it has. */
export function useCategoryChoices(current: string | null) {
  const { data: categories, isReady } = useLiveQuery((q) =>
    q.from({ category: categoriesCollection }),
  );
  const sorted = categories.toSorted((a, b) =>
    a.name.localeCompare(b.name, "es"),
  );
  return {
    categories: sorted,
    choices: sorted.filter(({ active, id }) => active || id === current),
    isReady,
  };
}
