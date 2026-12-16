import { useLiveQuery } from "@tanstack/react-db";
import { useForm } from "@tanstack/react-form";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import {
  type Category,
  changeProductPhoto,
  type ChangeProductPhotoError,
  detailsInput,
  editProduct,
  type EditProductError,
  type Product,
  type ProductDetails,
  type ProductHistoryEntry,
  setProductSerialized,
  type SetProductSerializedError,
} from "@velkra/core/catalog";
import { Icon } from "@velkra/ui/components/icon";
import { formatBogotaDateTime, formatPesos } from "@velkra/ui/lib/format";

import { categoriesCollection } from "../../../adapters/categories-collection";
import { devicePorts } from "../../../adapters/device-ports";
import { photoById } from "../../../adapters/photo";
import {
  productsCollection,
  stockCollection,
} from "../../../adapters/products-collection";
import { currentActor, useSession } from "../../../adapters/session";
import { useUserName } from "../../../adapters/users-collection";
import { AdjustStockForm } from "../../stock/adjust-stock";
import { PriceBadge, StockBadge } from "../product-list";
import {
  DETAILS_MESSAGES,
  PhotoPicker,
  ProductFields,
  toDetailsInput,
  toDetailsValues,
  useCategoryChoices,
} from "../record-product";
import { ReferencePriceForm } from "../set-reference-price";

const MESSAGES: Record<
  | EditProductError["kind"]
  | ChangeProductPhotoError["kind"]
  | SetProductSerializedError["kind"],
  string
> = {
  ...DETAILS_MESSAGES,
  ProductNotFound: "Ese producto no existe en este teléfono.",
  NothingChanged: "No cambiaste ningún dato.",
  PhotoInvalid: "La foto no se pudo guardar. Tómala de nuevo.",
  AdministratorOnly: "Solo un Administrador puede hacerlo.",
};

const alertClass =
  "rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad";
const card =
  "rounded-xl bg-surface px-3.5 py-3 shadow-[0_0_0_1px_var(--color-line)]";
const sectionTitle = "mb-2 text-[13px] font-semibold text-quiet";
const pill = "min-h-9 rounded-full px-[13px] text-[13px] font-semibold";

/**
 * One Product: its details and photo, its Stock and Reference Price, whether
 * it is Serialized, and its change history. Any User edits it, changes its
 * photo, and duplicates it; the Administrator sets its price and decides
 * whether it is Serialized.
 */
export function ProductDetail({
  productId,
  onBack,
  onDuplicate,
  onCount,
}: {
  productId: string;
  onBack: () => void;
  onDuplicate: () => void;
  /** Starts a Stock Count of this Product. */
  onCount: () => void;
}) {
  const { data: products, isReady } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const { data: stock } = useLiveQuery((q) =>
    q.from({ stock: stockCollection }),
  );
  const { data: categories } = useLiveQuery((q) =>
    q.from({ category: categoriesCollection }),
  );
  const product = products.find(({ id }) => id === productId);
  const productStock = stock.find((s) => s.productId === productId);
  // An Uncounted Product's Stock is null: unknown, never zero.
  const quantity = productStock?.quantity ?? null;
  const session = useSession();
  const isAdministrator = session?.actor.role === "administrator";
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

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
        <div className="min-w-0 text-center">
          <h1 className="truncate text-base font-bold">
            {product?.details.name ?? "Producto"}
          </h1>
          <p className="truncate text-xs text-quiet">
            {product?.category?.name ?? "Sin categoría"}
          </p>
        </div>
      </header>

      {!product ? (
        isReady ? (
          <p className="px-4 py-5 text-center text-[13px] text-quiet">
            Ese producto no existe en este teléfono.
          </p>
        ) : null
      ) : (
        <div className="flex flex-1 flex-col gap-6 px-4 pt-1 pb-8">
          {notice ? (
            <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
              {notice}
            </output>
          ) : null}

          <section aria-labelledby="details-title">
            <h2 id="details-title" className={sectionTitle}>
              Datos del producto
            </h2>
            {editing ? (
              <EditDetails
                product={product}
                onDone={(edited) => {
                  setEditing(false);
                  if (edited) setNotice("Cambios guardados");
                }}
              />
            ) : (
              <div className={card}>
                <DetailsList product={product} />
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={`${pill} bg-sunk`}
                    onClick={() => {
                      setEditing(true);
                      setNotice(null);
                    }}
                  >
                    Editar datos
                  </button>
                  <button
                    type="button"
                    className={`${pill} inline-flex items-center gap-1.5 bg-sunk`}
                    onClick={onDuplicate}
                  >
                    <Icon name="copy" size={16} />
                    Duplicar
                  </button>
                </div>
              </div>
            )}
          </section>

          <section aria-labelledby="photo-title">
            <h2 id="photo-title" className={sectionTitle}>
              Foto del producto
            </h2>
            <ProductPhoto product={product} onNotice={setNotice} />
          </section>

          <section aria-labelledby="stock-title">
            <h2 id="stock-title" className={sectionTitle}>
              Stock y precio
            </h2>
            <div className={`${card} flex flex-col gap-3`}>
              <div className="flex items-center justify-between gap-3 text-[14px]">
                <span className="text-quiet">Stock</span>
                <StockBadge quantity={quantity} />
              </div>
              {product.serialized && productStock ? (
                <SerialsInStock
                  serials={productStock.serials}
                  pending={productStock.pendingSerials}
                />
              ) : null}
              {quantity === null ? (
                <p className="text-xs leading-[1.45] text-quiet">
                  Stock desconocido, no cero: se puede vender, y su primer
                  conteo confirmado fija el Stock.
                </p>
              ) : quantity < 0 ? (
                <p className={alertClass}>
                  Stock negativo: salió más de lo registrado. Está en la lista
                  de revisión; cuéntalo o ajústalo.
                </p>
              ) : null}
              <button
                type="button"
                className={`${pill} inline-flex items-center gap-1.5 self-start bg-sunk`}
                onClick={onCount}
              >
                <Icon name="clip" size={16} />
                Contar ahora
              </button>
              {isAdministrator && quantity !== null ? (
                <AdjustStockForm
                  product={product}
                  onAdjusted={(adjusted) =>
                    setNotice(`Ajuste guardado · Stock ${adjusted}`)
                  }
                />
              ) : null}
              <div className="flex items-center justify-between gap-3 text-[14px]">
                <span className="text-quiet">Precio de referencia</span>
                <PriceBadge price={product.referencePrice} />
              </div>
              {isAdministrator ? (
                <ReferencePriceForm
                  product={product}
                  onSet={(price) =>
                    setNotice(`Precio fijado · ${formatPesos(price)}`)
                  }
                />
              ) : product.referencePrice === null ? (
                <p className="text-xs leading-[1.45] text-quiet">
                  Un Administrador fija el precio de referencia; ya está en su
                  lista de revisión.
                </p>
              ) : null}
            </div>
          </section>

          {isAdministrator ? (
            <SerializedChoice
              product={product}
              categories={categories}
              onNotice={setNotice}
            />
          ) : null}

          <section aria-labelledby="history-title">
            <h2 id="history-title" className={sectionTitle}>
              Historial de cambios
            </h2>
            <History product={product} categories={categories} />
          </section>
        </div>
      )}
    </div>
  );
}

/** A Serialized Product's units in Stock: the known serials, and how many are pending. */
function SerialsInStock({
  serials,
  pending,
}: {
  serials: string[];
  pending: number;
}) {
  return (
    <div className="flex flex-col gap-1.5 text-[14px]">
      <span className="text-quiet">Seriales en Stock</span>
      {serials.length > 0 ? (
        <ul aria-label="Seriales en Stock" className="flex flex-wrap gap-1">
          {serials.map((serial) => (
            <li
              key={serial}
              className="rounded-full bg-sunk px-2 font-mono text-[12px] leading-5"
            >
              {serial}
            </li>
          ))}
        </ul>
      ) : null}
      <span className="text-xs leading-[1.45] text-quiet">
        {pending === 0
          ? serials.length === 0
            ? "Ningún serial registrado."
            : "Ningún serial pendiente."
          : `${pending === 1 ? "1 unidad" : `${pending} unidades`} con serial pendiente: se exige al venderla.`}
      </span>
    </div>
  );
}

function DetailsList({ product }: { product: Product }) {
  const { details } = product;
  const rows: [string, string][] = [
    ["Marca", details.brand ?? "—"],
    ["Referencia", details.reference ?? "—"],
    ["Color", details.color ?? "—"],
    ...details.attributes.map((attribute): [string, string] => [
      attribute.name,
      attribute.value,
    ]),
    ["Serializado", product.serialized ? "Sí" : "No"],
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[14px]">
      {rows.map(([term, value]) => (
        <div key={term} className="contents">
          <dt className="text-quiet">{term}</dt>
          <dd className="min-w-0 font-semibold break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function EditDetails({
  product,
  onDone,
}: {
  product: Product;
  onDone: (edited: boolean) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const { categories, choices } = useCategoryChoices(
    product.details.categoryId,
  );
  const form = useForm({
    defaultValues: {
      details: toDetailsValues(detailsInput(product)),
    },
    onSubmit: async ({ value }) => {
      setError(null);
      const result = await editProduct(devicePorts, currentActor(), {
        productId: product.id,
        ...toDetailsInput(value.details, categories),
      });
      if (result.ok) onDone(true);
      else setError(MESSAGES[result.error.kind]);
    },
  });

  return (
    <form
      aria-label="Editar datos del producto"
      className={card}
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <form.Subscribe selector={(state) => state.values.details}>
        {(values) => (
          <ProductFields
            values={values}
            categories={categories}
            choices={choices}
            onChange={(next) => {
              form.setFieldValue("details", next);
              setError(null);
            }}
          />
        )}
      </form.Subscribe>
      {error ? (
        <p role="alert" className={`mt-4 ${alertClass}`}>
          {error}
        </p>
      ) : null}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          className="min-h-11 rounded-xl bg-sunk text-[14px] font-semibold"
          onClick={() => onDone(false)}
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
              Guardar cambios
            </button>
          )}
        </form.Subscribe>
      </div>
    </form>
  );
}

/** The Product's one photo, read when shown; any User replaces or removes it. */
function ProductPhoto({
  product,
  onNotice,
}: {
  product: Product;
  onNotice: (notice: string | null) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { photoId } = product;
  const { data: photo } = useQuery({
    queryKey: ["photo", photoId],
    queryFn: () => (photoId ? photoById(photoId) : null),
    enabled: photoId !== null,
    // A stored photo never changes.
    staleTime: Infinity,
  });

  async function change(next: string | null) {
    setSaving(true);
    setError(null);
    onNotice(null);
    const result = await changeProductPhoto(devicePorts, currentActor(), {
      productId: product.id,
      photo: next,
    });
    setSaving(false);
    if (result.ok) onNotice(next ? "Foto cambiada" : "Foto quitada");
    else setError(MESSAGES[result.error.kind]);
  }

  return (
    <div className={`${card} flex flex-col gap-3`}>
      {photoId === null ? (
        <p className="text-[13px] text-quiet">Sin foto.</p>
      ) : photo ? (
        <img
          src={photo}
          alt={`Foto de ${product.details.name}`}
          className="max-h-72 w-full rounded-lg object-contain"
        />
      ) : (
        <p className="text-[13px] text-quiet">
          La foto llega con la próxima sincronización.
        </p>
      )}
      <PhotoPicker
        label={photoId === null ? "Agregar foto" : "Cambiar foto"}
        onPhoto={(next) => void change(next)}
        onError={setError}
      />
      {photoId === null ? null : (
        <button
          type="button"
          disabled={saving}
          className={`${pill} self-start bg-bad-soft text-bad disabled:opacity-45`}
          onClick={() => void change(null)}
        >
          Quitar foto
        </button>
      )}
      {error ? (
        <p role="alert" className={alertClass}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

const SERIALIZED_CHOICES = [
  { value: null, label: "Según la categoría" },
  { value: true, label: "Sí" },
  { value: false, label: "No" },
] as const;

/** The Administrator decides whether this Product is Serialized, whatever its Category says. */
function SerializedChoice({
  product,
  categories,
  onNotice,
}: {
  product: Product;
  categories: Category[];
  onNotice: (notice: string | null) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const category = categories.find(
    ({ id }) => id === product.details.categoryId,
  );

  async function choose(serialized: boolean | null) {
    setError(null);
    onNotice(null);
    const result = await setProductSerialized(devicePorts, currentActor(), {
      productId: product.id,
      serialized,
    });
    if (result.ok) onNotice("Serializado guardado");
    else if (result.error.kind !== "NothingChanged")
      setError(MESSAGES[result.error.kind]);
  }

  return (
    <fieldset className={card}>
      <legend className="sr-only">Serializado</legend>
      <strong className="block text-sm" aria-hidden="true">
        Serializado
      </strong>
      <span className="block text-xs text-quiet">
        {category
          ? `${category.name}: ${category.serializedByDefault ? "serializados" : "por cantidad"} por defecto`
          : "Sin categoría: por cantidad por defecto"}
      </span>
      <div className="mt-2 grid grid-cols-3 gap-1 rounded-[11px] bg-sunk p-[3px]">
        {SERIALIZED_CHOICES.map((choice) => (
          <button
            key={choice.label}
            type="button"
            aria-pressed={product.serializedOverride === choice.value}
            className="min-h-10 truncate rounded-lg px-1.5 text-[13px] font-semibold aria-pressed:bg-surface aria-pressed:text-brand aria-pressed:shadow-[0_1px_3px_rgba(0,0,0,0.1)]"
            onClick={() => void choose(choice.value)}
          >
            {choice.label}
          </button>
        ))}
      </div>
      {error ? (
        <p role="alert" className={`mt-3 ${alertClass}`}>
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

function summary(details: ProductDetails, categories: Category[]) {
  const category = categories.find(({ id }) => id === details.categoryId);
  return [
    details.name,
    category?.name,
    details.brand,
    details.reference,
    details.color,
    ...details.attributes.map((a) => `${a.name}: ${a.value}`),
  ]
    .filter(Boolean)
    .join(" · ");
}

function describe(change: ProductHistoryEntry, categories: Category[]) {
  if (change.change === "created" || change.change === "edited")
    return {
      title: change.change === "created" ? "Creado" : "Editado",
      detail: summary(change.details, categories),
    };
  if (change.change === "photoChanged")
    return {
      title: change.photoId ? "Foto cambiada" : "Foto quitada",
      detail: null,
    };
  if (change.change === "serializedSet")
    return {
      title: "Serializado cambiado",
      detail:
        change.serialized === null
          ? "Según la categoría"
          : change.serialized
            ? "Sí"
            : "No",
    };
  return { title: "Precio fijado", detail: formatPesos(change.price) };
}

/** Every change, newest first, with who made it and when, in Bogota time. */
function History({
  product,
  categories,
}: {
  product: Product;
  categories: Category[];
}) {
  const userName = useUserName();
  return (
    <ol className="flex flex-col gap-1.5">
      {product.history.toReversed().map((change) => {
        const { title, detail } = describe(change, categories);
        return (
          <li key={change.id} className={card}>
            <strong className="block text-sm">
              {title} por {userName(change.by)}
            </strong>
            <span className="block text-xs text-quiet">
              {formatBogotaDateTime(change.at)}
              {detail ? ` · ${detail}` : ""}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
