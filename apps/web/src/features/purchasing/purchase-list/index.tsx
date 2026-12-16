import { useLiveQuery } from "@tanstack/react-db";

import { Icon } from "@velkra/ui/components/icon";
import {
  formatBogotaDateTime,
  formatCalendarDate,
  formatPesos,
} from "@velkra/ui/lib/format";

import {
  purchasesCollection,
  suppliersCollection,
} from "../../../adapters/purchasing-collection";

/**
 * The Administrator's Purchases screen: every Purchase received, newest
 * first, with its Supplier, units, what the Store owes for it, and when, or
 * that it is pending costs.
 */
export function PurchaseList({
  notice,
  onBack,
  onReceive,
  onSuppliers,
  onPayables,
  onOpen,
}: {
  notice: string | undefined;
  onBack: () => void;
  onReceive: () => void;
  onSuppliers: () => void;
  onPayables: () => void;
  onOpen: (purchaseId: string) => void;
}) {
  const { data: purchases, isReady } = useLiveQuery((q) =>
    q.from({ purchase: purchasesCollection }),
  );
  const { data: suppliers } = useLiveQuery((q) =>
    q.from({ supplier: suppliersCollection }),
  );
  const supplierName = new Map(suppliers.map((s) => [s.id, s.details.name]));
  const newestFirst = purchases.toSorted(
    (a, b) =>
      b.recordedAt.getTime() - a.recordedAt.getTime() ||
      b.id.localeCompare(a.id),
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
          <h1 className="text-base font-bold">Compras</h1>
          <p className="text-xs text-quiet">Lo recibido de los proveedores</p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-4 px-4 pt-1 pb-8">
        {notice ? (
          <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
            {notice}
          </output>
        ) : null}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            className="col-span-2 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand px-3 text-[15px] font-semibold text-white"
            onClick={onReceive}
          >
            <Icon name="inflow" size={18} />
            Recibir compra
          </button>
          <button
            type="button"
            className="min-h-12 rounded-xl bg-surface px-3 text-[15px] font-semibold shadow-[0_0_0_1px_var(--color-line)]"
            onClick={onSuppliers}
          >
            Proveedores
          </button>
          <button
            type="button"
            className="min-h-12 rounded-xl bg-surface px-3 text-[15px] font-semibold shadow-[0_0_0_1px_var(--color-line)]"
            onClick={onPayables}
          >
            Por pagar
          </button>
        </div>

        <section aria-labelledby="purchases-title">
          <h2
            id="purchases-title"
            className="mb-2 text-[13px] font-semibold text-quiet"
          >
            Compras recibidas
          </h2>
          {isReady && newestFirst.length === 0 ? (
            <p className="px-3 py-5 text-center text-[13px] leading-[1.45] text-quiet">
              Aún no hay compras.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {newestFirst.map((purchase) => {
                const units = purchase.lines.reduce(
                  (sum, line) => sum + line.quantity,
                  0,
                );
                return (
                  <li key={purchase.id}>
                    <button
                      type="button"
                      className="flex min-h-14 w-full items-center gap-3 rounded-xl bg-surface px-3 py-[11px] text-left shadow-[0_0_0_1px_var(--color-line)]"
                      onClick={() => onOpen(purchase.id)}
                    >
                      <span className="grid size-[34px] flex-none place-items-center rounded-[10px] bg-sunk">
                        <Icon name="inflow" size={18} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <strong className="block truncate text-sm">
                          {supplierName.get(purchase.supplierId) ?? "Proveedor"}
                        </strong>
                        <span className="block truncate text-xs text-quiet">
                          {formatBogotaDateTime(purchase.recordedAt)} ·{" "}
                          {units === 1 ? "1 unidad" : `${units} unidades`}
                        </span>
                        <span className="block truncate text-xs text-quiet">
                          {purchase.dueDate
                            ? `Vence ${formatCalendarDate(purchase.dueDate)}`
                            : "Sin fecha de pago"}
                        </span>
                      </span>
                      {purchase.voided ? (
                        <span className="flex-none rounded-full bg-bad-soft px-2 text-[11px] leading-5 font-semibold text-bad">
                          Anulada
                        </span>
                      ) : purchase.total === null ? (
                        <span className="flex-none rounded-full bg-warn-soft px-2 text-[11px] leading-5 font-semibold text-warn">
                          Pendiente de costos
                        </span>
                      ) : (
                        <strong className="flex-none text-sm">
                          {formatPesos(purchase.total)}
                        </strong>
                      )}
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
