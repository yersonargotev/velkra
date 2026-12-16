import { useLiveQuery } from "@tanstack/react-db";
import { useMemo, useState } from "react";

import { productSearch } from "@velkra/core/catalog";
import { byName } from "@velkra/core/customers";
import { holdLapsed } from "@velkra/core/layaways";
import { Icon } from "@velkra/ui/components/icon";
import { formatDigits, formatPesos } from "@velkra/ui/lib/format";

import { customersCollection } from "../../../adapters/customers-collection";
import { productsCollection } from "../../../adapters/products-collection";
import { RecordCustomer } from "../../customers/record-customer";
import {
  digits,
  type DraftLayaway,
  type DraftLayawayLine,
  draftLayawayTotal,
} from "./draft";

/** How many search results show at once; typing narrows the rest. */
const HITS = 6;

const inputClass =
  "min-h-[46px] w-full rounded-[10px] bg-surface px-3 text-[15px] shadow-[0_0_0_1px_var(--color-line)] outline-0";
const fieldLabel = "mb-1.5 block text-[13px] font-semibold";
const resultButton =
  "flex min-h-12 w-full items-center gap-3 rounded-xl bg-surface px-3 py-2 text-left shadow-[0_0_0_1px_var(--color-line)]";

/**
 * One Layaway active when the Store started, loaded into the Opening State:
 * its Customer with an identity document, its products with their held
 * prices (any not in the catalog yet is created on the fly, uncounted), the
 * date its prices are held until, and what the Customer paid before.
 */
export function OpeningLayawayForm({
  onBack,
  onAdd,
}: {
  onBack: () => void;
  onAdd: (layaway: DraftLayaway) => void;
}) {
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const { data: knownCustomers } = useLiveQuery((q) =>
    q.from({ customer: customersCollection }),
  );
  const customers = knownCustomers
    .toSorted(byName)
    .flatMap(({ id, details }) =>
      details?.identityDocument
        ? [{ id, name: details.name, document: details.identityDocument }]
        : [],
    );
  const search = useMemo(() => productSearch(products), [products]);
  const [customerId, setCustomerId] = useState("");
  const [lines, setLines] = useState<DraftLayawayLine[]>([]);
  const [holdUntil, setHoldUntil] = useState("");
  const [paid, setPaid] = useState("");
  const [query, setQuery] = useState("");
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const typed = query.trim();
  const inLayaway = new Set(lines.map((line) => line.key));
  const hits = typed
    ? search(typed)
        .filter((product) => !inLayaway.has(product.id))
        .slice(0, HITS)
    : [];
  const total = draftLayawayTotal({ lines });

  function addLine(line: Omit<DraftLayawayLine, "quantity" | "heldPrice">) {
    setLines((current) => [
      ...current,
      {
        ...line,
        quantity: 1,
        heldPrice:
          line.referencePrice === null ? "" : String(line.referencePrice),
      },
    ]);
    setQuery("");
    setError(null);
  }

  function change(index: number, next: Partial<DraftLayawayLine>) {
    setLines((current) =>
      current.map((line, i) => (i === index ? { ...line, ...next } : line)),
    );
    setError(null);
  }

  function add() {
    if (!customerId) return setError("Elige el cliente del separado.");
    if (lines.length === 0)
      return setError("Añade al menos un producto del separado.");
    if (lines.some((line) => Number(line.heldPrice || 0) <= 0))
      return setError("Escribe el precio guardado de cada producto.");
    if (!holdUntil)
      return setError("Escribe hasta qué fecha se guarda el precio.");
    if (holdLapsed(holdUntil, new Date()))
      return setError(
        "Ese precio guardado ya venció: solo entran separados activos.",
      );
    if (Number(paid || 0) > total)
      return setError("Lo abonado no puede superar el total del separado.");
    onAdd({ key: crypto.randomUUID(), customerId, lines, holdUntil, paid });
  }

  if (addingCustomer)
    return (
      <RecordCustomer
        onBack={() => setAddingCustomer(false)}
        onRecorded={(customer) => {
          setAddingCustomer(false);
          if (customer.details?.identityDocument) {
            setCustomerId(customer.id);
            setError(null);
          } else
            setError(
              "El separado necesita el documento de identidad del cliente: agrégalo en su ficha.",
            );
        }}
      />
    );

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
          <h1 className="text-base font-bold">Separado del arranque</h1>
          <p className="text-xs text-quiet">Un separado que ya estaba activo</p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 pt-1 pb-5">
        <section
          aria-labelledby="opening-layaway-customer"
          className="flex flex-col gap-2 rounded-xl bg-surface p-3 shadow-[0_0_0_1px_var(--color-line)]"
        >
          <h2
            id="opening-layaway-customer"
            className="text-[13px] font-semibold"
          >
            Cliente del separado
          </h2>
          <select
            aria-label="Cliente"
            className="min-h-11 rounded-[10px] bg-sunk px-3 text-[15px] font-semibold"
            value={customerId}
            onChange={(event) => {
              setCustomerId(event.target.value);
              setError(null);
            }}
          >
            <option value="">Elige el cliente</option>
            {customers.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.name} · Doc. {customer.document}
              </option>
            ))}
          </select>
          <p className="text-xs leading-[1.45] text-quiet">
            Solo clientes con documento de identidad.
          </p>
          <button
            type="button"
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl text-[14px] font-semibold text-brand shadow-[inset_0_0_0_1.5px_var(--color-line)]"
            onClick={() => setAddingCustomer(true)}
          >
            <Icon name="plus" size={18} />
            Nuevo cliente
          </button>
        </section>

        <label className="block">
          <span className={fieldLabel}>Buscar producto separado</span>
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
                    className={resultButton}
                    onClick={() =>
                      addLine({
                        key: product.id,
                        product: { id: product.id },
                        name: product.details.name,
                        referencePrice: product.referencePrice,
                      })
                    }
                  >
                    <strong className="min-w-0 flex-1 truncate text-sm">
                      {product.details.name}
                    </strong>
                    <span className="text-[13px] font-semibold text-brand">
                      Agregar
                    </span>
                  </button>
                </li>
              ))}
              {inLayaway.has(`new:${typed.toLocaleLowerCase("es")}`) ? null : (
                <li>
                  <button
                    type="button"
                    className={resultButton}
                    onClick={() =>
                      addLine({
                        key: `new:${typed.toLocaleLowerCase("es")}`,
                        product: { name: typed },
                        name: typed,
                        referencePrice: null,
                      })
                    }
                  >
                    <Icon name="plus" size={18} />
                    <span className="min-w-0 flex-1">
                      <strong className="block truncate text-sm">
                        Crear «{typed}»
                      </strong>
                      <span className="block text-xs text-quiet">
                        Producto nuevo: queda sin contar
                      </span>
                    </span>
                  </button>
                </li>
              )}
            </ul>
          </section>
        ) : null}

        <section aria-labelledby="opening-layaway-lines">
          <h2
            id="opening-layaway-lines"
            className="mb-2 text-[13px] font-semibold text-quiet"
          >
            Productos del separado
          </h2>
          {lines.length === 0 ? (
            <p className="px-3 py-4 text-center text-[13px] leading-[1.45] text-quiet">
              Busca o crea los productos que el cliente separó.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {lines.map((line, index) => (
                <li
                  key={line.key}
                  className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
                >
                  <div className="flex items-start gap-2">
                    <span className="min-w-0 flex-1">
                      <strong className="block text-sm">{line.name}</strong>
                      <span className="block text-xs text-quiet">
                        {"name" in line.product
                          ? "Nuevo · sin contar"
                          : line.referencePrice === null
                            ? "Sin precio de referencia"
                            : `Referencia ${formatPesos(line.referencePrice)}`}
                      </span>
                    </span>
                    <button
                      type="button"
                      aria-label={`Quitar ${line.name}`}
                      className="inline-flex size-9 flex-none items-center justify-center rounded-lg text-quiet"
                      onClick={() =>
                        setLines((current) =>
                          current.filter((_, i) => i !== index),
                        )
                      }
                    >
                      <Icon name="trash" size={18} />
                    </button>
                  </div>
                  <div className="mt-2 flex items-center gap-3">
                    <span className="flex flex-none items-center gap-2">
                      <button
                        type="button"
                        aria-label={`Menos ${line.name}`}
                        disabled={line.quantity <= 1}
                        className="inline-flex size-9 items-center justify-center rounded-lg bg-sunk disabled:opacity-45"
                        onClick={() =>
                          change(index, { quantity: line.quantity - 1 })
                        }
                      >
                        <Icon name="minus" size={16} />
                      </button>
                      <output
                        aria-label={`Cantidad de ${line.name}`}
                        className="min-w-6 text-center text-[15px] font-semibold"
                      >
                        {line.quantity}
                      </output>
                      <button
                        type="button"
                        aria-label={`Más ${line.name}`}
                        className="inline-flex size-9 items-center justify-center rounded-lg bg-sunk"
                        onClick={() =>
                          change(index, { quantity: line.quantity + 1 })
                        }
                      >
                        <Icon name="plus" size={16} />
                      </button>
                    </span>
                    <span className="flex min-h-11 min-w-0 flex-1 items-center gap-1 rounded-[10px] bg-sunk px-3">
                      <span className="font-semibold text-faint">$</span>
                      <input
                        aria-label={`Precio guardado de ${line.name}`}
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder="0"
                        className="h-11 min-w-0 flex-1 bg-transparent text-[16px] font-semibold outline-0"
                        value={formatDigits(line.heldPrice)}
                        onChange={(event) =>
                          change(index, {
                            heldPrice: digits(event.target.value),
                          })
                        }
                      />
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <label className="block">
          <span className={fieldLabel}>Total abonado hasta hoy</span>
          <span className="flex min-h-[46px] items-center gap-1 rounded-[10px] bg-surface px-3 shadow-[0_0_0_1px_var(--color-line)]">
            <span className="font-semibold text-faint">$</span>
            <input
              aria-label="Total abonado hasta hoy"
              inputMode="numeric"
              autoComplete="off"
              placeholder="0"
              className="h-11 min-w-0 flex-1 bg-transparent text-[15px] outline-0"
              value={formatDigits(paid)}
              onChange={(event) => {
                setPaid(digits(event.target.value));
                setError(null);
              }}
            />
          </span>
          <span className="mt-1.5 block text-xs leading-[1.45] text-quiet">
            Lo abonado antes de Velkra ya está en el efectivo contado: no entra
            en el cierre del día.
          </span>
        </label>

        <label className="block">
          <span className={fieldLabel}>Precio guardado hasta</span>
          <input
            type="date"
            aria-label="Precio guardado hasta"
            className={inputClass}
            value={holdUntil}
            onChange={(event) => {
              setHoldUntil(event.target.value);
              setError(null);
            }}
          />
        </label>
        <p className="text-xs leading-[1.45] text-quiet">
          El separado guarda el precio; no aparta mercancía del Stock.
        </p>
      </div>

      <footer className="sticky bottom-0 flex flex-col gap-2 border-t border-line bg-surface px-4 pt-3 pb-4">
        {error ? (
          <p
            role="alert"
            className="rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad"
          >
            {error}
          </p>
        ) : null}
        <button
          type="button"
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white"
          onClick={add}
        >
          Agregar separado · {formatPesos(total)}
        </button>
      </footer>
    </div>
  );
}
