import { useLiveQuery } from "@tanstack/react-db";

import {
  countingProgressCollection,
  productsCollection,
} from "../../../adapters/products-collection";

const badge = "rounded-full px-2 text-[11px] leading-5 font-semibold";

/**
 * Home's counting progress: how much of the catalog is counted, and the
 * Uncounted Products that were sold or received, which matter most to count.
 */
export function CountingProgress({
  onCount,
}: {
  onCount: (productId: string) => void;
}) {
  const { data: progress } = useLiveQuery((q) =>
    q.from({ progress: countingProgressCollection }),
  );
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const current = progress[0];
  if (!current) return null;
  const { counted, total, suggested } = current;
  const names = new Map(products.map((p) => [p.id, p.details.name]));

  return (
    <section
      aria-labelledby="counting-title"
      className="rounded-xl bg-surface px-3.5 py-3 shadow-[0_0_0_1px_var(--color-line)]"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2
            id="counting-title"
            className="text-[11px] font-semibold tracking-wide text-quiet uppercase"
          >
            Conteo de Stock
          </h2>
          <strong className="block text-[15px]">
            {counted} de {total}{" "}
            {total === 1 ? "producto contado" : "productos contados"}
          </strong>
        </div>
        <span className={`${badge} bg-sunk text-quiet`}>
          {total - counted} sin contar
        </span>
      </div>
      <progress
        aria-label="Productos contados"
        className="mt-2 h-2 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-sunk [&::-webkit-progress-value]:bg-brand"
        value={counted}
        max={Math.max(total, 1)}
      />
      <p className="mt-2 text-xs leading-[1.45] text-quiet">
        Sin contar no es cero: esos productos se venden y su primer conteo fija
        el Stock.
      </p>
      {suggested.length > 0 ? (
        <div className="mt-3">
          <h3 className="mb-1.5 text-[13px] font-semibold">Conviene contar</h3>
          <ul className="flex flex-col gap-1.5">
            {suggested.slice(0, 5).map(({ productId, moved }) => {
              const name = names.get(productId) ?? "Producto";
              return (
                <li key={productId} className="flex items-center gap-3">
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate text-sm">{name}</strong>
                    <span className="block text-xs text-quiet">
                      {moved === 1
                        ? "1 unidad vendida o recibida sin contar"
                        : `${moved} unidades vendidas o recibidas sin contar`}
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label={`Contar ${name}`}
                    className="min-h-9 flex-none rounded-full bg-sunk px-[13px] text-[13px] font-semibold"
                    onClick={() => onCount(productId)}
                  >
                    Contar
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
