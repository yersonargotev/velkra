import { useLiveQuery } from "@tanstack/react-db";
import { useMemo, useState } from "react";

import {
  normalizeSerial,
  type Product,
  productSearch,
} from "@velkra/core/catalog";
import { discountPercent } from "@velkra/core/sales";
import { Icon } from "@velkra/ui/components/icon";
import { formatDigits, formatPesos } from "@velkra/ui/lib/format";

import {
  productsCollection,
  stockCollection,
} from "../../../adapters/products-collection";
import { useSession } from "../../../adapters/session";
import { PriceBadge, StockBadge } from "../../catalog/product-list";
import { SerialFields } from "../../catalog/serial-fields";
import { ReferencePriceForm } from "../../catalog/set-reference-price";
import {
  digits,
  draftDiscounts,
  type DraftLine,
  draftTotal,
  formatPercent,
  linePrice,
  unitCount,
  unitsLabel,
  withQuantity,
} from "./draft";

/** How many search results show at once; typing narrows the rest. */
const HITS = 6;

const badge =
  "inline-flex items-center gap-1 rounded-full px-2 text-[11px] leading-5 font-semibold";

/** Whether a line's Discount needs an Administrator's Authorization, and has it. */
type LineAuthorization = "none" | "needed" | "granted";

/** Brand, reference, and color, as one line. */
function identityLine(product: Product) {
  const { brand, reference, color } = product.details;
  return [product.category?.name, brand, reference, color]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Step 1 of a Sale: the User adds Sale Lines by search, sets each quantity
 * and the unit price agreed with the Customer, and sees each Discount as a
 * percentage of the Reference Price, marked when a Seller's goes beyond the
 * Discount Limit. Each unit of a Serialized Product takes its serial, typed
 * or chosen from those in Stock; a serial typed in the search finds its
 * Product. Stock is shown, never enforced.
 */
export function ProductsStep({
  lines,
  beyondLimit,
  authorized,
  error,
  onLines,
  onCharge,
}: {
  lines: DraftLine[];
  /** The Discount Limit, as a percentage. */
  /** The Products of the lines that need an Authorization. */
  beyondLimit: ReadonlySet<string>;
  /** Whether the Administrator authorized them. */
  authorized: boolean;
  error: string | null;
  onLines: (lines: DraftLine[]) => void;
  onCharge: () => void;
}) {
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const { data: stock } = useLiveQuery((q) =>
    q.from({ stock: stockCollection }),
  );
  const isAdministrator = useSession()?.actor.role === "administrator";
  const quantities = new Map(stock.map((s) => [s.productId, s.quantity]));
  const inStock = useMemo(
    () => new Map(stock.map((s) => [s.productId, s.serials])),
    [stock],
  );
  // Indexed only when the Products or their serials change, so typing only
  // scans the index.
  const search = useMemo(
    () => productSearch(products, inStock),
    [products, inStock],
  );
  const [query, setQuery] = useState("");
  const typedSerial = normalizeSerial(query);
  const hits = query.trim() ? search(query).slice(0, HITS) : [];
  const total = draftTotal(lines);
  const discounts = draftDiscounts(lines);
  const authorizationOf = (line: DraftLine): LineAuthorization =>
    !beyondLimit.has(line.productId)
      ? "none"
      : authorized
        ? "granted"
        : "needed";

  /** Adds a unit, with the serial found by the search if there is one. */
  function add(product: Product, referencePrice: number, serial?: string) {
    const index = lines.findIndex((line) => line.productId === product.id);
    const line = lines[index] ?? {
      productId: product.id,
      name: product.details.name,
      referencePrice,
      quantity: 0,
      unitPrice: String(referencePrice),
      serialized: product.serialized,
      serials: [],
      pendingDelivery: false,
    };
    const added = withQuantity(line, line.quantity + 1);
    if (serial && added.serialized && !line.serials.includes(serial))
      added.serials[added.quantity - 1] = serial;
    onLines(
      index === -1
        ? [...lines, added]
        : lines.map((current, i) => (i === index ? added : current)),
    );
    setQuery("");
  }

  function change(index: number, next: Partial<DraftLine>) {
    onLines(
      lines.map((line, i) => {
        if (i !== index) return line;
        const changed = { ...line, ...next };
        return next.quantity === undefined
          ? changed
          : withQuantity(line, next.quantity);
      }),
    );
  }

  return (
    <>
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 pt-1 pb-5">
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
                  <Hit
                    key={product.id}
                    product={product}
                    quantity={quantities.get(product.id)}
                    serial={inStock
                      .get(product.id)
                      ?.find((serial) => serial === typedSerial)}
                    isAdministrator={isAdministrator}
                    onAdd={add}
                  />
                ))}
              </ul>
            )}
          </section>
        ) : null}

        <section aria-labelledby="sale-lines-title">
          <h2
            id="sale-lines-title"
            className="mb-2 text-[13px] font-semibold text-quiet"
          >
            Productos de la venta
          </h2>
          {lines.length === 0 ? (
            <p className="px-3 py-5 text-center text-[13px] leading-[1.45] text-quiet">
              Busca los productos que se llevan.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {lines.map((line, index) => (
                <Line
                  key={line.productId}
                  line={line}
                  authorization={authorizationOf(line)}
                  quantity={quantities.get(line.productId)}
                  inStock={inStock.get(line.productId) ?? []}
                  onChange={(next) => change(index, next)}
                  onRemove={() => onLines(lines.filter((_, i) => i !== index))}
                />
              ))}
            </ul>
          )}
        </section>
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
        <div className="flex items-center gap-3">
          <p className="flex min-w-0 flex-1 flex-col">
            <span className="text-xs text-quiet">
              {unitsLabel(unitCount(lines))}
              {discounts ? ` · desc. ${formatPesos(discounts)}` : ""}
            </span>
            <strong className="text-lg">{formatPesos(total)}</strong>
          </p>
          <button
            type="button"
            // Stays tappable while empty, so the tap says what is missing.
            data-ready={lines.length > 0}
            className="inline-flex min-h-12 flex-none items-center justify-center gap-1 rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white data-[ready=false]:opacity-45"
            onClick={onCharge}
          >
            Cobrar
            <Icon name="chev" size={18} />
          </button>
        </div>
      </footer>
    </>
  );
}

/**
 * A search result. A Product without a Reference Price cannot be added: the
 * Administrator sets its price right there, a Seller asks her to. Found by a
 * serial in Stock, it is added with that serial.
 */
function Hit({
  product,
  quantity,
  serial,
  isAdministrator,
  onAdd,
}: {
  product: Product;
  quantity: number | null | undefined;
  serial: string | undefined;
  isAdministrator: boolean;
  onAdd: (product: Product, referencePrice: number, serial?: string) => void;
}) {
  const { referencePrice } = product;
  const description = (
    <span className="min-w-0 flex-1">
      <strong className="block truncate text-sm">{product.details.name}</strong>
      <span className="block truncate text-xs text-quiet">
        {identityLine(product)}
      </span>
      {serial ? (
        <span className="block truncate font-mono text-xs text-quiet">
          Serial {serial} en Stock
        </span>
      ) : null}
      <span className="mt-1 flex flex-wrap gap-1">
        <StockBadge quantity={quantity} />
        <PriceBadge price={referencePrice} />
      </span>
    </span>
  );
  if (referencePrice !== null)
    return (
      <li>
        <button
          type="button"
          className="flex min-h-12 w-full items-center gap-3 rounded-xl bg-surface px-3 py-2 text-left shadow-[0_0_0_1px_var(--color-line)]"
          onClick={() => onAdd(product, referencePrice, serial)}
        >
          {description}
          <span className="text-[13px] font-semibold text-brand">Agregar</span>
        </button>
      </li>
    );
  return (
    <li className="rounded-xl bg-surface px-3 py-2 shadow-[0_0_0_1px_var(--color-line)]">
      <div className="flex items-center gap-3">{description}</div>
      {isAdministrator ? (
        <div className="mt-2">
          <ReferencePriceForm
            product={product}
            onSet={(price) => onAdd(product, price)}
          />
        </div>
      ) : (
        <p className="mt-1.5 text-xs leading-[1.45] text-bad">
          Sin precio de referencia: no se puede vender hasta que el
          Administrador lo fije.
        </p>
      )}
    </li>
  );
}

/**
 * A Sale Line: quantity, agreed unit price, and its Discount as a percentage;
 * for a Serialized Product, each unit's serial.
 */
function Line({
  line,
  authorization,
  quantity,
  inStock,
  onChange,
  onRemove,
}: {
  line: DraftLine;
  authorization: LineAuthorization;
  quantity: number | null | undefined;
  /** The Product's known serials in Stock. */
  inStock: string[];
  onChange: (next: Partial<DraftLine>) => void;
  onRemove: () => void;
}) {
  const price = linePrice(line);
  const off = price ? discountPercent(line.referencePrice, price) : 0;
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
            aria-label={`Precio acordado de ${line.name}`}
            inputMode="numeric"
            autoComplete="off"
            placeholder="0"
            className="h-11 min-w-0 flex-1 bg-transparent text-[16px] font-semibold outline-0"
            value={formatDigits(line.unitPrice)}
            onChange={(event) =>
              onChange({ unitPrice: digits(event.target.value) })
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
            Descuento {formatPercent(off)} % · pide Autorización
          </span>
        ) : off > 0 && authorization === "granted" ? (
          <span className={`${badge} bg-ok-soft text-ok`}>
            <Icon name="shield" size={14} />
            Descuento {formatPercent(off)} % · autorizado
          </span>
        ) : off > 0 ? (
          <span className={`${badge} bg-sunk text-quiet`}>
            Descuento {formatPercent(off)} %
          </span>
        ) : off < 0 ? (
          <span className={`${badge} bg-sunk text-quiet`}>
            {formatPercent(-off)} % sobre la referencia
          </span>
        ) : null}
        <span className="ml-auto">
          <StockBadge quantity={quantity} />
        </span>
      </div>
      {line.serialized ? (
        <UnitSerials
          line={line}
          inStock={inStock}
          onSerials={(serials) => onChange({ serials })}
        />
      ) : null}
      <div className="mt-2 flex items-center gap-2 border-t border-line pt-2">
        <label className="flex min-h-10 flex-1 items-center gap-2 text-[13px] font-semibold">
          <input
            type="checkbox"
            aria-label={`Se entrega después: ${line.name}`}
            className="size-5 flex-none accent-brand"
            checked={line.pendingDelivery}
            onChange={(event) =>
              onChange({ pendingDelivery: event.target.checked })
            }
          />
          Se entrega después
        </label>
        {line.pendingDelivery ? (
          <span
            className={`${badge} inline-flex items-center gap-1 bg-sunk text-quiet`}
          >
            <Icon name="truck" size={14} />
            Pendiente
          </span>
        ) : null}
      </div>
    </li>
  );
}

/**
 * The serial of each unit of a Serialized Product, typed or chosen from the
 * serials in Stock; the Sale is not confirmed while one is missing.
 */
function UnitSerials({
  line,
  inStock,
  onSerials,
}: {
  line: DraftLine;
  inStock: string[];
  onSerials: (serials: string[]) => void;
}) {
  const used = new Set(line.serials.map(normalizeSerial));
  const available = inStock.filter((serial) => !used.has(serial));
  const blank = line.serials.findIndex((serial) => !normalizeSerial(serial));
  return (
    <div className="mt-2 flex flex-col gap-1.5">
      <SerialFields
        name={line.name}
        serials={line.serials}
        placeholder="Serial de la unidad"
        onSerials={onSerials}
      />
      {blank !== -1 && available.length > 0 ? (
        <fieldset className="flex flex-wrap gap-1">
          <legend className="sr-only">Seriales en Stock de {line.name}</legend>
          {available.slice(0, 8).map((serial) => (
            <button
              key={serial}
              type="button"
              aria-label={`Usar serial ${serial}`}
              className="min-h-8 rounded-full bg-sunk px-2.5 font-mono text-[12px] font-semibold"
              onClick={() =>
                onSerials(
                  line.serials.map((current, i) =>
                    i === blank ? serial : current,
                  ),
                )
              }
            >
              {serial}
            </button>
          ))}
        </fieldset>
      ) : null}
      <p className="text-xs leading-[1.45] text-quiet">
        Serializado: cada unidad se vende con su serial.
      </p>
    </div>
  );
}
