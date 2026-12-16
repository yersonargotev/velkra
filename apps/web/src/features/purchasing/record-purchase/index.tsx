import { useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import { type Product, productSearch } from "@velkra/core/catalog";
import {
  lastUnitCosts,
  type Purchase,
  recordPurchase,
  type RecordPurchaseError,
  recordPurchaseWithoutCosts,
  unitsNotReturned,
} from "@velkra/core/purchasing";
import { Icon } from "@velkra/ui/components/icon";
import { formatPesos } from "@velkra/ui/lib/format";

import { devicePorts } from "../../../adapters/device-ports";
import {
  productsCollection,
  stockCollection,
} from "../../../adapters/products-collection";
import {
  purchasesCollection,
  suppliersCollection,
} from "../../../adapters/purchasing-collection";
import { currentActor, useSession } from "../../../adapters/session";
import { SerialFields } from "../../catalog/serial-fields";
import { LineCosts } from "../line-costs";

const MESSAGES: Record<
  Exclude<RecordPurchaseError["kind"], "SerialRepeated">,
  string
> = {
  AdministratorOnly: "Solo un Administrador registra compras con costos.",
  SupplierNotFound: "Elige el proveedor.",
  NothingReceived: "Agrega al menos un producto recibido.",
  QuantityNotWholeNumber: "Cada cantidad es un número entero mayor que cero.",
  UnitCostMissing: "Escribe el costo unitario de cada producto.",
  ProductReceivedTwice: "Un producto está dos veces en la compra.",
  ProductNotFound: "Un producto de la compra no existe en este teléfono.",
  NameMissing: "Falta el nombre del producto nuevo.",
  PriceNotPositivePesos:
    "El nuevo precio de referencia debe ser mayor que cero.",
  DueDateInvalid: "La fecha límite de pago no es válida.",
  ProductNotSerialized: "Un producto de la compra no lleva serial.",
  MoreSerialsThanUnits: "Hay más seriales que unidades recibidas.",
};

function message(error: RecordPurchaseError) {
  return error.kind === "SerialRepeated"
    ? `El serial ${error.serial} está dos veces en la compra.`
    : MESSAGES[error.kind];
}

/** At most this many serial fields per line; more units stay pending. */
const SERIAL_FIELDS = 50;

const alertClass =
  "rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad";
const inputClass =
  "min-h-[46px] w-full rounded-[10px] bg-surface px-3 text-[15px] shadow-[0_0_0_1px_var(--color-line)] outline-0";
const badge = "rounded-full px-2 text-[11px] leading-5 font-semibold";

/**
 * A line of the Purchase being received: an existing Product, or a new one
 * by the name typed, with what was typed for it.
 */
type DraftLine = {
  key: string;
  product: { id: string } | { name: string; serialized: boolean };
  quantity: string;
  unitCost: string;
  referencePrice: string;
  serials: string[];
};

/** Digits only, at most `max`. */
function digits(typed: string, max: number) {
  return typed.replace(/\D/g, "").slice(0, max);
}

function identityLine(product: Product) {
  const { brand, reference, color } = product.details;
  return [product.category?.name, brand, reference, color]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Receiving a Purchase as the goods arrive: its Supplier, each Product
 * received (or a new one created on the spot) with its quantity, and each
 * serialized unit's serial or pending. The Administrator also types each unit
 * cost beside the previous cost and the Reference Price, which she may
 * update, and the Payable's optional due date. A Seller never sees costs: her
 * receipt stays pending costs until an Administrator completes it. Stock
 * rises at once.
 */
export function RecordPurchase({
  copyOfId,
  ...props
}: {
  /** A voided Purchase recorded again: the form starts from it once it is loaded. */
  copyOfId?: string | undefined;
} & Omit<Parameters<typeof PurchaseForm>[0], "copyOf">) {
  const { data: purchases, isReady } = useLiveQuery((q) =>
    q.from({ purchase: purchasesCollection }),
  );
  if (copyOfId && !isReady) return null;
  const copyOf = copyOfId
    ? purchases.find((purchase) => purchase.id === copyOfId)
    : undefined;
  return <PurchaseForm copyOf={copyOf} {...props} />;
}

function PurchaseForm({
  copyOf,
  onBack,
  onSuppliers,
  onRecorded,
}: {
  /** Its Supplier, due date, and units not returned to start from. */
  copyOf: Purchase | undefined;
  onBack: () => void;
  onSuppliers: () => void;
  onRecorded: (purchase: Purchase) => void;
}) {
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const { data: stock } = useLiveQuery((q) =>
    q.from({ stock: stockCollection }),
  );
  const { data: suppliers, isReady: suppliersReady } = useLiveQuery((q) =>
    q.from({ supplier: suppliersCollection }),
  );
  const { data: purchases } = useLiveQuery((q) =>
    q.from({ purchase: purchasesCollection }),
  );
  const [supplierId, setSupplierId] = useState(copyOf?.supplierId ?? "");
  const [dueDate, setDueDate] = useState(copyOf?.dueDate ?? "");
  const [lines, setLines] = useState<DraftLine[]>(() =>
    copyOf
      ? unitsNotReturned(copyOf)
          .filter(({ quantity }) => quantity > 0)
          .map(({ productId, quantity, serials }) => ({
            key: productId,
            product: { id: productId },
            quantity: String(quantity),
            unitCost: String(
              copyOf.lines.find((line) => line.productId === productId)
                ?.unitCost ?? "",
            ),
            referencePrice: "",
            serials,
          }))
      : [],
  );
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const isAdministrator = useSession()?.actor.role === "administrator";

  const byId = new Map(products.map((product) => [product.id, product]));
  const quantities = new Map(stock.map((s) => [s.productId, s.quantity]));
  const previousCosts = lastUnitCosts(purchases);
  const sortedSuppliers = suppliers.toSorted((a, b) =>
    a.details.name.localeCompare(b.details.name, "es"),
  );
  const inPurchase = new Set(lines.map((line) => line.key));
  const typed = query.trim();
  const hits = typed
    ? productSearch(products)(typed)
        .filter((product) => !inPurchase.has(product.id))
        .slice(0, 6)
    : [];
  const total = lines.reduce(
    (sum, line) =>
      sum + Number(line.quantity || 0) * Number(line.unitCost || 0),
    0,
  );
  const units = lines.reduce(
    (sum, line) => sum + Number(line.quantity || 0),
    0,
  );

  function change(index: number, next: Partial<DraftLine>) {
    setLines((current) =>
      current.map((line, i) => (i === index ? { ...line, ...next } : line)),
    );
    setError(null);
  }

  function add(
    line: Omit<
      DraftLine,
      "quantity" | "unitCost" | "referencePrice" | "serials"
    >,
  ) {
    setLines((current) => [
      ...current,
      { ...line, quantity: "1", unitCost: "", referencePrice: "", serials: [] },
    ]);
    setQuery("");
    setError(null);
  }

  async function submit() {
    if (!supplierId) {
      setError(MESSAGES.SupplierNotFound);
      return;
    }
    setSaving(true);
    setError(null);
    const received = lines.map((line) => {
      const quantity = Number(line.quantity || 0);
      return {
        product: line.product,
        quantity,
        serials: line.serials.slice(0, quantity),
      };
    });
    const result = isAdministrator
      ? await recordPurchase(devicePorts, currentActor(), {
          supplierId,
          dueDate: dueDate || null,
          lines: received.map((line, index) => ({
            ...line,
            unitCost: Number(lines[index]?.unitCost || 0),
            referencePrice: lines[index]?.referencePrice
              ? Number(lines[index]?.referencePrice)
              : null,
          })),
        })
      : await recordPurchaseWithoutCosts(devicePorts, currentActor(), {
          supplierId,
          lines: received,
        });
    setSaving(false);
    if (result.ok) onRecorded(result.purchase);
    else setError(message(result.error));
  }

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
          <h1 className="text-base font-bold">Recibir compra</h1>
          <p className="text-xs text-quiet">
            Se registra cuando la mercancía llega
          </p>
        </div>
      </header>

      <form
        aria-label="Recibir compra"
        className="flex flex-1 flex-col gap-4 px-4 pt-1 pb-8"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label className="block">
          <span className="mb-1.5 block text-[13px] font-semibold">
            Proveedor
          </span>
          <select
            className={inputClass}
            value={supplierId}
            onChange={(event) => {
              setSupplierId(event.target.value);
              setError(null);
            }}
          >
            <option value="">Elige el proveedor</option>
            {sortedSuppliers.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.details.name}
              </option>
            ))}
          </select>
        </label>
        {suppliersReady && suppliers.length === 0 ? (
          <p className="text-[13px] leading-[1.45] text-quiet">
            Aún no hay proveedores.{" "}
            {isAdministrator ? (
              <button
                type="button"
                className="font-semibold text-brand"
                onClick={onSuppliers}
              >
                Crear proveedor
              </button>
            ) : (
              "Pide a un Administrador que lo cree."
            )}
          </p>
        ) : null}

        <label className="block">
          <span className="mb-1.5 block text-[13px] font-semibold">
            Buscar producto recibido
          </span>
          <input
            type="search"
            autoComplete="off"
            placeholder="Nombre, marca, referencia o color"
            className={inputClass}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {typed ? (
          <section aria-label="Resultados">
            <ul className="flex flex-col gap-1.5">
              {hits.map((product) => (
                <li key={product.id}>
                  <button
                    type="button"
                    className="flex min-h-12 w-full items-center gap-3 rounded-xl bg-surface px-3 py-2 text-left shadow-[0_0_0_1px_var(--color-line)]"
                    onClick={() =>
                      add({ key: product.id, product: { id: product.id } })
                    }
                  >
                    <span className="min-w-0 flex-1">
                      <strong className="block truncate text-sm">
                        {product.details.name}
                      </strong>
                      <span className="block truncate text-xs text-quiet">
                        {identityLine(product)}
                      </span>
                    </span>
                    <span className="text-[13px] font-semibold text-brand">
                      Agregar
                    </span>
                  </button>
                </li>
              ))}
              {inPurchase.has(`new:${typed}`) ? null : (
                <li>
                  <button
                    type="button"
                    className="flex min-h-12 w-full items-center gap-3 rounded-xl bg-surface px-3 py-2 text-left shadow-[0_0_0_1px_var(--color-line)]"
                    onClick={() =>
                      add({
                        key: `new:${typed}`,
                        product: { name: typed, serialized: false },
                      })
                    }
                  >
                    <span className="min-w-0 flex-1">
                      <strong className="block truncate text-sm">
                        Crear «{typed}»
                      </strong>
                      <span className="block truncate text-xs text-quiet">
                        Producto nuevo que llega en esta compra
                      </span>
                    </span>
                    <Icon name="plus" size={18} />
                  </button>
                </li>
              )}
            </ul>
          </section>
        ) : null}

        <section aria-labelledby="purchase-lines-title">
          <h2
            id="purchase-lines-title"
            className="mb-2 text-[13px] font-semibold text-quiet"
          >
            Productos recibidos
          </h2>
          {lines.length === 0 ? (
            <p className="px-3 py-5 text-center text-[13px] leading-[1.45] text-quiet">
              Busca los productos que llegaron.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {lines.map((line, index) => {
                const product =
                  "id" in line.product ? byId.get(line.product.id) : undefined;
                const name =
                  "id" in line.product
                    ? (product?.details.name ?? "Producto")
                    : line.product.name;
                const serialized =
                  "id" in line.product
                    ? (product?.serialized ?? false)
                    : line.product.serialized;
                const quantity = Number(line.quantity || 0);
                const recorded =
                  "id" in line.product
                    ? (quantities.get(line.product.id) ?? null)
                    : null;
                const previous =
                  "id" in line.product
                    ? previousCosts.get(line.product.id)
                    : undefined;
                const price = product?.referencePrice ?? null;
                return (
                  <li
                    key={line.key}
                    className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
                  >
                    <div className="flex items-center gap-3">
                      <span className="min-w-0 flex-1">
                        <strong className="block truncate text-sm">
                          {name}
                        </strong>
                        <span className="block truncate text-xs text-quiet">
                          {product ? identityLine(product) : "Producto nuevo"}
                        </span>
                      </span>
                      <input
                        aria-label={`Cantidad de ${name}`}
                        inputMode="numeric"
                        autoComplete="off"
                        className="h-11 w-20 flex-none rounded-[10px] bg-sunk px-3 text-center text-[16px] font-semibold outline-0"
                        value={line.quantity}
                        onChange={(event) =>
                          change(index, {
                            quantity: digits(event.target.value, 6),
                          })
                        }
                      />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      {"name" in line.product ? (
                        <span className={`${badge} bg-ok-soft text-ok`}>
                          Nuevo: empieza con Stock conocido
                        </span>
                      ) : recorded === null ? (
                        <span className={`${badge} bg-warn-soft text-warn`}>
                          Sigue sin contar
                        </span>
                      ) : (
                        <span className={`${badge} bg-sunk text-quiet`}>
                          Stock: {recorded}
                        </span>
                      )}
                      <button
                        type="button"
                        aria-label={`Quitar ${name}`}
                        className="ml-auto min-h-8 rounded-full px-2.5 text-[12px] font-semibold text-quiet"
                        onClick={() =>
                          setLines((current) =>
                            current.filter((_, i) => i !== index),
                          )
                        }
                      >
                        Quitar
                      </button>
                    </div>
                    {"id" in line.product && recorded === null ? (
                      <p className="mt-1.5 text-xs leading-[1.45] text-quiet">
                        No sabemos cuántas había antes: conviene contarlo al
                        terminar.
                      </p>
                    ) : null}
                    {"name" in line.product && isAdministrator ? (
                      <label className="mt-2 flex items-center gap-3">
                        <input
                          type="checkbox"
                          className="size-5 flex-none accent-brand"
                          checked={line.product.serialized}
                          onChange={(event) =>
                            change(index, {
                              product: {
                                ...line.product,
                                serialized: event.target.checked,
                              },
                            })
                          }
                        />
                        <span className="text-[13px] font-semibold">
                          Serializado
                        </span>
                      </label>
                    ) : null}
                    {isAdministrator ? (
                      <LineCosts
                        name={name}
                        previousCost={previous}
                        referencePrice={price}
                        unitCost={line.unitCost}
                        newPrice={line.referencePrice}
                        onUnitCost={(unitCost) => change(index, { unitCost })}
                        onNewPrice={(referencePrice) =>
                          change(index, { referencePrice })
                        }
                      />
                    ) : null}
                    {serialized && quantity > 0 ? (
                      <div className="mt-2 flex flex-col gap-1.5">
                        <SerialFields
                          name={name}
                          serials={Array.from(
                            { length: Math.min(quantity, SERIAL_FIELDS) },
                            (_, unit) => line.serials[unit] ?? "",
                          )}
                          placeholder="Serial pendiente"
                          onSerials={(serials) => change(index, { serials })}
                        />
                        <p className="text-xs leading-[1.45] text-quiet">
                          {quantity > SERIAL_FIELDS
                            ? `Anota hasta ${SERIAL_FIELDS} seriales; el resto queda pendiente.`
                            : "El serial que no anotes queda pendiente; se exige antes de vender esa unidad."}
                        </p>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {isAdministrator ? (
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-semibold">
              Fecha límite de pago
              <span className="font-normal text-quiet"> (opcional)</span>
            </span>
            <input
              type="date"
              className={inputClass}
              value={dueDate}
              onChange={(event) => {
                setDueDate(event.target.value);
                setError(null);
              }}
            />
          </label>
        ) : lines.length > 0 ? (
          <p className="flex items-start gap-1.5 text-xs leading-[1.45] text-quiet">
            <Icon name="lock" size={14} />
            No ves costos: la compra queda pendiente de costos para un
            Administrador.
          </p>
        ) : null}

        {error ? (
          <p role="alert" className={alertClass}>
            {error}
          </p>
        ) : null}
        <div className="mt-auto flex items-center gap-3">
          <span className="flex-1 text-[13px] text-quiet">
            {units === 1 ? "1 unidad" : `${units} unidades`}
            {isAdministrator ? (
              <>
                {" "}
                · Por pagar{" "}
                <strong className="text-ink">{formatPesos(total)}</strong>
              </>
            ) : null}
          </span>
          <button
            type="submit"
            disabled={saving}
            className="min-h-12 flex-none rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white disabled:opacity-45"
          >
            Confirmar recepción
          </button>
        </div>
      </form>
    </div>
  );
}
