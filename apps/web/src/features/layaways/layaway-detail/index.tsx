import { useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import {
  type LayawayChange,
  layawayState,
  layawayTotal,
  payLayawayRefund,
  type PayLayawayRefundError,
} from "@velkra/core/layaways";
import { discountPercent } from "@velkra/core/sales";
import { Icon } from "@velkra/ui/components/icon";
import {
  formatBogotaDateTime,
  formatCalendarDate,
  formatPesos,
} from "@velkra/ui/lib/format";

import { customersCollection } from "../../../adapters/customers-collection";
import { devicePorts } from "../../../adapters/device-ports";
import { layawaysCollection } from "../../../adapters/layaways-collection";
import { productsCollection } from "../../../adapters/products-collection";
import { salesCollection } from "../../../adapters/sales-collection";
import { currentActor, useSession } from "../../../adapters/session";
import { useUserName } from "../../../adapters/users-collection";
import { PayRefund } from "../../sales/pay-refund";
import { CancelLayaway } from "../cancel-layaway";
import { InstallmentReceipt } from "../installment-receipt";
import { LayawaySummary } from "../layaway-summary";
import {
  methodName,
  productsLine,
  receiptNumberOf,
} from "../layaway-summary/labels";

const percent = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });

const REFUND_MESSAGES: Record<PayLayawayRefundError["kind"], string> = {
  AdministratorOnly: "Solo un Administrador registra reembolsos.",
  LayawayNotFound: "Ese separado no existe en este teléfono.",
  NoRefundPending: "No hay reembolso pendiente.",
  TransferAccountUnavailable: "Esa cuenta ya no está disponible.",
};

const secondaryButton =
  "inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-[18px] text-[15px] font-semibold text-brand shadow-[inset_0_0_0_1.5px_var(--color-line)]";
const primaryButton =
  "inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white";

/**
 * A Layaway: its Customer, held products and prices, state, what is paid and
 * what remains, its Renewals and Product Changes, and each Installment with
 * its Installment Receipt to print or share again. While a balance remains,
 * an Installment is one tap away, and a Renewal once it expires; any line
 * changes product until it converts; paid in full, it converts into a Sale.
 * What was paid beyond its total is a pending Refund the Administrator
 * records paid here. Only she cancels it, owing back everything paid.
 */
export function LayawayDetail({
  layawayId,
  notice,
  onBack,
  onInstallment,
  onRenew,
  onChangeProduct,
  onConvert,
  onOpenSale,
}: {
  layawayId: string;
  notice: string | undefined;
  onBack: () => void;
  onInstallment: () => void;
  onRenew: () => void;
  onChangeProduct: (lineIndex: number) => void;
  onConvert: () => void;
  onOpenSale: (saleId: string) => void;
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
  const { data: sales } = useLiveQuery((q) =>
    q.from({ sale: salesCollection }),
  );
  const [now] = useState(() => new Date());
  const [shown, setShown] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelNotice, setCancelNotice] = useState<string | null>(null);
  const layaway = layaways.find(({ id }) => id === layawayId);
  const customer = customers.find(({ id }) => id === layaway?.customerId);
  const customerName = customer?.details?.name ?? "Cliente";
  const names = new Map(
    products.map((product) => [product.id, product.details.name]),
  );
  const userName = useUserName();
  const isAdministrator = useSession()?.actor.role === "administrator";
  const state = layaway ? layawayState(layaway, now) : null;
  const sale = sales.find(({ id }) => id === layaway?.saleId);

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
          <h1 className="text-base font-bold">Separado</h1>
          <p className="text-xs text-quiet">{layaway ? customerName : ""}</p>
        </div>
      </header>

      {layaway ? (
        <>
          <div className="flex flex-1 flex-col gap-4 px-4 pt-1 pb-5">
            {(cancelNotice ?? notice) ? (
              <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
                {cancelNotice ?? notice}
              </output>
            ) : null}
            <LayawaySummary
              layaway={layaway}
              state={state ?? "active"}
              customerName={customerName}
              products={productsLine(
                layaway,
                (id) => names.get(id) ?? "Producto",
              )}
            />

            <section aria-labelledby="layaway-lines-title">
              <h2
                id="layaway-lines-title"
                className="mb-2 text-[13px] font-semibold text-quiet"
              >
                Precios guardados
              </h2>
              <ul className="flex flex-col gap-1.5">
                {layaway.lines.map((line, index) => {
                  const off = discountPercent(
                    line.referencePrice,
                    line.heldPrice,
                  );
                  const name = names.get(line.productId) ?? "Producto";
                  return (
                    <li
                      // A Product Change may hold the same product twice.
                      // oxlint-disable-next-line react/no-array-index-key
                      key={`${index}-${line.productId}`}
                      className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
                    >
                      <span className="flex items-start gap-2">
                        <strong className="min-w-0 flex-1 text-sm">
                          {name}
                        </strong>
                        {state === "completed" ||
                        state === "cancelled" ? null : (
                          <button
                            type="button"
                            aria-label={`Cambiar ${name}`}
                            className="inline-flex min-h-8 flex-none items-center gap-1 rounded-lg bg-sunk px-2.5 text-[13px] font-semibold"
                            onClick={() => onChangeProduct(index)}
                          >
                            <Icon name="transfer" size={16} />
                            Cambiar
                          </button>
                        )}
                      </span>
                      <span className="flex justify-between text-[13px]">
                        <span className="text-quiet">
                          {line.quantity} x {formatPesos(line.heldPrice)}
                        </span>
                        <span>
                          {formatPesos(line.quantity * line.heldPrice)}
                        </span>
                      </span>
                      <span className="block text-xs text-quiet">
                        Referencia {formatPesos(line.referencePrice)}
                        {off > 0 ? ` · Descuento ${percent.format(off)} %` : ""}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {layaway.authorization ? (
                <p className="mt-2 flex items-center gap-2 rounded-xl bg-ok-soft px-3.5 py-2.5 text-[13px] font-medium text-ok">
                  <Icon name="shield" size={18} />
                  Descuento autorizado por{" "}
                  {userName(layaway.authorization.authorizedBy)} ·{" "}
                  {layaway.authorization.reason}
                </p>
              ) : null}
              <p className="mt-2 text-xs text-quiet">
                {layaway.openingPaid === null
                  ? "Abierto"
                  : "Traído al arranque"}{" "}
                por {userName(layaway.openedBy)} ·{" "}
                {formatBogotaDateTime(layaway.openedAt)}
              </p>
            </section>

            {sale ? (
              <button
                type="button"
                className="flex min-h-12 items-center gap-2 rounded-xl bg-surface px-3 py-[11px] text-left shadow-[0_0_0_1px_var(--color-line)]"
                onClick={() => onOpenSale(sale.id)}
              >
                <Icon name="receipt" size={18} />
                <span className="min-w-0 flex-1">
                  <strong className="block text-sm">
                    Convertido en venta · Recibo {receiptNumberOf(sale)}
                  </strong>
                  <span className="block text-xs text-quiet">
                    {formatBogotaDateTime(sale.recordedAt)} ·{" "}
                    {userName(sale.recordedBy)} · Pagada con los abonos
                  </span>
                </span>
                <span className="text-[13px] font-semibold text-brand">
                  Ver venta
                </span>
              </button>
            ) : null}

            {layaway.pendingRefund > 0 ? (
              <section
                aria-labelledby="layaway-refund-title"
                className="flex flex-col gap-2 rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
              >
                <h2
                  id="layaway-refund-title"
                  className="text-[13px] font-semibold text-quiet"
                >
                  Reembolso pendiente · {formatPesos(layaway.pendingRefund)}
                </h2>
                {isAdministrator ? (
                  <PayRefund
                    amount={layaway.pendingRefund}
                    onPay={async (method) => {
                      const result = await payLayawayRefund(
                        devicePorts,
                        currentActor(),
                        { layawayId: layaway.id, method },
                      );
                      return result.ok
                        ? null
                        : REFUND_MESSAGES[result.error.kind];
                    }}
                  />
                ) : (
                  <p className="text-xs text-quiet">
                    El Administrador lo registra cuando entregue el dinero.
                  </p>
                )}
              </section>
            ) : null}

            {layaway.refunds.length > 0 ? (
              <section aria-labelledby="layaway-refunds-title">
                <h2
                  id="layaway-refunds-title"
                  className="mb-2 text-[13px] font-semibold text-quiet"
                >
                  Reembolsos
                </h2>
                <ul className="flex flex-col gap-1.5">
                  {layaway.refunds.toReversed().map((refund) => (
                    <li
                      key={refund.id}
                      className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
                    >
                      <strong className="block text-sm">
                        Reembolso {formatPesos(refund.amount)} ·{" "}
                        {methodName(refund.method)}
                      </strong>
                      <span className="block text-xs text-quiet">
                        {formatBogotaDateTime(refund.recordedAt)} ·{" "}
                        {userName(refund.recordedBy)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {layaway.changes.length > 0 ? (
              <section aria-labelledby="layaway-history-title">
                <h2
                  id="layaway-history-title"
                  className="mb-2 text-[13px] font-semibold text-quiet"
                >
                  Historial
                </h2>
                <ul className="flex flex-col gap-1.5">
                  {layaway.changes.toReversed().map((change) => (
                    <li
                      key={change.id}
                      className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
                    >
                      <ChangeEntry
                        change={change}
                        productName={(id) => names.get(id) ?? "Producto"}
                      />
                      <span className="block text-xs text-quiet">
                        {formatBogotaDateTime(change.recordedAt)} ·{" "}
                        {userName(change.recordedBy)}
                      </span>
                      {change.kind === "renewal" && change.authorization ? (
                        <span className="mt-1 flex items-center gap-1 text-xs font-medium text-ok">
                          <Icon name="shield" size={14} />
                          Descuento autorizado por{" "}
                          {userName(change.authorization.authorizedBy)} ·{" "}
                          {change.authorization.reason}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section aria-labelledby="installments-title">
              <h2
                id="installments-title"
                className="mb-2 text-[13px] font-semibold text-quiet"
              >
                Abonos
              </h2>
              {layaway.openingPaid ? (
                <p className="mb-1.5 rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]">
                  <strong className="block text-sm">
                    Abonado antes de Velkra {formatPesos(layaway.openingPaid)}
                  </strong>
                  <span className="block text-xs text-quiet">
                    Traído al arranque · sin recibo ni cierre del día
                  </span>
                </p>
              ) : null}
              {layaway.installments.length === 0 ? (
                layaway.openingPaid ? null : (
                  <p className="px-3 py-5 text-center text-[13px] leading-[1.45] text-quiet">
                    Aún no hay abonos.
                  </p>
                )
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {layaway.installments.toReversed().map((installment) => {
                    const number = receiptNumberOf(installment);
                    const open = shown === installment.id;
                    return (
                      <li
                        key={installment.id}
                        className="flex flex-col gap-2 rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
                      >
                        <div className="flex items-start gap-2">
                          <span className="min-w-0 flex-1">
                            <strong className="block text-sm">
                              Abono {formatPesos(installment.amount)}
                            </strong>
                            <span className="block text-xs text-quiet">
                              Recibo {number} ·{" "}
                              {installment.payments
                                .map(({ method }) => methodName(method))
                                .join(" + ")}
                            </span>
                            <span className="block text-xs text-quiet">
                              {formatBogotaDateTime(installment.recordedAt)} ·{" "}
                              {userName(installment.recordedBy)} · Saldo{" "}
                              {formatPesos(Math.max(0, installment.balance))}
                            </span>
                          </span>
                          <button
                            type="button"
                            aria-expanded={open}
                            aria-label={`Recibo ${number}`}
                            className="inline-flex min-h-9 flex-none items-center gap-1 rounded-lg bg-sunk px-2.5 text-[13px] font-semibold"
                            onClick={() =>
                              setShown(open ? null : installment.id)
                            }
                          >
                            <Icon name="receipt" size={16} />
                            {open ? "Ocultar" : "Recibo"}
                          </button>
                        </div>
                        {open ? (
                          <InstallmentReceipt
                            layaway={layaway}
                            installment={installment}
                          />
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
          {cancelling ? (
            <div className="px-4 pb-4">
              <CancelLayaway
                layaway={layaway}
                onDone={(cancelled) => {
                  setCancelling(false);
                  if (cancelled)
                    setCancelNotice(
                      cancelled.pendingRefund > 0
                        ? `Separado cancelado · reembolso pendiente ${formatPesos(cancelled.pendingRefund)}`
                        : "Separado cancelado",
                    );
                }}
              />
            </div>
          ) : null}
          {state === "completed" || state === "cancelled" ? null : (
            <footer className="sticky bottom-0 flex flex-col gap-2 border-t border-line bg-surface px-4 pt-3 pb-4">
              {state === "expired" ? (
                <button
                  type="button"
                  className={secondaryButton}
                  onClick={onRenew}
                >
                  <Icon name="history" size={18} />
                  Renovar separado
                </button>
              ) : null}
              {state === "paidInFull" ? (
                <button
                  type="button"
                  className={primaryButton}
                  onClick={onConvert}
                >
                  <Icon name="receipt" size={18} />
                  Convertir en venta
                </button>
              ) : (
                <button
                  type="button"
                  className={primaryButton}
                  onClick={onInstallment}
                >
                  <Icon name="plus" size={18} />
                  Registrar abono
                </button>
              )}
              {isAdministrator && !cancelling ? (
                <button
                  type="button"
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-[18px] text-[14px] font-semibold text-bad"
                  onClick={() => {
                    setCancelling(true);
                    setCancelNotice(null);
                  }}
                >
                  Cancelar separado
                </button>
              ) : null}
            </footer>
          )}
        </>
      ) : isReady ? (
        <p className="px-4 py-5 text-center text-[13px] text-quiet">
          Ese separado no existe en este teléfono.
        </p>
      ) : null}
    </div>
  );
}

/** What a Renewal or Product Change agreed, as one line. */
function ChangeEntry({
  change,
  productName,
}: {
  change: LayawayChange;
  productName: (productId: string) => string;
}) {
  if (change.kind === "renewal")
    return (
      <>
        <strong className="block text-sm">
          Renovado · precio guardado hasta{" "}
          {formatCalendarDate(change.holdUntil)}
        </strong>
        <span className="block text-xs text-quiet">
          Antes hasta {formatCalendarDate(change.previousHoldUntil)} · Total{" "}
          {formatPesos(layawayTotal(change.previousLines))} →{" "}
          {formatPesos(layawayTotal(change.lines))}
        </span>
      </>
    );
  if (change.kind === "cancellation")
    return (
      <>
        <strong className="block text-sm">Separado cancelado</strong>
        <span className="block text-xs text-quiet">
          Motivo: {change.reason}
        </span>
      </>
    );
  if (change.kind === "saleReversed")
    return (
      <>
        <strong className="block text-sm">
          Venta reversada · vuelve a estar pagado
        </strong>
        <span className="block text-xs text-quiet">
          Motivo: {change.reason}
        </span>
      </>
    );
  const { from, to } = change;
  return (
    <>
      <strong className="block text-sm">Cambio de producto</strong>
      <span className="block text-xs text-quiet">
        {from.quantity} x {productName(from.productId)}{" "}
        {formatPesos(from.quantity * from.heldPrice)} → {to.quantity} x{" "}
        {productName(to.productId)} {formatPesos(to.quantity * to.heldPrice)}
      </span>
    </>
  );
}
