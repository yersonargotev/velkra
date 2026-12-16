import { useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import {
  applySupplierAdvance,
  type ApplySupplierAdvanceError,
} from "@velkra/core/purchasing";
import { Icon } from "@velkra/ui/components/icon";
import {
  formatBogotaDateTime,
  formatCalendarDate,
  formatPesos,
} from "@velkra/ui/lib/format";

import { devicePorts } from "../../../adapters/device-ports";
import {
  productsCollection,
  stockCollection,
} from "../../../adapters/products-collection";
import {
  payablesCollection,
  purchasesCollection,
  supplierAdvancesCollection,
  suppliersCollection,
} from "../../../adapters/purchasing-collection";
import { currentActor, useSession } from "../../../adapters/session";
import { useUserName } from "../../../adapters/users-collection";
import { CompletePurchaseCosts } from "../complete-purchase-costs";
import { paymentSourceLabel } from "../payable-labels";

const APPLY_MESSAGES: Record<ApplySupplierAdvanceError["kind"], string> = {
  AdministratorOnly: "Solo un Administrador aplica anticipos.",
  PayableNotFound: "Esa compra no existe en este teléfono.",
  PayableSettled: "Esta compra ya está pagada.",
  AmountNotPositivePesos: "No hay anticipo para aplicar.",
  AmountAboveBalance: "El saldo cambió. Intenta de nuevo.",
  AmountAboveAdvance: "El anticipo cambió. Intenta de nuevo.",
};

const badge = "rounded-full px-2 text-[11px] leading-5 font-semibold";

/**
 * A received Purchase: its Supplier, who received it and when, each Product
 * with its quantity and serials, and the Products that stayed Uncounted, with
 * a way to count them now. The Administrator also sees each unit cost and the
 * Payable with its due date and payments, pays it or applies the Supplier's
 * held Supplier Advance to it, or completes the costs of a receipt recorded
 * without them; a Seller never sees costs.
 */
export function PurchaseDetail({
  purchaseId,
  notice: initialNotice,
  onBack,
  onCount,
  onPay,
}: {
  purchaseId: string;
  notice: string | undefined;
  onBack: () => void;
  onCount: (productId: string) => void;
  onPay: (payable: { purchaseId: string; supplierId: string }) => void;
}) {
  const [applied, setApplied] = useState<string | null>(null);
  const notice = applied ?? initialNotice;
  const { data: payables } = useLiveQuery((q) =>
    q.from({ payable: payablesCollection }),
  );
  const { data: advances } = useLiveQuery((q) =>
    q.from({ advance: supplierAdvancesCollection }),
  );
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
  const isAdministrator = useSession()?.actor.role === "administrator";
  const [completed, setCompleted] = useState<string | null>(null);
  const status = completed ?? notice;
  const purchase = purchases.find((candidate) => candidate.id === purchaseId);
  const supplier = suppliers.find((s) => s.id === purchase?.supplierId);
  const byId = new Map(products.map((p) => [p.id, p]));
  const quantities = new Map(stock.map((s) => [s.productId, s.quantity]));
  const payable = payables.find((p) => p.purchaseId === purchaseId);
  const held =
    advances.find((a) => a.supplierId === purchase?.supplierId)?.held ?? 0;
  const applicable = payable ? Math.min(held, payable.balance) : 0;

  async function applyAdvance() {
    const result = await applySupplierAdvance(devicePorts, currentActor(), {
      payableId: purchaseId,
      amount: applicable,
    });
    setApplied(
      result.ok
        ? `Anticipo aplicado · ${formatPesos(applicable)}`
        : APPLY_MESSAGES[result.error.kind],
    );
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
        <div className="min-w-0 text-center">
          <h1 className="text-base font-bold">Compra</h1>
          <p className="truncate text-xs text-quiet">
            {supplier?.details.name ?? ""}
          </p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-4 px-4 pt-1 pb-8">
        {status ? (
          <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
            {status}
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

            {purchase.pendingCosts ? (
              <p className="rounded-xl bg-warn-soft px-3.5 py-2.5 text-[13px] font-medium text-warn">
                {isAdministrator
                  ? "Pendiente de costos: complétalos para crear lo que se le debe al proveedor."
                  : "Pendiente de costos: un Administrador la completa desde Revisión."}
              </p>
            ) : null}

            {!isAdministrator ? null : purchase.pendingCosts ? (
              <section aria-labelledby="complete-title">
                <h2
                  id="complete-title"
                  className="mb-2 text-[13px] font-semibold text-quiet"
                >
                  Completar costos
                </h2>
                <CompletePurchaseCosts
                  purchase={purchase}
                  onCompleted={(total) =>
                    setCompleted(
                      `Compra completada · Por pagar ${formatPesos(total)}`,
                    )
                  }
                />
              </section>
            ) : (
              <section
                aria-labelledby="payable-title"
                className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
              >
                <h2 id="payable-title" className="text-[13px] font-semibold">
                  Por pagar
                </h2>
                <p className="text-xl font-semibold">
                  {formatPesos(payable?.balance ?? purchase.total ?? 0)}
                </p>
                {payable && payable.paid > 0 ? (
                  <p className="text-xs text-quiet">
                    Valor {formatPesos(payable.amount)} · Pagado{" "}
                    {formatPesos(payable.paid)}
                  </p>
                ) : null}
                <p className="text-xs text-quiet">
                  {payable?.balance === 0
                    ? "Pagada"
                    : purchase.dueDate
                      ? `Vence ${formatCalendarDate(purchase.dueDate)}`
                      : "Sin fecha de pago"}
                </p>
                {payable && payable.payments.length > 0 ? (
                  <ul aria-label="Pagos" className="mt-2 flex flex-col gap-1">
                    {payable.payments.map((payment) => (
                      <li
                        key={payment.id}
                        className="flex gap-2 text-xs text-quiet"
                      >
                        <span className="min-w-0 flex-1 truncate">
                          {paymentSourceLabel(payment.source)} ·{" "}
                          {userName(payment.by)} ·{" "}
                          {formatBogotaDateTime(payment.at)}
                        </span>
                        <strong className="flex-none text-ink">
                          {formatPesos(payment.amount)}
                        </strong>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {payable && payable.balance > 0 ? (
                  <div className="mt-2 flex flex-wrap justify-end gap-1.5">
                    {applicable > 0 ? (
                      <button
                        type="button"
                        className="min-h-9 rounded-full bg-sunk px-[13px] text-[13px] font-semibold"
                        onClick={() => void applyAdvance()}
                      >
                        Aplicar anticipo · {formatPesos(applicable)}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="min-h-9 rounded-full bg-brand px-[13px] text-[13px] font-semibold text-white"
                      onClick={() =>
                        onPay({
                          purchaseId,
                          supplierId: purchase.supplierId,
                        })
                      }
                    >
                      Pagar
                    </button>
                  </div>
                ) : null}
                {applicable > 0 ? (
                  <p className="mt-1.5 text-xs leading-[1.45] text-quiet">
                    {supplier?.details.name ?? "El proveedor"} tiene un anticipo
                    de {formatPesos(held)} sin aplicar.
                  </p>
                ) : null}
                {purchase.costsCompleted ? (
                  <p className="text-xs text-quiet">
                    Costos completados por{" "}
                    {userName(purchase.costsCompleted.by)} ·{" "}
                    {formatBogotaDateTime(purchase.costsCompleted.at)}
                  </p>
                ) : null}
              </section>
            )}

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
                          {isAdministrator && line.unitCost !== null ? (
                            <span className="block text-xs text-quiet">
                              Costo unitario {formatPesos(line.unitCost)} ·
                              Subtotal{" "}
                              {formatPesos(line.quantity * line.unitCost)}
                            </span>
                          ) : null}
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
