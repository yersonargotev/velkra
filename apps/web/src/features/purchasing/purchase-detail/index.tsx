import { useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import {
  applySupplierAdvance,
  type ApplySupplierAdvanceError,
  unitsNotReturned,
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
import { RecordSupplierReturn } from "../record-supplier-return";
import { VoidPurchase } from "../void-purchase";

const APPLY_MESSAGES: Record<ApplySupplierAdvanceError["kind"], string> = {
  AdministratorOnly: "Solo un Administrador aplica anticipos.",
  PayableNotFound: "Esa compra no existe en este teléfono.",
  PayableSettled: "Esta compra ya está pagada.",
  PurchaseVoided: "Esta compra está anulada.",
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
 * without them; a Seller never sees costs. Every User sees its Supplier
 * Returns and its void; the Administrator sends products back, voids it with
 * a reason and records it again, and records as Other Income the money a
 * Supplier hands back beyond the Payable.
 */
export function PurchaseDetail({
  purchaseId,
  notice: initialNotice,
  onBack,
  onCount,
  onPay,
  onRecordAgain,
  onAdjustStock,
  onOtherIncome,
}: {
  purchaseId: string;
  notice: string | undefined;
  onBack: () => void;
  onCount: (productId: string) => void;
  onPay: (payable: { purchaseId: string; supplierId: string }) => void;
  onRecordAgain: () => void;
  onAdjustStock: (productId: string) => void;
  onOtherIncome: (income: { amount: number; description: string }) => void;
}) {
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
  // What the last action here confirmed, or the notice this screen opened with.
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const [correcting, setCorrecting] = useState<"return" | "void" | null>(null);
  const status = confirmed ?? initialNotice;
  const purchase = purchases.find((candidate) => candidate.id === purchaseId);
  const supplier = suppliers.find((s) => s.id === purchase?.supplierId);
  const byId = new Map(products.map((p) => [p.id, p]));
  const quantities = new Map(stock.map((s) => [s.productId, s.quantity]));
  const payable = payables.find((p) => p.purchaseId === purchaseId);
  const held =
    advances.find((a) => a.supplierId === purchase?.supplierId)?.held ?? 0;
  const applicable = payable ? Math.min(held, payable.balance) : 0;
  const supplierName = supplier?.details.name ?? "el proveedor";
  const left = new Map(
    (purchase ? unitsNotReturned(purchase) : []).map((line) => [
      line.productId,
      line.quantity,
    ]),
  );
  const returnable = [...left.values()].some((quantity) => quantity > 0);

  async function applyAdvance() {
    const result = await applySupplierAdvance(devicePorts, currentActor(), {
      payableId: purchaseId,
      amount: applicable,
    });
    setConfirmed(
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

            {purchase.voided ? (
              <section
                aria-label="Compra anulada"
                className="rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] text-bad"
              >
                <p className="font-semibold">
                  Compra anulada · {purchase.voided.reason}
                </p>
                <p>
                  Anulada por {userName(purchase.voided.by)} ·{" "}
                  {formatBogotaDateTime(purchase.voided.at)}
                </p>
                {isAdministrator ? (
                  <button
                    type="button"
                    className="mt-2 min-h-9 rounded-full bg-surface px-[13px] font-semibold text-ink"
                    onClick={onRecordAgain}
                  >
                    Registrar de nuevo
                  </button>
                ) : null}
              </section>
            ) : null}

            {purchase.pendingCosts && !purchase.voided ? (
              <p className="rounded-xl bg-warn-soft px-3.5 py-2.5 text-[13px] font-medium text-warn">
                {isAdministrator
                  ? "Pendiente de costos: complétalos para crear lo que se le debe al proveedor."
                  : "Pendiente de costos: un Administrador la completa desde Revisión."}
              </p>
            ) : null}

            {!isAdministrator ||
            (purchase.pendingCosts &&
              purchase.voided) ? null : purchase.pendingCosts ? (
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
                    setConfirmed(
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
                <p className="text-[26px] font-price">
                  {formatPesos(payable?.balance ?? purchase.total ?? 0)}
                </p>
                {payable && (payable.paid > 0 || payable.returned > 0) ? (
                  <p className="text-xs text-quiet">
                    Valor {formatPesos(payable.amount)} · Pagado{" "}
                    {formatPesos(payable.paid)}
                    {payable.returned > 0
                      ? ` · Devuelto ${formatPesos(payable.returned)}`
                      : ""}
                  </p>
                ) : null}
                <p className="text-xs text-quiet">
                  {payable?.voided
                    ? payable.voided.heldAsAdvance > 0
                      ? `Anulada: ${formatPesos(payable.voided.heldAsAdvance)} de lo pagado quedaron como anticipo de ${supplierName}.`
                      : "Anulada: no se debe nada por ella."
                    : payable?.balance === 0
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
                        {(left.get(line.productId) ?? line.quantity) <
                        line.quantity ? (
                          <span className={`${badge} bg-sunk text-quiet`}>
                            Devueltas:{" "}
                            {line.quantity -
                              (left.get(line.productId) ?? line.quantity)}
                          </span>
                        ) : null}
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
                        {recorded === null && !purchase.voided ? (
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

            {purchase.returns.length > 0 ? (
              <section aria-labelledby="returns-title">
                <h2
                  id="returns-title"
                  className="mb-2 text-[13px] font-semibold text-quiet"
                >
                  Devoluciones al proveedor
                </h2>
                <ul className="flex flex-col gap-1.5">
                  {purchase.returns.map((supplierReturn) => {
                    const effect = payable?.returns.find(
                      ({ id }) => id === supplierReturn.id,
                    );
                    const beyond = effect ? effect.value - effect.credited : 0;
                    return (
                      <li
                        key={supplierReturn.id}
                        className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
                      >
                        {supplierReturn.lines.map((line) => (
                          <span key={line.productId} className="block">
                            <strong className="block truncate text-sm">
                              {byId.get(line.productId)?.details.name ??
                                "Producto"}{" "}
                              × {line.quantity}
                            </strong>
                            {line.serials.length > 0 ? (
                              <span className="block font-mono text-xs text-quiet">
                                Seriales: {line.serials.join(", ")}
                              </span>
                            ) : null}
                          </span>
                        ))}
                        <span className="block text-xs text-quiet">
                          Devuelta por {userName(supplierReturn.by)} ·{" "}
                          {formatBogotaDateTime(supplierReturn.at)}
                        </span>
                        {isAdministrator && effect ? (
                          <span className="block text-xs text-quiet">
                            Valor {formatPesos(effect.value)} · Descontado{" "}
                            {formatPesos(effect.credited)}
                          </span>
                        ) : null}
                        {isAdministrator && beyond > 0 ? (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <span className="min-w-0 flex-1 text-xs leading-[1.45] text-quiet">
                              El proveedor devuelve {formatPesos(beyond)} en
                              dinero: entra como otro ingreso cuando lo recibas.
                            </span>
                            <button
                              type="button"
                              className="min-h-9 rounded-full bg-sunk px-[13px] text-[13px] font-semibold"
                              onClick={() =>
                                onOtherIncome({
                                  amount: beyond,
                                  description: `Devolución a ${supplierName}`,
                                })
                              }
                            >
                              Registrar otro ingreso
                            </button>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}

            {!isAdministrator || purchase.voided ? null : correcting ===
              "return" ? (
              <RecordSupplierReturn
                purchase={purchase}
                payable={payable}
                products={byId}
                onCancel={() => setCorrecting(null)}
                onReturned={({ value, beyondPayable }) => {
                  setCorrecting(null);
                  setConfirmed(
                    value === null
                      ? "Devolución registrada · Stock actualizado"
                      : `Devolución registrada · ${formatPesos(value)}${
                          beyondPayable > 0
                            ? ` · El proveedor devuelve ${formatPesos(beyondPayable)}`
                            : ""
                        }`,
                  );
                }}
              />
            ) : correcting === "void" ? (
              <VoidPurchase
                purchase={purchase}
                products={byId}
                onCancel={() => setCorrecting(null)}
                onAdjustStock={onAdjustStock}
                onVoided={(heldAsAdvance) => {
                  setCorrecting(null);
                  setConfirmed(
                    heldAsAdvance > 0
                      ? `Compra anulada · ${formatPesos(heldAsAdvance)} quedan como anticipo de ${supplierName}`
                      : "Compra anulada",
                  );
                }}
              />
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {returnable ? (
                  <button
                    type="button"
                    className="min-h-11 rounded-xl bg-surface text-[14px] font-semibold shadow-[0_0_0_1px_var(--color-line)]"
                    onClick={() => setCorrecting("return")}
                  >
                    Devolver al proveedor
                  </button>
                ) : null}
                <button
                  type="button"
                  className="min-h-11 rounded-xl bg-surface text-[14px] font-semibold text-bad shadow-[0_0_0_1px_var(--color-line)]"
                  onClick={() => setCorrecting("void")}
                >
                  Anular compra
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
