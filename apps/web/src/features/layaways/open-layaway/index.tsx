import { useLiveQuery } from "@tanstack/react-db";
import { useMemo, useState } from "react";

import { type Product, productSearch } from "@velkra/core/catalog";
import { byName } from "@velkra/core/customers";
import {
  type Layaway,
  layawayTotal,
  openLayaway,
  type OpenLayawayError,
} from "@velkra/core/layaways";
import { beyondDiscountLimit, discountPercent } from "@velkra/core/sales";
import { Icon } from "@velkra/ui/components/icon";
import { formatDigits, formatPesos } from "@velkra/ui/lib/format";

import { customersCollection } from "../../../adapters/customers-collection";
import { devicePorts } from "../../../adapters/device-ports";
import { discountLimitCollection } from "../../../adapters/discount-limit-collection";
import { productsCollection } from "../../../adapters/products-collection";
import { currentActor, useSession } from "../../../adapters/session";
import {
  AuthorizationSheet,
  type GrantedAuthorization,
} from "../../access/authorize";
import { PriceBadge } from "../../catalog/product-list";
import { RecordCustomer } from "../../customers/record-customer";

const MESSAGES: Record<OpenLayawayError["kind"], string> = {
  NoLines: "Añade al menos un producto.",
  QuantityNotWholeNumber: "Cada cantidad es un número entero.",
  PriceNotPositivePesos: "Hay un precio en cero.",
  ProductNotFound: "Un producto del separado no existe en este teléfono.",
  ReferencePriceMissing:
    "Un producto no tiene precio de referencia: el Administrador debe fijarlo.",
  CustomerRequired: "Elige el cliente del separado.",
  CustomerNotFound: "Ese cliente no existe en este teléfono.",
  CustomerAnonymized: "Ese cliente fue anonimizado: elige otro.",
  IdentityDocumentMissing:
    "El separado necesita el documento de identidad del cliente: agrégalo en su ficha.",
  DiscountBeyondLimit: "Un descuento supera el tope: pide Autorización.",
};

/** Usual reasons for a Discount beyond the Discount Limit. */
const DISCOUNT_REASONS = [
  "Cliente frecuente",
  "Producto con detalle",
  "Igualar precio",
];

/** How many search results show at once; typing narrows the rest. */
const HITS = 6;

/** A Layaway Line being agreed: its held price as the digits typed. */
type DraftLine = {
  productId: string;
  name: string;
  referencePrice: number;
  quantity: number;
  heldPrice: string;
};

const percent = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });

function price(line: DraftLine) {
  return Number(line.heldPrice || 0);
}

/** Typed money as digits only, twelve at most, which stay exact as integer pesos. */
function digits(value: string) {
  return value.replace(/\D/g, "").slice(0, 12);
}

const headerButton =
  "inline-flex size-11 items-center justify-center rounded-xl text-ink";
const badge =
  "inline-flex items-center gap-1 rounded-full px-2 text-[11px] leading-5 font-semibold";

/**
 * A new Layaway: a Customer with an identity document, and Layaway Lines
 * found by search, each at the price held for five months beside its
 * Reference Price. A Seller's Discount beyond the Discount Limit opens it
 * only once an Administrator authorizes it in person. It takes no money and
 * reserves no Stock: Installments pay it.
 */
export function OpenLayaway({
  onBack,
  onOpened,
}: {
  onBack: () => void;
  onOpened: (layaway: Layaway) => void;
}) {
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const { data: knownCustomers } = useLiveQuery((q) =>
    q.from({ customer: customersCollection }),
  );
  const { data: limits } = useLiveQuery((q) =>
    q.from({ limit: discountLimitCollection }),
  );
  const limit = limits[0]?.percent ?? 0;
  // The Administrator's own Discounts need no Authorization.
  const isSeller = useSession()?.actor.role === "seller";
  const customers = knownCustomers
    .toSorted(byName)
    .flatMap(({ id, details }) =>
      details?.identityDocument
        ? [{ id, name: details.name, document: details.identityDocument }]
        : [],
    );
  const search = useMemo(() => productSearch(products), [products]);
  const [query, setQuery] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [authorization, setAuthorization] =
    useState<GrantedAuthorization | null>(null);
  const [authorizing, setAuthorizing] = useState(false);
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const hits = query.trim() ? search(query).slice(0, HITS) : [];
  const total = layawayTotal(
    lines.map((line) => ({ quantity: line.quantity, heldPrice: price(line) })),
  );
  const beyondLimit = isSeller
    ? lines.filter(
        (line) =>
          price(line) > 0 &&
          beyondDiscountLimit(line.referencePrice, price(line), limit),
      )
    : [];

  function changeLines(next: DraftLine[]) {
    setLines(next);
    // Changed lines need a new Authorization.
    setAuthorization(null);
    setError(null);
  }

  function add(product: Product, referencePrice: number) {
    const index = lines.findIndex((line) => line.productId === product.id);
    const existing = lines[index];
    changeLines(
      existing
        ? lines.map((line, i) =>
            i === index ? { ...line, quantity: line.quantity + 1 } : line,
          )
        : [
            ...lines,
            {
              productId: product.id,
              name: product.details.name,
              referencePrice,
              quantity: 1,
              heldPrice: String(referencePrice),
            },
          ],
    );
    setQuery("");
  }

  function change(index: number, next: Partial<DraftLine>) {
    changeLines(
      lines.map((line, i) => (i === index ? { ...line, ...next } : line)),
    );
  }

  function submit() {
    if (lines.length === 0) {
      setError(MESSAGES.NoLines);
      return;
    }
    if (lines.some((line) => price(line) <= 0)) {
      setError(MESSAGES.PriceNotPositivePesos);
      return;
    }
    if (!customerId) {
      setError(MESSAGES.CustomerRequired);
      return;
    }
    if (beyondLimit.length > 0 && !authorization) {
      setAuthorizing(true);
      return;
    }
    void open(authorization);
  }

  async function open(granted: GrantedAuthorization | null) {
    setSaving(true);
    const actor = currentActor();
    const result = await openLayaway(
      devicePorts,
      granted ? { ...actor, authorization: granted.authorization } : actor,
      {
        customerId,
        lines: lines.map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
          heldPrice: price(line),
        })),
      },
    );
    setSaving(false);
    if (result.ok) onOpened(result.layaway);
    else setError(MESSAGES[result.error.kind]);
  }

  if (addingCustomer)
    return (
      <RecordCustomer
        onBack={() => setAddingCustomer(false)}
        onRecorded={(customer) => {
          setAddingCustomer(false);
          if (customer.details?.identityDocument) setCustomerId(customer.id);
          else setError(MESSAGES.IdentityDocumentMissing);
        }}
      />
    );

  return (
    <div className="flex min-h-svh flex-col">
      <header className="grid grid-cols-[44px_1fr_44px] items-center px-2 pt-0.5 pb-2">
        <button
          type="button"
          aria-label="Volver"
          className={headerButton}
          onClick={onBack}
        >
          <Icon name="back" />
        </button>
        <div className="text-center">
          <h1 className="text-base font-bold">Nuevo separado</h1>
          <p className="text-xs text-quiet">Guarda el precio por 5 meses</p>
        </div>
      </header>

      {authorizing ? (
        <AuthorizationSheet
          title={
            limit === 0
              ? "Este descuento pide Autorización"
              : `Este descuento supera el tope del ${limit} %`
          }
          reasons={DISCOUNT_REASONS}
          cancelLabel="Volver al separado"
          onAuthorized={(granted) => {
            setAuthorizing(false);
            setAuthorization(granted);
            void open(granted);
          }}
          onCancel={() => setAuthorizing(false)}
        >
          <ul className="flex flex-col gap-1.5">
            {beyondLimit.map((line) => (
              <li
                key={line.productId}
                className="flex items-center gap-3 rounded-xl bg-sunk px-3 py-2"
              >
                <span className="min-w-0 flex-1">
                  <strong className="block truncate text-sm">
                    {line.name}
                  </strong>
                  <span className="block text-xs text-quiet">
                    <s>{formatPesos(line.referencePrice)}</s> →{" "}
                    {formatPesos(price(line))}
                  </span>
                </span>
                <span className="rounded-full bg-warn-soft px-2 text-[12px] leading-5 font-semibold text-warn">
                  −
                  {percent.format(
                    discountPercent(line.referencePrice, price(line)),
                  )}{" "}
                  %
                </span>
              </li>
            ))}
          </ul>
        </AuthorizationSheet>
      ) : null}

      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 pt-1 pb-5">
        <section
          aria-labelledby="layaway-customer-title"
          className="flex flex-col gap-2 rounded-xl bg-surface p-3 shadow-[0_0_0_1px_var(--color-line)]"
        >
          <h2 id="layaway-customer-title" className="text-[13px] font-semibold">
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

        <label className="flex min-h-12 items-center gap-2 rounded-xl bg-surface pr-1 pl-3 shadow-[0_0_0_1px_var(--color-line)] focus-within:shadow-[0_0_0_2px_var(--color-brand)]">
          <span className="flex-none text-faint">
            <Icon name="search" />
          </span>
          <input
            type="search"
            aria-label="Buscar producto"
            placeholder="Buscar producto o referencia"
            autoComplete="off"
            enterKeyHint="search"
            className="h-[46px] min-w-0 flex-1 bg-transparent text-[15px] outline-none"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>

        {query.trim() ? (
          <section aria-label="Resultados">
            {hits.length === 0 ? (
              <p className="px-3 py-3 text-center text-[13px] text-quiet">
                Nada con «{query.trim()}».
              </p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {hits.map((product) => (
                  <Hit key={product.id} product={product} onAdd={add} />
                ))}
              </ul>
            )}
          </section>
        ) : null}

        <section aria-labelledby="layaway-lines-title">
          <h2
            id="layaway-lines-title"
            className="mb-2 text-[13px] font-semibold text-quiet"
          >
            Productos del separado
          </h2>
          {lines.length === 0 ? (
            <p className="px-3 py-5 text-center text-[13px] leading-[1.45] text-quiet">
              Busca los productos que el cliente separa.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {lines.map((line, index) => (
                <Line
                  key={line.productId}
                  line={line}
                  authorization={
                    !beyondLimit.includes(line)
                      ? "none"
                      : authorization
                        ? "granted"
                        : "needed"
                  }
                  onChange={(next) => change(index, next)}
                  onRemove={() =>
                    changeLines(lines.filter((_, i) => i !== index))
                  }
                />
              ))}
            </ul>
          )}
        </section>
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
          disabled={saving}
          // Stays tappable while incomplete, so the tap says what is missing.
          data-ready={lines.length > 0 && customerId !== ""}
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white data-[ready=false]:opacity-45"
          onClick={submit}
        >
          Abrir separado · {formatPesos(total)}
        </button>
      </footer>
    </div>
  );
}

/** A search result: a Product without a Reference Price cannot be held. */
function Hit({
  product,
  onAdd,
}: {
  product: Product;
  onAdd: (product: Product, referencePrice: number) => void;
}) {
  const { referencePrice } = product;
  const description = (
    <span className="min-w-0 flex-1">
      <strong className="block truncate text-sm">{product.details.name}</strong>
      <span className="mt-1 flex flex-wrap gap-1">
        <PriceBadge price={referencePrice} />
      </span>
    </span>
  );
  if (referencePrice === null)
    return (
      <li className="rounded-xl bg-surface px-3 py-2 shadow-[0_0_0_1px_var(--color-line)]">
        <div className="flex items-center gap-3">{description}</div>
        <p className="mt-1.5 text-xs leading-[1.45] text-bad">
          Sin precio de referencia: no se puede separar hasta que el
          Administrador lo fije.
        </p>
      </li>
    );
  return (
    <li>
      <button
        type="button"
        className="flex min-h-12 w-full items-center gap-3 rounded-xl bg-surface px-3 py-2 text-left shadow-[0_0_0_1px_var(--color-line)]"
        onClick={() => onAdd(product, referencePrice)}
      >
        {description}
        <span className="text-[13px] font-semibold text-brand">Agregar</span>
      </button>
    </li>
  );
}

/** A Layaway Line: quantity, held unit price, and its Discount as a percentage. */
function Line({
  line,
  authorization,
  onChange,
  onRemove,
}: {
  line: DraftLine;
  authorization: "none" | "needed" | "granted";
  onChange: (next: Partial<DraftLine>) => void;
  onRemove: () => void;
}) {
  const held = price(line);
  const off = held ? discountPercent(line.referencePrice, held) : 0;
  const stepper =
    "inline-flex size-9 items-center justify-center rounded-lg bg-sunk disabled:opacity-45";
  return (
    <li className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]">
      <div className="flex items-start gap-2">
        <strong className="min-w-0 flex-1 text-sm">{line.name}</strong>
        <button
          type="button"
          aria-label={`Quitar ${line.name}`}
          className="inline-flex size-9 flex-none items-center justify-center rounded-lg text-quiet"
          onClick={onRemove}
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
            className={stepper}
            onClick={() => onChange({ quantity: line.quantity - 1 })}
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
            className={stepper}
            onClick={() => onChange({ quantity: line.quantity + 1 })}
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
              onChange({ heldPrice: digits(event.target.value) })
            }
          />
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1">
        <span className="text-xs text-quiet">
          Referencia {formatPesos(line.referencePrice)}
          {line.quantity > 1 ? " c/u" : ""}
        </span>
        {off > 0 && authorization === "needed" ? (
          <span className={`${badge} bg-warn-soft text-warn`}>
            <Icon name="shield" size={14} />
            Descuento {percent.format(off)} % · pide Autorización
          </span>
        ) : off > 0 && authorization === "granted" ? (
          <span className={`${badge} bg-ok-soft text-ok`}>
            <Icon name="shield" size={14} />
            Descuento {percent.format(off)} % · autorizado
          </span>
        ) : off > 0 ? (
          <span className={`${badge} bg-sunk text-quiet`}>
            Descuento {percent.format(off)} %
          </span>
        ) : off < 0 ? (
          <span className={`${badge} bg-sunk text-quiet`}>
            {percent.format(-off)} % sobre la referencia
          </span>
        ) : null}
      </div>
    </li>
  );
}
