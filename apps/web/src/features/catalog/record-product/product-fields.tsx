import type { Category } from "@velkra/core/catalog";

import { attributeNames, type DetailsValues } from "./details-values";

const fieldLabel = "mt-[18px] mb-1.5 block text-[13px] font-semibold";
// A legend ignores margins, so it takes the same spacing as padding.
const legendLabel = "block pt-[18px] pb-1.5 text-[13px] font-semibold";
const inputClass =
  "min-h-[46px] w-full rounded-[10px] bg-surface px-3 text-[15px] shadow-[0_0_0_1px_var(--color-line)] outline-0";

const TEXT_FIELDS = [
  { name: "name", label: "Nombre", placeholder: "Ej.: Nevera Haceb 260 L" },
  { name: "brand", label: "Marca" },
  { name: "reference", label: "Referencia" },
  { name: "color", label: "Color" },
] as const;

/**
 * A Product's details: its Category, then the name, brand, reference, color,
 * and the attributes its Category suggests. Only the name is required.
 */
export function ProductFields({
  values,
  categories,
  choices,
  onChange,
}: {
  values: DetailsValues;
  categories: Category[];
  choices: Category[];
  onChange: (values: DetailsValues) => void;
}) {
  return (
    <>
      <fieldset>
        <legend className={legendLabel}>Categoría</legend>
        {choices.length === 0 ? (
          <p className="text-[13px] text-quiet">
            Aún no hay categorías. Un Administrador las crea.
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {choices.map((category) => (
              <button
                key={category.id}
                type="button"
                aria-pressed={values.categoryId === category.id}
                className="min-h-9 rounded-full bg-surface px-[13px] text-[13px] font-semibold shadow-[0_0_0_1px_var(--color-line)] aria-pressed:bg-brand aria-pressed:text-white aria-pressed:shadow-none"
                onClick={() =>
                  onChange({
                    ...values,
                    // Tapping the chosen Category again leaves the Product without one.
                    categoryId:
                      values.categoryId === category.id ? null : category.id,
                  })
                }
              >
                {category.name}
              </button>
            ))}
          </div>
        )}
      </fieldset>
      {TEXT_FIELDS.map((field) => (
        <label key={field.name} className="block">
          <span className={fieldLabel}>
            {field.label}
            {field.name === "name" ? null : (
              <span className="font-normal text-quiet"> (opcional)</span>
            )}
          </span>
          <input
            autoComplete="off"
            className={inputClass}
            placeholder={"placeholder" in field ? field.placeholder : undefined}
            value={values[field.name]}
            onChange={(event) =>
              onChange({ ...values, [field.name]: event.target.value })
            }
          />
        </label>
      ))}
      {attributeNames(values, categories).map((name) => (
        <label key={name} className="block">
          <span className={fieldLabel}>
            {name}
            <span className="font-normal text-quiet"> (opcional)</span>
          </span>
          <input
            autoComplete="off"
            className={inputClass}
            value={values.attributes[name] ?? ""}
            onChange={(event) =>
              onChange({
                ...values,
                attributes: {
                  ...values.attributes,
                  [name]: event.target.value,
                },
              })
            }
          />
        </label>
      ))}
    </>
  );
}
