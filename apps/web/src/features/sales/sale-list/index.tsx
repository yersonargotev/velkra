import { useLiveQuery } from "@tanstack/react-db";

import {
  refundPending,
  reversedLines,
  wholeSaleReversed,
} from "@velkra/core/sales";
import { Icon } from "@velkra/ui/components/icon";
import { formatBogotaDateTime, formatPesos } from "@velkra/ui/lib/format";

import { productsCollection } from "../../../adapters/products-collection";
import { salesCollection } from "../../../adapters/sales-collection";
import { salesReceiptNumber } from "../sales-receipt/receipt";

const badge = "rounded-full px-2 text-[12px] leading-5 font-semibold";

/**
 * Every Sale this Device knows, newest first, with its Sales Receipt number,
 * total, products, and any Sale Reversal or pending Refund: where the
 * Administrator finds a Sale to reverse.
 */
export function SaleList({
  onBack,
  onOpenSale,
}: {
  onBack: () => void;
  onOpenSale: (saleId: string) => void;
}) {
  const { data: sales, isReady } = useLiveQuery((q) =>
    q
      .from({ sale: salesCollection })
      .orderBy(({ sale }) => sale.recordedAt, "desc"),
  );
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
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
          <h1 className="text-base font-bold">Ventas</h1>
          <p className="text-xs text-quiet">
            {sales.length === 1 ? "1 venta" : `${sales.length} ventas`}
          </p>
        </div>
      </header>
      <div className="flex flex-1 flex-col px-4 pt-1 pb-8">
        {sales.length === 0 && isReady ? (
          <p className="px-3 py-5 text-center text-[13px] text-quiet">
            Aún no hay ventas.
          </p>
        ) : (
          <ul aria-label="Ventas" className="flex flex-col gap-1.5">
            {sales.map((sale) => {
              const number = salesReceiptNumber(sale);
              const reversed = reversedLines(sale).size > 0;
              const pending = sale.reversals.some(refundPending);
              return (
                <li key={sale.id}>
                  <button
                    type="button"
                    aria-label={`Venta ${number}`}
                    className="flex w-full items-start gap-3 rounded-xl bg-surface px-3 py-[11px] text-left shadow-[0_0_0_1px_var(--color-line)]"
                    onClick={() => onOpenSale(sale.id)}
                  >
                    <span className="min-w-0 flex-1">
                      <strong className="block text-sm">Recibo {number}</strong>
                      <span className="block truncate text-[13px]">
                        {sale.lines
                          .map((line) => {
                            const name =
                              names.get(line.productId) ?? "Producto";
                            return line.quantity === 1
                              ? name
                              : `${line.quantity} x ${name}`;
                          })
                          .join(", ")}
                      </span>
                      <span className="block text-xs text-quiet">
                        {formatBogotaDateTime(sale.recordedAt)}
                      </span>
                      {reversed || pending ? (
                        <span className="mt-1 flex flex-wrap gap-1">
                          {reversed ? (
                            <span className={`${badge} bg-sunk text-quiet`}>
                              {sale.reversals.every(
                                ({ changedTo }) => changedTo !== null,
                              )
                                ? "Producto cambiado"
                                : wholeSaleReversed(sale)
                                  ? "Reversada"
                                  : "Reversada en parte"}
                            </span>
                          ) : null}
                          {pending ? (
                            <span className={`${badge} bg-warn-soft text-warn`}>
                              Reembolso pendiente
                            </span>
                          ) : null}
                        </span>
                      ) : null}
                    </span>
                    <strong className="flex-none text-sm">
                      {formatPesos(sale.total)}
                    </strong>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
