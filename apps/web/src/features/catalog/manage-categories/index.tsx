import { useLiveQuery } from "@tanstack/react-db";
import { useForm } from "@tanstack/react-form";
import { useState } from "react";

import {
  type Category,
  type CategoryChange,
  type CategoryDetails,
  createCategory,
  type CreateCategoryError,
  deactivateCategory,
  type DeactivateCategoryError,
  editCategory,
  type EditCategoryError,
} from "@velkra/core/catalog";
import { Icon } from "@velkra/ui/components/icon";
import { formatBogotaDateTime } from "@velkra/ui/lib/format";

import { categoriesCollection } from "../../../adapters/categories-collection";
import { devicePorts } from "../../../adapters/device-ports";
import { currentActor } from "../../../adapters/session";
import { useUserName } from "../../../adapters/users-collection";

const MESSAGES: Record<
  | CreateCategoryError["kind"]
  | EditCategoryError["kind"]
  | DeactivateCategoryError["kind"],
  string
> = {
  AdministratorOnly: "Solo un Administrador puede hacerlo.",
  NameMissing: "Falta el nombre.",
  NameTaken: "Ya hay una categoría activa con ese nombre.",
  CategoryNotFound: "Esa categoría no existe en este teléfono.",
  CategoryInactive: "Esa categoría ya está desactivada.",
  NothingChanged: "No cambiaste ningún dato.",
};

const alertClass =
  "rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad";
const inputClass =
  "min-h-[46px] w-full rounded-[10px] bg-surface px-3 text-[15px] shadow-[0_0_0_1px_var(--color-line)] outline-0";
const fieldLabel = "mt-3 mb-1.5 block text-[13px] font-semibold";
const pillClass = "min-h-9 rounded-full px-[13px] text-[13px] font-semibold";

/** What the Category fields hold: the attributes as typed, separated by commas. */
type Values = {
  name: string;
  attributes: string;
  serializedByDefault: boolean;
};

function toDetails(values: Values): CategoryDetails {
  return { ...values, attributes: values.attributes.split(",") };
}

function serializedLabel(serialized: boolean) {
  return serialized ? "Serializados por defecto" : "Por cantidad por defecto";
}

/**
 * The Administrator's Categories of Products: she creates them with their
 * suggested attributes and whether their Products are Serialized by default,
 * edits and deactivates them, and each keeps its change history.
 */
export function ManageCategories({ onBack }: { onBack: () => void }) {
  const { data: categories, isReady } = useLiveQuery((q) =>
    q.from({ category: categoriesCollection }),
  );
  const sorted = categories.toSorted((a, b) =>
    a.name.localeCompare(b.name, "es"),
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [open, setOpen] = useState<{
    id: string;
    action: "edit" | "deactivate";
  } | null>(null);

  return (
    <div className="flex min-h-svh flex-col">
      <header className="grid grid-cols-[44px_1fr_44px] items-center px-2 pt-0.5 pb-2">
        <button
          type="button"
          aria-label="Volver"
          className="inline-flex size-11 items-center justify-center rounded-xl text-ink"
          onClick={onBack}
        >
          <Icon name="back" />
        </button>
        <div className="text-center">
          <h1 className="text-base font-bold">Categorías</h1>
          <p className="text-xs text-quiet">Agrupan los productos</p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-8 px-4 pt-1 pb-8">
        {notice ? (
          <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
            {notice}
          </output>
        ) : null}

        <section aria-labelledby="categories-title">
          <h2
            id="categories-title"
            className="mb-2 text-[13px] font-semibold text-quiet"
          >
            Categorías de productos
          </h2>
          {isReady && sorted.length === 0 ? (
            <p className="px-3 py-4 text-center text-[13px] text-quiet">
              Aún no hay categorías.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {sorted.map((category) => (
                <li
                  key={category.id}
                  className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
                >
                  <div className="flex items-start gap-2">
                    <span className="min-w-0 flex-1">
                      <strong className="block truncate text-sm">
                        {category.name}
                      </strong>
                      <span className="block text-xs text-quiet">
                        {category.active ? "Activa" : "Inactiva"} ·{" "}
                        {serializedLabel(category.serializedByDefault)}
                      </span>
                      <span className="block text-xs text-quiet">
                        {category.attributes.length > 0
                          ? `Atributos: ${category.attributes.join(", ")}`
                          : "Sin atributos sugeridos"}
                      </span>
                    </span>
                    {category.active && open?.id !== category.id ? (
                      <span className="flex flex-none flex-col gap-1.5">
                        <button
                          type="button"
                          aria-label={`Editar ${category.name}`}
                          className={`${pillClass} bg-sunk`}
                          onClick={() => {
                            setOpen({ id: category.id, action: "edit" });
                            setNotice(null);
                          }}
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          aria-label={`Desactivar ${category.name}`}
                          className={`${pillClass} bg-bad-soft text-bad`}
                          onClick={() => {
                            setOpen({ id: category.id, action: "deactivate" });
                            setNotice(null);
                          }}
                        >
                          Desactivar
                        </button>
                      </span>
                    ) : null}
                  </div>
                  {open?.id === category.id && open.action === "edit" ? (
                    <EditCategory
                      category={category}
                      onDone={(name) => {
                        setOpen(null);
                        if (name) setNotice(`Categoría guardada · ${name}`);
                      }}
                    />
                  ) : null}
                  {open?.id === category.id && open.action === "deactivate" ? (
                    <Deactivate
                      category={category}
                      onDone={(deactivated) => {
                        setOpen(null);
                        if (deactivated)
                          setNotice(`Categoría desactivada · ${category.name}`);
                      }}
                    />
                  ) : null}
                  <History category={category} />
                </li>
              ))}
            </ul>
          )}
        </section>

        <CreateCategory
          onCreated={(name) => setNotice(`Categoría creada · ${name}`)}
        />
      </div>
    </div>
  );
}

/** The name, the suggested attributes, and whether its Products are Serialized by default. */
function CategoryFields({
  values,
  onChange,
}: {
  values: Values;
  onChange: (values: Values) => void;
}) {
  return (
    <>
      <label className="block">
        <span className={fieldLabel}>Nombre</span>
        <input
          autoComplete="off"
          className={inputClass}
          value={values.name}
          onChange={(event) =>
            onChange({ ...values, name: event.target.value })
          }
        />
      </label>
      <label className="block">
        <span className={fieldLabel}>
          Atributos sugeridos
          <span className="font-normal text-quiet"> (separados por comas)</span>
        </span>
        <input
          autoComplete="off"
          placeholder="Ej.: Capacidad, Tipo"
          className={inputClass}
          value={values.attributes}
          onChange={(event) =>
            onChange({ ...values, attributes: event.target.value })
          }
        />
      </label>
      <label className="mt-3 flex items-center gap-3">
        <input
          type="checkbox"
          className="size-5 flex-none accent-brand"
          checked={values.serializedByDefault}
          onChange={(event) =>
            onChange({ ...values, serializedByDefault: event.target.checked })
          }
        />
        <span className="text-[14px] font-semibold">
          Serializados por defecto
          <span className="block text-xs font-normal text-quiet">
            Cada unidad lleva su serial, salvo que un producto diga otra cosa
          </span>
        </span>
      </label>
    </>
  );
}

function CreateCategory({ onCreated }: { onCreated: (name: string) => void }) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: { name: "", attributes: "", serializedByDefault: false },
    onSubmit: async ({ value, formApi }) => {
      setError(null);
      const result = await createCategory(
        devicePorts,
        currentActor(),
        toDetails(value),
      );
      if (!result.ok) {
        setError(MESSAGES[result.error.kind]);
        return;
      }
      formApi.reset();
      onCreated(result.category.name);
    },
  });

  return (
    <form
      aria-labelledby="new-category-title"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <h2
        id="new-category-title"
        className="text-[13px] font-semibold text-quiet"
      >
        Nueva categoría
      </h2>
      <form.Subscribe selector={(state) => state.values}>
        {(values) => (
          <CategoryFields
            values={values}
            onChange={(next) => {
              form.setFieldValue("name", next.name);
              form.setFieldValue("attributes", next.attributes);
              form.setFieldValue(
                "serializedByDefault",
                next.serializedByDefault,
              );
              setError(null);
            }}
          />
        )}
      </form.Subscribe>
      {error ? (
        <p role="alert" className={`mt-3 ${alertClass}`}>
          {error}
        </p>
      ) : null}
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(isSubmitting) => (
          <button
            type="submit"
            disabled={isSubmitting}
            className="mt-4 min-h-12 w-full rounded-xl bg-brand text-[15px] font-semibold text-white disabled:opacity-45"
          >
            Crear categoría
          </button>
        )}
      </form.Subscribe>
    </form>
  );
}

function EditCategory({
  category,
  onDone,
}: {
  category: Category;
  /** The saved name, or null when cancelled. */
  onDone: (name: string | null) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: {
      name: category.name,
      attributes: category.attributes.join(", "),
      serializedByDefault: category.serializedByDefault,
    },
    onSubmit: async ({ value }) => {
      setError(null);
      const result = await editCategory(devicePorts, currentActor(), {
        categoryId: category.id,
        ...toDetails(value),
      });
      if (result.ok) onDone(value.name.trim());
      else setError(MESSAGES[result.error.kind]);
    },
  });

  return (
    <form
      aria-label={`Editar ${category.name}`}
      className="mt-2"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <form.Subscribe selector={(state) => state.values}>
        {(values) => (
          <CategoryFields
            values={values}
            onChange={(next) => {
              form.setFieldValue("name", next.name);
              form.setFieldValue("attributes", next.attributes);
              form.setFieldValue(
                "serializedByDefault",
                next.serializedByDefault,
              );
              setError(null);
            }}
          />
        )}
      </form.Subscribe>
      {error ? (
        <p role="alert" className={`mt-3 ${alertClass}`}>
          {error}
        </p>
      ) : null}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          className="min-h-11 rounded-xl bg-sunk text-[14px] font-semibold"
          onClick={() => onDone(null)}
        >
          Cancelar
        </button>
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-11 rounded-xl bg-brand text-[14px] font-semibold text-white disabled:opacity-45"
            >
              Guardar categoría
            </button>
          )}
        </form.Subscribe>
      </div>
    </form>
  );
}

/** Asks before deactivating: it is for good, and its Products keep it. */
function Deactivate({
  category,
  onDone,
}: {
  category: Category;
  onDone: (deactivated: boolean) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [deactivating, setDeactivating] = useState(false);

  async function deactivate() {
    setDeactivating(true);
    setError(null);
    const result = await deactivateCategory(devicePorts, currentActor(), {
      categoryId: category.id,
    });
    if (result.ok) onDone(true);
    else {
      setDeactivating(false);
      setError(MESSAGES[result.error.kind]);
    }
  }

  return (
    <fieldset aria-label={`Desactivar ${category.name}`} className="mt-3">
      <p className="text-[13px] leading-[1.45] text-quiet">
        {category.name} dejará de aparecer al crear productos en cada teléfono
        cuando este sincronice. Los productos que ya la usan la conservan.
      </p>
      {error ? (
        <p role="alert" className={`mt-3 ${alertClass}`}>
          {error}
        </p>
      ) : null}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          className="min-h-11 rounded-xl bg-sunk text-[14px] font-semibold"
          onClick={() => onDone(false)}
        >
          Cancelar
        </button>
        <button
          type="button"
          disabled={deactivating}
          className="min-h-11 rounded-xl bg-bad text-[14px] font-semibold text-white disabled:opacity-45"
          onClick={() => void deactivate()}
        >
          Sí, desactivar
        </button>
      </div>
    </fieldset>
  );
}

function describe(change: CategoryChange) {
  if (change.change === "deactivated") return "Desactivada";
  const { name, attributes, serializedByDefault } = change.details;
  return [
    `${change.change === "created" ? "Creada" : "Editada"} como «${name}»`,
    attributes.length > 0 ? attributes.join(", ") : "sin atributos",
    serializedLabel(serializedByDefault).toLowerCase(),
  ].join(" · ");
}

/** Each change to a Category, oldest first, with who made it and when, in Bogota time. */
function History({ category }: { category: Category }) {
  const userName = useUserName();
  return (
    <details className="mt-2 text-xs text-quiet">
      <summary className="cursor-pointer font-semibold">Historial</summary>
      <ol
        aria-label={`Historial de ${category.name}`}
        className="mt-1.5 flex flex-col gap-1"
      >
        {category.history.map((change) => (
          <li key={change.id}>
            {describe(change)} · {userName(change.by)} ·{" "}
            {formatBogotaDateTime(change.at)}
          </li>
        ))}
      </ol>
    </details>
  );
}
