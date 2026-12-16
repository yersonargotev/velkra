import { useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import { payablesOverview } from "@velkra/core/purchasing";
import { Icon } from "@velkra/ui/components/icon";
import {
  formatBogotaDateTime,
  formatCalendarDate,
  formatPesos,
} from "@velkra/ui/lib/format";

import {
  payablesCollection,
  supplierAdvancesCollection,
  suppliersCollection,
} from "../../../adapters/purchasing-collection";
import { dueMarker } from "../payable-labels";

const card =
  "rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]";
const badge = "rounded-full px-2 text-[11px] leading-5 font-semibold";

/**
 * The Administrator's Payables view: what the Store owes in all, what it
 * owes each Supplier with any Supplier Advance it holds, and each open
 * Payable, soonest due first, undated ones last, marked overdue or due soon.
 */
export function Payables({
  notice,
  onBack,
  onPay,
  onOpen,
}: {
  notice: string | undefined;
  onBack: () => void;
  /** Opens the payment form, for one Payable or none. */
  onPay: (payable?: {
    id: string;
    purchaseId: string | null;
    supplierId: string;
  }) => void;
  onOpen: (purchaseId: string) => void;
}) {
  const { data: payables, isReady } = useLiveQuery((q) =>
    q.from({ payable: payablesCollection }),
  );
  const { data: advances } = useLiveQuery((q) =>
    q.from({ advance: supplierAdvancesCollection }),
  );
  const { data: suppliers } = useLiveQuery((q) =>
    q.from({ supplier: suppliersCollection }),
  );
  const supplierName = new Map(suppliers.map((s) => [s.id, s.details.name]));
  const name = (supplierId: string) =>
    supplierName.get(supplierId) ?? "Proveedor";
  // Due markers count from when the screen opened.
  const [now] = useState(() => new Date());
  const overview = payablesOverview(payables, advances, now);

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
          <h1 className="text-base font-bold">Por pagar</h1>
          <p className="text-xs text-quiet">Lo que se debe a los proveedores</p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-4 px-4 pt-1 pb-8">
        {notice ? (
          <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
            {notice}
          </output>
        ) : null}
        <section aria-labelledby="total-title" className={card}>
          <h2 id="total-title" className="text-[13px] font-semibold">
            Total por pagar
          </h2>
          <p className="text-2xl font-semibold">
            {formatPesos(overview.total)}
          </p>
          <button
            type="button"
            className="mt-2 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-3 text-[15px] font-semibold text-white"
            onClick={() => onPay()}
          >
            <Icon name="wallet" size={18} />
            Registrar pago
          </button>
        </section>

        <section aria-labelledby="suppliers-title">
          <h2
            id="suppliers-title"
            className="mb-2 text-[13px] font-semibold text-quiet"
          >
            Por proveedor
          </h2>
          {isReady && overview.suppliers.length === 0 ? (
            <p className="px-3 py-5 text-center text-[13px] leading-[1.45] text-quiet">
              No se le debe nada a ningún proveedor.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {overview.suppliers.map((supplier) => (
                <li
                  key={supplier.supplierId}
                  className={`flex items-center gap-3 ${card}`}
                >
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate text-sm">
                      {name(supplier.supplierId)}
                    </strong>
                    <span className="block truncate text-xs text-quiet">
                      {supplier.payables === 1
                        ? "1 cuenta abierta"
                        : `${supplier.payables} cuentas abiertas`}
                      {supplier.advance > 0
                        ? ` · Anticipo ${formatPesos(supplier.advance)}`
                        : ""}
                    </span>
                  </span>
                  <strong className="flex-none text-sm">
                    {formatPesos(supplier.balance)}
                  </strong>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="payables-title">
          <h2
            id="payables-title"
            className="mb-2 text-[13px] font-semibold text-quiet"
          >
            Cuentas por pagar
          </h2>
          {isReady && overview.payables.length === 0 ? (
            <p className="px-3 py-5 text-center text-[13px] leading-[1.45] text-quiet">
              No hay cuentas por pagar.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {overview.payables.map((payable) => {
                const supplier = name(payable.supplierId);
                const marker = dueMarker(payable.due);
                return (
                  <li key={payable.id}>
                    <article
                      aria-label={`${supplier} · ${formatPesos(payable.balance)}`}
                      className={card}
                    >
                      <div className="flex items-start gap-3">
                        <span className="min-w-0 flex-1">
                          <strong className="block truncate text-sm">
                            {supplier}
                          </strong>
                          <span className="block truncate text-xs text-quiet">
                            {payable.purchaseId === null
                              ? "Saldo inicial del arranque"
                              : `Compra del ${formatBogotaDateTime(payable.recordedAt)}`}
                          </span>
                          <span className="block truncate text-xs text-quiet">
                            Valor {formatPesos(payable.amount)} · Pagado{" "}
                            {formatPesos(payable.paid)}
                            {payable.returned > 0
                              ? ` · Devuelto ${formatPesos(payable.returned)}`
                              : ""}
                          </span>
                          {payable.dueDate ? (
                            <span className="block truncate text-xs text-quiet">
                              Vence {formatCalendarDate(payable.dueDate)}
                            </span>
                          ) : null}
                        </span>
                        <span className="flex flex-none flex-col items-end gap-1">
                          <strong className="text-sm">
                            {formatPesos(payable.balance)}
                          </strong>
                          {marker ? (
                            <span className={`${badge} ${marker.tone}`}>
                              {marker.text}
                            </span>
                          ) : null}
                        </span>
                      </div>
                      <div className="mt-2 flex justify-end gap-1.5">
                        {payable.purchaseId === null ? null : (
                          <button
                            type="button"
                            className="min-h-9 rounded-full bg-sunk px-[13px] text-[13px] font-semibold"
                            onClick={() =>
                              payable.purchaseId && onOpen(payable.purchaseId)
                            }
                          >
                            Ver compra
                          </button>
                        )}
                        <button
                          type="button"
                          className="min-h-9 rounded-full bg-brand px-[13px] text-[13px] font-semibold text-white"
                          onClick={() =>
                            onPay({
                              id: payable.id,
                              purchaseId: payable.purchaseId,
                              supplierId: payable.supplierId,
                            })
                          }
                        >
                          Pagar
                        </button>
                      </div>
                    </article>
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
