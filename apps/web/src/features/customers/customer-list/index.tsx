import { useLiveQuery } from "@tanstack/react-db";

import { byName } from "@velkra/core/customers";
import { Icon } from "@velkra/ui/components/icon";

import { customersCollection } from "../../../adapters/customers-collection";

/** The Customers screen: every Customer this Device knows, by name. */
export function CustomerList({
  notice,
  onBack,
  onNew,
  onOpen,
}: {
  notice: string | undefined;
  onBack: () => void;
  onNew: () => void;
  onOpen: (customerId: string) => void;
}) {
  const { data: customers, isReady } = useLiveQuery((q) =>
    q.from({ customer: customersCollection }),
  );
  const sorted = customers.toSorted(byName);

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
          <h1 className="text-base font-bold">Clientes</h1>
          <p className="text-xs text-quiet">Con autorización de datos</p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-4 px-4 pt-1 pb-8">
        {notice ? (
          <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
            {notice}
          </output>
        ) : null}
        <button
          type="button"
          className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white"
          onClick={onNew}
        >
          Nuevo cliente
        </button>

        <section aria-labelledby="customers-title">
          <h2
            id="customers-title"
            className="mb-2 text-[13px] font-semibold text-quiet"
          >
            Clientes de la tienda
          </h2>
          {isReady && sorted.length === 0 ? (
            <p className="px-3 py-5 text-center text-[13px] leading-[1.45] text-quiet">
              Aún no hay clientes.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {sorted.map((customer) => (
                <li key={customer.id}>
                  <button
                    type="button"
                    className="flex min-h-14 w-full items-center gap-3 rounded-xl bg-surface px-3 py-[11px] text-left shadow-[0_0_0_1px_var(--color-line)]"
                    onClick={() => onOpen(customer.id)}
                  >
                    <span className="grid size-[34px] flex-none place-items-center rounded-[10px] bg-sunk">
                      <Icon name="customer" size={18} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <strong className="block truncate text-sm">
                        {customer.details?.name ?? "Cliente anonimizado"}
                      </strong>
                      <span className="block truncate text-xs text-quiet">
                        {customer.details?.phone ?? "Sin datos personales"}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
