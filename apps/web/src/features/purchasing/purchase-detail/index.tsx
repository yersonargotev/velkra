import { useLiveQuery } from "@tanstack/react-db";

import { Icon } from "@velkra/ui/components/icon";
import {
  formatBogotaDateTime,
  formatCalendarDate,
  formatPesos,
} from "@velkra/ui/lib/format";

import {
  productsCollection,
  stockCollection,
} from "../../../adapters/products-collection";
import {
  purchasesCollection,
  suppliersCollection,
} from "../../../adapters/purchasing-collection";
import { useUserName } from "../../../adapters/users-collection";

const badge = "rounded-full px-2 text-[11px] leading-5 font-semibold";

/**
 * A received Purchase: its Supplier, who received it and when, each Product
 * with its quantity, unit cost, and serials, its Payable and due date, and
 * the Products that stayed Uncounted, with a way to count them now.
 */
export function PurchaseDetail({
  purchaseId,
  notice,
  onBack,
  onCount,
}: {
  purchaseId: string;
  notice: string | undefined;
  onBack: () => void;
  onCount: (productId: string) => void;
}) {
  const { data: purchases, isReady } = useLiveQuery((q) =>
    q.from({ purchase: purchasesCollection }),
  );
  const { data: suppliers } = useLiveQuery((q) =>
    q.from({ supplier: suppliersCollection }),
  );
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const { data: stock } = useLiveQuery((q) =>
    q.from({ stock: stockCollection }),
  );
  const userName = useUserName();
  const purchase = purchases.find((candidate) => candidate.id === purchaseId);
  const supplier = suppliers.find((s) => s.id === purchase?.supplierId);
  const byId = new Map(products.map((p) => [p.id, p]));
  const quantities = new Map(stock.map((s) => [s.productId, s.quantity]));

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
        <div className="min-w-0 text-center">
          <h1 className="text-base font-bold">Compra</h1>
          <p className="truncate text-xs text-quiet">
            {supplier?.details.name ?? ""}
          </p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-4 px-4 pt-1 pb-8">
        {notice ? (
          <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
            {notice}
          </output>
        ) : null}
        {!purchase ? (
          isReady ? (
            <p className="px-3 py-5 text-center text-[13px] text-quiet">
              Esa compra no existe en este teléfono.
            </p>
          ) : null
        ) : (
          <>
            <p className="text-[13px] text-quiet">
              Recibida por {userName(purchase.recordedBy)} ·{" "}
              {formatBogotaDateTime(purchase.recordedAt)}
            </p>

            <section
              aria-labelledby="payable-title"
              className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
            >
              <h2 id="payable-title" className="text-[13px] font-semibold">
                Por pagar
              </h2>
              <p className="text-xl font-semibold">
                {formatPesos(purchase.total)}
              </p>
              <p className="text-xs text-quiet">
                {purchase.dueDate
                  ? `Vence ${formatCalendarDate(purchase.dueDate)}`
                  : "Sin fecha de pago"}
              </p>
            </section>

            <section aria-labelledby="received-title">
              <h2
                id="received-title"
                className="mb-2 text-[13px] font-semibold text-quiet"
              >
                Productos recibidos
              </h2>
              <ul className="flex flex-col gap-1.5">
                {purchase.lines.map((line) => {
                  const product = byId.get(line.productId);
                  const name = product?.details.name ?? "Producto";
                  const recorded = quantities.get(line.productId) ?? null;
                  const pending = line.quantity - line.serials.length;
                  return (
                    <li
                      key={line.productId}
                      className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
                    >
                      <div className="flex items-start gap-3">
                        <span className="min-w-0 flex-1">
                          <strong className="block truncate text-sm">
                            {name} × {line.quantity}
                          </strong>
                          <span className="block text-xs text-quiet">
                            Costo unitario {formatPesos(line.unitCost)} ·
                            Subtotal{" "}
                            {formatPesos(line.quantity * line.unitCost)}
                          </span>
                          {line.serials.length > 0 ? (
                            <span className="block font-mono text-xs text-quiet">
                              Seriales: {line.serials.join(", ")}
                            </span>
                          ) : null}
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1">
                        {line.newProduct ? (
                          <span className={`${badge} bg-ok-soft text-ok`}>
                            Nuevo, empieza con Stock conocido
                          </span>
                        ) : null}
                        {recorded === null ? (
                          <span className={`${badge} bg-warn-soft text-warn`}>
                            Sigue sin contar
                          </span>
                        ) : (
                          <span className={`${badge} bg-sunk text-quiet`}>
                            Stock: {recorded}
                          </span>
                        )}
                        {product?.serialized && pending > 0 ? (
                          <span className={`${badge} bg-sunk text-quiet`}>
                            {pending === 1
                              ? "1 serial pendiente"
                              : `${pending} seriales pendientes`}
                          </span>
                        ) : null}
                        {recorded === null ? (
                          <button
                            type="button"
                            className="ml-auto min-h-8 rounded-full bg-brand px-3 text-[12px] font-semibold text-white"
                            onClick={() => onCount(line.productId)}
                          >
                            Contar {name}
                          </button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {purchase.lines.some(
                (line) => (quantities.get(line.productId) ?? null) === null,
              ) ? (
                <p className="mt-2 text-xs leading-[1.45] text-quiet">
                  Conviene contar lo que sigue sin contar, para que su Stock
                  deje de ser desconocido.
                </p>
              ) : null}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
