import { useLiveQuery } from "@tanstack/react-db";
import { useForm } from "@tanstack/react-form";
import { useState } from "react";

import {
  createProduct,
  type CreateProductError,
  duplicateInput,
  type Product,
} from "@velkra/core/catalog";
import { Icon } from "@velkra/ui/components/icon";
import { formatDigits } from "@velkra/ui/lib/format";

import { devicePorts } from "../../../adapters/device-ports";
import { productsCollection } from "../../../adapters/products-collection";
import { currentActor, useSession } from "../../../adapters/session";
import {
  type DetailsValues,
  toDetailsInput,
  toDetailsValues,
  useCategoryChoices,
} from "./details-values";
import { DETAILS_MESSAGES } from "./messages";
import { ProductFields } from "./product-fields";
import { PhotoPicker, TakenPhoto } from "./product-photo";

const MESSAGES: Record<CreateProductError["kind"], string> = {
  ...DETAILS_MESSAGES,
  PhotoInvalid: "La foto no se pudo guardar. Tómala de nuevo.",
  AdministratorOnly:
    "Solo un Administrador fija el precio o decide si es serializado.",
  PriceNotPositivePesos: "El precio debe ser mayor que cero.",
};

const EMPTY: DetailsValues = {
  name: "",
  brand: "",
  reference: "",
  color: "",
  categoryId: null,
  attributes: {},
};

const banner =
  "mt-4 flex items-start gap-2.5 rounded-xl bg-sunk px-3.5 py-3 text-[13px] leading-[1.45]";

/**
 * The new Product screen, or, with `copyOf`, the Duplicate screen: the same
 * description ready for another color or size. Any User creates a Product; the
 * Administrator also gives it its Reference Price and decides whether it is
 * Serialized. A new Product starts as an Uncounted Product.
 */
export function RecordProduct({
  copyOf,
  onBack,
  onRecorded,
}: {
  copyOf?: string;
  onBack: () => void;
  onRecorded: (product: Product) => void;
}) {
  const { data: products, isReady } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const source = copyOf
    ? products.find((product) => product.id === copyOf)
    : undefined;
  if (copyOf && !source)
    return isReady ? (
      <p className="px-4 py-5 text-center text-[13px] text-quiet">
        Ese producto no existe en este teléfono.
      </p>
    ) : null;
  return (
    <ProductForm
      key={source?.id ?? "new"}
      source={source}
      onBack={onBack}
      onRecorded={onRecorded}
    />
  );
}

function ProductForm({
  source,
  onBack,
  onRecorded,
}: {
  source: Product | undefined;
  onBack: () => void;
  onRecorded: (product: Product) => void;
}) {
  const session = useSession();
  const isAdministrator = session?.actor.role === "administrator";
  const [error, setError] = useState<string | null>(null);
  const { categories, choices } = useCategoryChoices(null);
  const form = useForm({
    defaultValues: {
      details: source ? toDetailsValues(duplicateInput(source)) : EMPTY,
      photo: null as string | null,
      serialized: null as boolean | null,
      // The Administrator's copy keeps the price, ready to change.
      referencePrice:
        isAdministrator && source?.referencePrice
          ? String(source.referencePrice)
          : "",
    },
    onSubmit: async ({ value }) => {
      setError(null);
      const result = await createProduct(devicePorts, currentActor(), {
        ...toDetailsInput(value.details, categories),
        photo: value.photo,
        serialized: value.serialized,
        referencePrice: value.referencePrice
          ? Number(value.referencePrice)
          : null,
      });
      if (result.ok) onRecorded(result.product);
      else setError(MESSAGES[result.error.kind]);
    },
  });

  return (
    <form
      className="flex min-h-svh flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <header className="grid grid-cols-[44px_1fr_44px] items-center px-2 pt-0.5 pb-2">
        <button
          type="button"
          aria-label="Volver"
          className="inline-flex size-11 items-center justify-center rounded-xl text-ink"
          onClick={onBack}
        >
          <Icon name="back" />
        </button>
        <div className="min-w-0 text-center">
          <h1 className="text-base font-bold">
            {source ? "Duplicar producto" : "Nuevo producto"}
          </h1>
          <p className="truncate text-xs text-quiet">
            {source
              ? `Copia de ${source.details.name}`
              : "Solo el nombre es obligatorio"}
          </p>
        </div>
      </header>

      <form.Subscribe selector={(state) => state.values}>
        {(values) => {
          const category = categories.find(
            ({ id }) => id === values.details.categoryId,
          );
          const serialized =
            values.serialized ?? category?.serializedByDefault ?? false;
          return (
            <div className="flex-1 overflow-y-auto px-4 pt-1 pb-5">
              <ProductFields
                values={values.details}
                categories={categories}
                choices={choices}
                onChange={(details) => {
                  form.setFieldValue("details", details);
                  // A new Category brings its own Serialized default.
                  if (details.categoryId !== values.details.categoryId)
                    form.setFieldValue("serialized", null);
                  setError(null);
                }}
              />

              <div className="mt-4">
                {values.photo ? (
                  <TakenPhoto
                    photo={values.photo}
                    onRemove={() => form.setFieldValue("photo", null)}
                  />
                ) : (
                  <PhotoPicker
                    label="Agregar foto (opcional)"
                    onPhoto={(photo) => {
                      form.setFieldValue("photo", photo);
                      setError(null);
                    }}
                    onError={setError}
                  />
                )}
              </div>

              {isAdministrator ? (
                <>
                  <div className="mt-4 flex items-center gap-3 rounded-xl bg-surface px-3.5 py-3 shadow-[0_0_0_1px_var(--color-line)]">
                    <span className="min-w-0 flex-1">
                      <strong className="block text-sm" aria-hidden="true">
                        Serializado
                      </strong>
                      <span
                        id="serialized-detail"
                        className="block text-xs text-quiet"
                      >
                        {serialized
                          ? "Cada unidad lleva su serial"
                          : "Se cuenta por cantidad"}
                        {values.serialized === null
                          ? " · según la categoría"
                          : ""}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label="Serializado"
                      aria-describedby="serialized-detail"
                      aria-checked={serialized}
                      className="size-5 flex-none accent-brand"
                      checked={serialized}
                      onChange={(event) => {
                        const chosen = event.target.checked;
                        const byDefault =
                          category?.serializedByDefault ?? false;
                        form.setFieldValue(
                          "serialized",
                          chosen === byDefault ? null : chosen,
                        );
                      }}
                    />
                  </div>
                  <label className="block">
                    <span className="mt-[18px] mb-1.5 block text-[13px] font-semibold">
                      Precio de referencia
                      <span className="font-normal text-quiet">
                        {" "}
                        (opcional)
                      </span>
                    </span>
                    <span className="flex min-h-12 items-center gap-1 rounded-[10px] bg-sunk px-3">
                      <span className="font-semibold text-faint">$</span>
                      <input
                        aria-label="Precio de referencia"
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder="0"
                        className="h-12 min-w-0 flex-1 bg-transparent text-[17px] font-semibold outline-0"
                        value={formatDigits(values.referencePrice)}
                        onChange={(event) => {
                          // Twelve digits stay exact as integer pesos.
                          form.setFieldValue(
                            "referencePrice",
                            event.target.value.replace(/\D/g, "").slice(0, 12),
                          );
                          setError(null);
                        }}
                      />
                    </span>
                  </label>
                </>
              ) : (
                <p role="note" className={banner}>
                  <Icon name="clip" size={18} />
                  <span>
                    Un Administrador fija el precio de referencia: el producto
                    queda en su lista de revisión.
                  </span>
                </p>
              )}
              <p role="note" className={banner}>
                <Icon name="box" size={18} />
                <span>
                  Se crea <strong>sin contar</strong>: su Stock es desconocido,
                  no cero, hasta su primer conteo.
                </span>
              </p>
            </div>
          );
        }}
      </form.Subscribe>

      <footer className="sticky bottom-0 flex flex-col gap-2 border-t border-line bg-surface px-4 pt-3 pb-4">
        {error ? (
          <p
            role="alert"
            className="rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad"
          >
            {error}
          </p>
        ) : null}
        <form.Subscribe
          selector={(state) =>
            [state.values.details.name, state.isSubmitting] as const
          }
        >
          {([name, isSubmitting]) => (
            <button
              type="submit"
              disabled={isSubmitting}
              // Stays tappable while incomplete, so the tap says what is missing.
              data-ready={name.trim() !== ""}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white data-[ready=false]:opacity-45"
            >
              Guardar producto
            </button>
          )}
        </form.Subscribe>
      </footer>
    </form>
  );
}
