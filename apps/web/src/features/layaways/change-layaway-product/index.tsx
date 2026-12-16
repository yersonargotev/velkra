import { useLiveQuery } from "@tanstack/react-db";
import { useMemo, useState } from "react";

import { type Product, productSearch } from "@velkra/core/catalog";
import {
  changeLayawayProduct,
  type ChangeLayawayProductError,
  type Layaway,
} from "@velkra/core/layaways";
import { Icon } from "@velkra/ui/components/icon";
import { formatPesos } from "@velkra/ui/lib/format";

import { customersCollection } from "../../../adapters/customers-collection";
import { devicePorts } from "../../../adapters/device-ports";
import { layawaysCollection } from "../../../adapters/layaways-collection";
import { productsCollection } from "../../../adapters/products-collection";
import { currentActor } from "../../../adapters/session";
import { PriceBadge } from "../../catalog/product-list";

const MESSAGES: Record<ChangeLayawayProductError["kind"], string> = {
  LayawayNotFound: "Ese separado no existe en este teléfono.",
  LineNotFound: "Ese producto ya no está en el separado.",
  QuantityNotWholeNumber: "La cantidad es un número entero.",
  ProductNotFound: "Ese producto no existe en este teléfono.",
  ReferencePriceMissing:
    "Ese producto no tiene precio de referencia: el Administrador debe fijarlo.",
  SameProduct: "Elige un producto distinto.",
  LayawayCompleted: "El separado ya se convirtió en venta.",
  LayawayCancelled: "El separado está cancelado.",
};

/** How many search results show at once; typing narrows the rest. */
const HITS = 6;

const stepper =
  "inline-flex size-9 items-center justify-center rounded-lg bg-sunk disabled:opacity-45";

/**
 * A Product Change on a Layaway: one line is replaced with a different
 * product, found by search and held at its Reference Price. The money paid
 * stays on the Layaway; what it exceeds the new total by becomes a pending
 * Refund. The hold date does not change.
 */
export function ChangeLayawayProduct({
  layawayId,
  lineIndex,
  onBack,
  onChanged,
}: {
  layawayId: string;
  lineIndex: number;
  onBack: () => void;
  onChanged: (layaway: Layaway) => void;
}) {
  const { data: layaways, isReady } = useLiveQuery((q) =>
    q.from({ layaway: layawaysCollection }),
  );
  const { data: customers } = useLiveQuery((q) =>
    q.from({ customer: customersCollection }),
  );
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const search = useMemo(() => productSearch(products), [products]);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<{
    product: Product;
    referencePrice: number;
  } | null>(null);
  const [quantity, setQuantity] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const layaway = layaways.find(({ id }) => id === layawayId);
  const customer = customers.find(({ id }) => id === layaway?.customerId);
  const line = layaway?.lines[lineIndex];
  const names = new Map(products.map((p) => [p.id, p.details.name]));
  const lineName = line ? (names.get(line.productId) ?? "Producto") : "";
  const units = quantity ?? line?.quantity ?? 1;
  const hits = query.trim()
    ? search(query)
        .filter((product) => product.id !== line?.productId)
        .slice(0, HITS)
    : [];
  const total =
    layaway && line
      ? layaway.total -
        line.quantity * line.heldPrice +
        (chosen
          ? units * chosen.referencePrice
          : line.quantity * line.heldPrice)
      : 0;
  const paid = layaway?.paid ?? 0;

  async function submit() {
    if (!chosen) {
      setError("Busca y elige el producto nuevo.");
      return;
    }
    setSaving(true);
    const result = await changeLayawayProduct(devicePorts, currentActor(), {
      layawayId,
      lineIndex,
      productId: chosen.product.id,
      quantity: units,
    });
    setSaving(false);
    if (result.ok) onChanged(result.layaway);
    else setError(MESSAGES[result.error.kind]);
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
          <h1 className="text-base font-bold">Cambiar producto</h1>
          <p className="text-xs text-quiet">
            {customer?.details?.name ?? "Cliente"}
          </p>
        </div>
      </header>

      {layaway && line ? (
        <>
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 pt-1 pb-5">
            <section
              aria-label="Producto que sale"
              className="rounded-xl bg-sunk px-3 py-[11px]"
            >
              <span className="block text-xs text-quiet">
                Sale del separado
              </span>
              <strong className="block text-sm">{lineName}</strong>
              <span className="block text-[13px] text-quiet">
                {line.quantity} x {formatPesos(line.heldPrice)} ·{" "}
                {formatPesos(line.quantity * line.heldPrice)}
              </span>
            </section>

            <label className="flex min-h-12 items-center gap-2 rounded-xl bg-surface pr-1 pl-3 shadow-[0_0_0_1px_var(--color-line)] focus-within:shadow-[0_0_0_2px_var(--color-brand)]">
              <span className="flex-none text-faint">
                <Icon name="search" />
              </span>
              <input
                type="search"
                aria-label="Buscar producto"
                placeholder="Buscar el producto nuevo"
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
                        onChoose={(referencePrice) => {
                          setChosen({ product, referencePrice });
                          setQuery("");
                          setError(null);
                        }}
                      />
                    ))}
                  </ul>
                )}
              </section>
            ) : null}

            {chosen ? (
              <section
                aria-label="Producto que entra"
                className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
              >
                <span className="block text-xs text-quiet">
                  Entra al separado
                </span>
                <strong className="block text-sm">
                  {chosen.product.details.name}
                </strong>
                <div className="mt-2 flex items-center gap-3">
                  <span className="flex flex-none items-center gap-2">
                    <button
                      type="button"
                      aria-label={`Menos ${chosen.product.details.name}`}
                      disabled={units <= 1}
                      className={stepper}
                      onClick={() => setQuantity(units - 1)}
                    >
                      <Icon name="minus" size={16} />
                    </button>
                    <output
                      aria-label={`Cantidad de ${chosen.product.details.name}`}
                      className="min-w-6 text-center text-[15px] font-semibold"
                    >
                      {units}
                    </output>
                    <button
                      type="button"
                      aria-label={`Más ${chosen.product.details.name}`}
                      className={stepper}
                      onClick={() => setQuantity(units + 1)}
                    >
                      <Icon name="plus" size={16} />
                    </button>
                  </span>
                  <span className="flex-1 text-right text-[13px]">
                    {units} x {formatPesos(chosen.referencePrice)} ·{" "}
                    {formatPesos(units * chosen.referencePrice)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-quiet">
                  Al precio de referencia.
                </p>
              </section>
            ) : null}

            <section
              aria-label="Después del cambio"
              className="flex flex-col gap-1 rounded-xl bg-surface p-3 text-[13px] shadow-[0_0_0_1px_var(--color-line)]"
            >
              <p className="flex justify-between">
                <span className="text-quiet">Total del separado</span>
                <span>
                  {formatPesos(layaway.total)} → {formatPesos(total)}
                </span>
              </p>
              <p className="flex justify-between">
                <span className="text-quiet">Abonado</span>
                <span>{formatPesos(paid)}</span>
              </p>
              <p className="flex justify-between text-[15px]">
                <span className="text-quiet">Nuevo saldo</span>
                <strong>{formatPesos(Math.max(0, total - paid))}</strong>
              </p>
              {paid > total ? (
                <p className="font-medium text-warn">
                  Reembolso pendiente: {formatPesos(paid - total)}.
                </p>
              ) : null}
              <p className="text-xs leading-[1.45] text-quiet">
                Lo abonado queda en el separado; la fecha no cambia.
              </p>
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
            <button
              type="button"
              disabled={saving}
              data-ready={chosen !== null}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white data-[ready=false]:opacity-45"
              onClick={() => void submit()}
            >
              Cambiar producto
            </button>
          </footer>
        </>
      ) : isReady ? (
        <p className="px-4 py-5 text-center text-[13px] text-quiet">
          Ese producto del separado no existe en este teléfono.
        </p>
      ) : null}
    </div>
  );
}

/** A search result: a Product without a Reference Price cannot be held. */
function Hit({
  product,
  onChoose,
}: {
  product: Product;
  onChoose: (referencePrice: number) => void;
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
        onClick={() => onChoose(referencePrice)}
      >
        {description}
        <span className="text-[13px] font-semibold text-brand">Elegir</span>
      </button>
    </li>
  );
}
