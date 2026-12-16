import { useLiveQuery } from "@tanstack/react-db";
import { useMemo, useState } from "react";

import { type Product, productSearch } from "@velkra/core/catalog";
import { findSoldSerials } from "@velkra/core/sales";
import { Icon } from "@velkra/ui/components/icon";
import {
  formatBogotaDateTime,
  formatDigits,
  formatPesos,
} from "@velkra/ui/lib/format";

import {
  productsCollection,
  stockCollection,
} from "../../../adapters/products-collection";
import { salesCollection } from "../../../adapters/sales-collection";
import { useSession } from "../../../adapters/session";
import { useUserName } from "../../../adapters/users-collection";

const badge = "rounded-full px-2 text-[11px] leading-5 font-semibold";

/** How many Products the list shows at once; typing narrows the rest. */
const SHOWN = 50;

/** How many sold units a serial typed lists at once. */
const SOLD_SHOWN = 5;

/** A count grouped by thousands, as in "5.000". */
const grouped = (count: number) => formatDigits(String(count));

const productCount = (count: number) =>
  count === 1 ? "1 producto" : `${grouped(count)} productos`;

/** How many Products a typed query found; nothing while none is typed. */
function searchSummary(query: string, found: number) {
  if (!query.trim()) return null;
  if (found === 0) return `Nada coincide con «${query.trim()}».`;
  return found === 1
    ? "1 producto encontrado"
    : `${productCount(found)} encontrados`;
}

/** Brand, reference, and color, as one line. */
function identityLine(product: Product) {
  const { brand, reference, color } = product.details;
  return [brand, reference, color].filter(Boolean).join(" · ");
}

/**
 * A Product's Stock, as a badge: an Uncounted Product reads "Sin contar",
 * never zero, and negative Stock is red.
 */
export function StockBadge({
  quantity,
}: {
  quantity: number | null | undefined;
}) {
  if (quantity === null || quantity === undefined)
    return <span className={`${badge} bg-sunk text-quiet`}>Sin contar</span>;
  // Negative Stock is a discrepancy to investigate: it shows in red.
  if (quantity < 0)
    return (
      <span className={`${badge} bg-bad-soft text-bad`}>
        {quantity} en Stock
      </span>
    );
  return (
    <span className={`${badge} bg-sunk text-quiet`}>{quantity} en Stock</span>
  );
}

/** Its Reference Price, or "Sin precio" until the Administrator sets it. */
export function PriceBadge({ price }: { price: number | null }) {
  if (price === null)
    return <span className={`${badge} bg-bad-soft text-bad`}>Sin precio</span>;
  return <span className={`${badge} bg-sunk`}>{formatPesos(price)}</span>;
}

/**
 * The Products screen: every Product this Device knows, by name, with its
 * Stock and Reference Price, and one search box that finds them offline by
 * name, brand, reference, color, Category, or serial. A sold unit's serial
 * also lists its Sale. The Administrator also reaches the Categories.
 */
export function ProductList({
  notice,
  onBack,
  onNew,
  onOpen,
  onOpenSale,
  onCategories,
}: {
  notice: string | undefined;
  onBack: () => void;
  onNew: () => void;
  onOpen: (productId: string) => void;
  onOpenSale: (saleId: string) => void;
  onCategories: () => void;
}) {
  const { data: products, isReady } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const { data: stock } = useLiveQuery((q) =>
    q.from({ stock: stockCollection }),
  );
  const { data: sales } = useLiveQuery((q) =>
    q.from({ sale: salesCollection }),
  );
  const quantities = new Map(stock.map((s) => [s.productId, s.quantity]));
  // Indexed only when the Products or their units change, so typing only
  // scans the index. Each Product is found by its units' serials, in Stock
  // or sold.
  const search = useMemo(() => {
    const serials = new Map(stock.map((s) => [s.productId, [...s.serials]]));
    for (const sale of sales)
      for (const line of sale.lines)
        serials.get(line.productId)?.push(...line.serials);
    return productSearch(
      products.toSorted((a, b) =>
        a.details.name.localeCompare(b.details.name, "es"),
      ),
      serials,
    );
  }, [products, stock, sales]);
  const [query, setQuery] = useState("");
  const found = search(query);
  const sold = findSoldSerials(sales, query);
  const summary = searchSummary(query, found.length);
  const session = useSession();
  const userName = useUserName();
  const names = new Map(products.map((p) => [p.id, p.details.name]));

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
          <h1 className="text-base font-bold">Productos</h1>
          <p className="text-xs text-quiet">{productCount(products.length)}</p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-4 px-4 pt-1 pb-8">
        {notice ? (
          <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
            {notice}
          </output>
        ) : null}
        <div className="flex gap-2">
          <button
            type="button"
            className="inline-flex min-h-12 flex-1 items-center justify-center rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white"
            onClick={onNew}
          >
            Nuevo producto
          </button>
          {session?.actor.role === "administrator" ? (
            <button
              type="button"
              className="inline-flex min-h-12 flex-none items-center justify-center rounded-xl bg-surface px-4 text-[14px] font-semibold shadow-[0_0_0_1px_var(--color-line)]"
              onClick={onCategories}
            >
              Categorías
            </button>
          ) : null}
        </div>

        <label className="flex min-h-12 items-center gap-2 rounded-xl bg-surface pr-1 pl-3 shadow-[0_0_0_1px_var(--color-line)] focus-within:shadow-[0_0_0_2px_var(--color-brand)]">
          <span className="flex-none text-faint">
            <Icon name="search" />
          </span>
          <input
            type="search"
            aria-label="Buscar productos"
            placeholder="Nombre, marca, referencia, color, categoría o serial"
            autoComplete="off"
            enterKeyHint="search"
            className="h-[46px] min-w-0 flex-1 bg-transparent text-[15px] outline-none"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>

        {sold.length > 0 ? (
          <section aria-labelledby="sold-title">
            <h2
              id="sold-title"
              className="mb-2 text-[13px] font-semibold text-quiet"
            >
              Seriales vendidos
            </h2>
            <ul className="flex flex-col gap-1.5">
              {sold.slice(0, SOLD_SHOWN).map(({ serial, productId, sale }) => (
                <li key={`${sale.id}:${productId}:${serial}`}>
                  <button
                    type="button"
                    className="flex min-h-14 w-full items-center gap-3 rounded-xl bg-surface px-3 py-[11px] text-left shadow-[0_0_0_1px_var(--color-line)]"
                    onClick={() => onOpenSale(sale.id)}
                  >
                    <span className="grid size-[34px] flex-none place-items-center rounded-[10px] bg-sunk">
                      <Icon name="cart" size={18} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <strong className="block truncate font-mono text-sm">
                        Serial {serial}
                      </strong>
                      <span className="block truncate text-xs text-quiet">
                        {names.get(productId) ?? "Producto"} · vendido por{" "}
                        {userName(sale.recordedBy)} ·{" "}
                        {formatBogotaDateTime(sale.recordedAt)}
                      </span>
                    </span>
                    <span className="text-[13px] font-semibold text-brand">
                      Ver venta
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section aria-labelledby="catalog-title">
          <h2
            id="catalog-title"
            className="mb-2 text-[13px] font-semibold text-quiet"
          >
            Catálogo
          </h2>
          {summary ? (
            <p className="mb-2 text-[13px] text-quiet">{summary}</p>
          ) : null}
          {isReady && products.length === 0 ? (
            <p className="px-3 py-5 text-center text-[13px] leading-[1.45] text-quiet">
              Aún no hay productos.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {found.slice(0, SHOWN).map((product) => (
                <li key={product.id}>
                  <button
                    type="button"
                    className="flex min-h-14 w-full items-center gap-3 rounded-xl bg-surface px-3 py-[11px] text-left shadow-[0_0_0_1px_var(--color-line)]"
                    onClick={() => onOpen(product.id)}
                  >
                    <span className="grid size-[34px] flex-none place-items-center rounded-[10px] bg-sunk">
                      <Icon name="box" size={18} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <strong className="block truncate text-sm">
                        {product.details.name}
                      </strong>
                      <span className="block truncate text-xs text-quiet">
                        {[product.category?.name, identityLine(product)]
                          .filter(Boolean)
                          .join(" · ") || "Sin marca, referencia ni color"}
                      </span>
                      <span className="mt-1 flex flex-wrap gap-1">
                        <StockBadge quantity={quantities.get(product.id)} />
                        <PriceBadge price={product.referencePrice} />
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {found.length > SHOWN ? (
            <p className="px-3 pt-3 text-center text-[13px] leading-[1.45] text-quiet">
              Se muestran {SHOWN} de {grouped(found.length)}. Escribe para
              encontrar el resto.
            </p>
          ) : null}
        </section>
      </div>
    </div>
  );
}
