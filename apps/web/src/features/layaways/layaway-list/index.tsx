import { useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import { layawayState } from "@velkra/core/layaways";
import { Icon } from "@velkra/ui/components/icon";
import { formatCalendarDate, formatPesos } from "@velkra/ui/lib/format";

import { customersCollection } from "../../../adapters/customers-collection";
import { layawaysCollection } from "../../../adapters/layaways-collection";
import { productsCollection } from "../../../adapters/products-collection";
import { LayawayStateBadge } from "../layaway-summary";
import { productsLine } from "../layaway-summary/labels";

/**
 * The Layaways screen: every Layaway this Device knows, the newest first, with
 * its Customer, products, state, balance, and hold date.
 */
export function LayawayList({
  onBack,
  onNew,
  onOpen,
}: {
  onBack: () => void;
  onNew: () => void;
  onOpen: (layawayId: string) => void;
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
  const [now] = useState(() => new Date());
  const names = new Map(
    products.map((product) => [product.id, product.details.name]),
  );
  const customerNames = new Map(
    customers.map((customer) => [
      customer.id,
      customer.details?.name ?? "Cliente anonimizado",
    ]),
  );
  const newest = layaways.toSorted(
    (a, b) => b.openedAt.getTime() - a.openedAt.getTime(),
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
          <h1 className="text-base font-bold">Separados</h1>
          <p className="text-xs text-quiet">Precios guardados por 5 meses</p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-4 px-4 pt-1 pb-8">
        <button
          type="button"
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white"
          onClick={onNew}
        >
          <Icon name="plus" size={18} />
          Nuevo separado
        </button>

        <section aria-labelledby="layaways-title">
          <h2
            id="layaways-title"
            className="mb-2 text-[13px] font-semibold text-quiet"
          >
            Separados de la tienda
          </h2>
          {isReady && newest.length === 0 ? (
            <p className="px-3 py-5 text-center text-[13px] leading-[1.45] text-quiet">
              Aún no hay separados.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {newest.map((layaway) => {
                const customer =
                  customerNames.get(layaway.customerId) ?? "Cliente";
                const state = layawayState(layaway, now);
                return (
                  <li key={layaway.id}>
                    <button
                      type="button"
                      aria-label={`Separado de ${customer}`}
                      className="flex min-h-14 w-full items-center gap-3 rounded-xl bg-surface px-3 py-[11px] text-left shadow-[0_0_0_1px_var(--color-line)]"
                      onClick={() => onOpen(layaway.id)}
                    >
                      <span className="min-w-0 flex-1">
                        <strong className="block truncate text-sm">
                          {customer}
                        </strong>
                        <span className="block truncate text-xs text-quiet">
                          {productsLine(
                            layaway,
                            (id) => names.get(id) ?? "Producto",
                          )}
                        </span>
                        <span className="block text-xs text-quiet">
                          {state === "completed"
                            ? `Convertido en venta · ${formatPesos(layaway.total)}`
                            : state === "cancelled"
                              ? `Cancelado · abonado ${formatPesos(layaway.paid)}`
                              : state === "paidInFull"
                                ? `Pagado ${formatPesos(layaway.total)}`
                                : `Saldo ${formatPesos(layaway.balance)} · hasta ${formatCalendarDate(layaway.holdUntil)}`}
                        </span>
                      </span>
                      <LayawayStateBadge state={state} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
