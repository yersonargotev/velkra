import { useLiveQuery } from "@tanstack/react-db";

import {
  estimatedMargin,
  payRefund,
  type PayRefundError,
  reversedLines,
  type Sale,
  type SaleLine,
  type SaleReversal,
  wholeSaleReversed,
} from "@velkra/core/sales";
import { Icon } from "@velkra/ui/components/icon";
import { formatBogotaDateTime, formatPesos } from "@velkra/ui/lib/format";

import { devicePorts } from "../../../adapters/device-ports";
import { productsCollection } from "../../../adapters/products-collection";
import { salesCollection } from "../../../adapters/sales-collection";
import { currentActor, useSession } from "../../../adapters/session";
import { useUserName } from "../../../adapters/users-collection";
import { methodName } from "../../cash/cash-movement-labels";
import { PayRefund } from "../pay-refund";
import { formatPercent } from "../record-sale/draft";
import { SalesReceipt } from "../sales-receipt";
import { salesReceiptNumber } from "../sales-receipt/receipt";

const REFUND_MESSAGES: Record<PayRefundError["kind"], string> = {
  AdministratorOnly: "Solo un Administrador registra reembolsos.",
  RefundNotFound: "Ese reembolso no existe en este teléfono.",
  RefundAlreadyPaid: "Ese reembolso ya está pagado.",
  TransferAccountUnavailable: "Esa cuenta ya no está disponible.",
};

const card =
  "rounded-xl bg-surface px-3.5 py-3 shadow-[0_0_0_1px_var(--color-line)]";
const sectionTitle = "mb-2 text-[13px] font-semibold text-quiet";

/**
 * One recorded Sale, as a warranty claim needs it: who sold what, when, each
 * unit's serial, the agreed prices, how it was paid, and its Sales Receipt
 * to print or share again. The Administrator also sees each line's Product
 * Cost and Estimated Margin; a Seller never does. Its Sale Reversals show
 * beside it, each with its reason and its Refund, pending until the
 * Administrator records it paid; only she reverses it.
 */
export function SaleDetail({
  saleId,
  notice,
  onBack,
  onOpenProduct,
  onReverse,
}: {
  saleId: string;
  notice?: string | undefined;
  onBack: () => void;
  onOpenProduct: (productId: string) => void;
  onReverse: () => void;
}) {
  const isAdministrator = useSession()?.actor.role === "administrator";
  const { data: sales, isReady } = useLiveQuery((q) =>
    q.from({ sale: salesCollection }),
  );
  const sale = sales.find(({ id }) => id === saleId);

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
          <h1 className="text-base font-bold">Venta</h1>
          <p className="text-xs text-quiet">
            {sale
              ? `Recibo ${salesReceiptNumber(sale)} · ${formatBogotaDateTime(sale.recordedAt)}`
              : ""}
          </p>
        </div>
      </header>
      {sale ? (
        <>
          <SaleBody
            sale={sale}
            notice={notice}
            isAdministrator={isAdministrator}
            onOpenProduct={onOpenProduct}
          />
          {isAdministrator && !wholeSaleReversed(sale) ? (
            <footer className="sticky bottom-0 border-t border-line bg-surface px-4 pt-3 pb-4">
              <button
                type="button"
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-[18px] text-[15px] font-semibold text-bad shadow-[inset_0_0_0_1.5px_var(--color-line)]"
                onClick={onReverse}
              >
                <Icon name="history" size={18} />
                Reversar venta
              </button>
            </footer>
          ) : null}
        </>
      ) : isReady ? (
        <p className="px-4 py-5 text-center text-[13px] text-quiet">
          Esa venta no existe en este teléfono.
        </p>
      ) : null}
    </div>
  );
}

function SaleBody({
  sale,
  notice,
  isAdministrator,
  onOpenProduct,
}: {
  sale: Sale;
  notice: string | undefined;
  isAdministrator: boolean;
  onOpenProduct: (productId: string) => void;
}) {
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const userName = useUserName();
  const names = new Map(products.map((p) => [p.id, p.details.name]));
  const undone = reversedLines(sale);
  const restocked = new Map(
    sale.reversals.flatMap((reversal) =>
      reversal.lines.map(({ line, restocked: back }) => [line, back] as const),
    ),
  );

  return (
    <div className="flex flex-1 flex-col gap-6 px-4 pt-1 pb-8">
      {notice ? (
        <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
          {notice}
        </output>
      ) : null}
      {undone.size > 0 ? (
        <p className="flex items-center gap-2 rounded-xl bg-warn-soft px-3.5 py-2.5 text-[13px] font-semibold text-warn">
          <Icon name="history" size={18} />
          {wholeSaleReversed(sale)
            ? "Venta reversada"
            : "Venta reversada en parte"}
        </p>
      ) : null}
      <section aria-labelledby="sale-lines-title">
        <h2 id="sale-lines-title" className={sectionTitle}>
          Productos vendidos
        </h2>
        <ul className="flex flex-col gap-1.5">
          {sale.lines.map((line, index) => {
            const name = names.get(line.productId) ?? "Producto";
            const back = restocked.get(index);
            return (
              <li key={line.productId} className={card}>
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    className="min-w-0 text-left text-sm font-semibold text-brand"
                    onClick={() => onOpenProduct(line.productId)}
                  >
                    {name}
                  </button>
                  <strong className="flex-none text-sm">
                    {formatPesos(line.quantity * line.unitPrice)}
                  </strong>
                </div>
                <p className="text-xs text-quiet">
                  {line.quantity} × {formatPesos(line.unitPrice)} · Referencia{" "}
                  {formatPesos(line.referencePrice)}
                </p>
                {isAdministrator ? (
                  <LineMargin line={line} name={name} />
                ) : null}
                {back === undefined ? null : (
                  <p className="mt-1 text-xs font-semibold text-warn">
                    Reversada ·{" "}
                    {back ? "Volvió al Stock" : "No volvió al Stock"}
                  </p>
                )}
                {line.serials.length > 0 ? (
                  <ul
                    aria-label={`Seriales de ${name}`}
                    className="mt-1.5 flex flex-wrap gap-1"
                  >
                    {line.serials.map((serial) => (
                      <li
                        key={serial}
                        className="rounded-full bg-sunk px-2 font-mono text-[12px] leading-5"
                      >
                        Serial {serial}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="sale-payment-title">
        <h2 id="sale-payment-title" className={sectionTitle}>
          Pago
        </h2>
        <dl
          className={`${card} grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-[14px]`}
        >
          {sale.payments.map((payment) => {
            const method =
              payment.method === "cash" ? "Efectivo" : payment.method.name;
            return (
              <div key={method} className="contents">
                <dt className="text-quiet">{method}</dt>
                <dd className="text-right font-semibold">
                  {formatPesos(payment.amount)}
                </dd>
              </div>
            );
          })}
          {sale.layawayId ? (
            // A converted Layaway's Installments paid it.
            <div className="contents">
              <dt className="text-quiet">Abonos del separado</dt>
              <dd className="text-right font-semibold">
                {formatPesos(sale.total)}
              </dd>
            </div>
          ) : null}
          <div className="contents">
            <dt className="font-semibold">Total</dt>
            <dd className="text-right text-base font-bold">
              {formatPesos(sale.total)}
            </dd>
          </div>
        </dl>
      </section>

      {sale.reversals.length > 0 ? (
        <section aria-labelledby="sale-reversals-title">
          <h2 id="sale-reversals-title" className={sectionTitle}>
            Reversiones
          </h2>
          <ul className="flex flex-col gap-1.5">
            {sale.reversals.map((reversal) => (
              <Reversal
                key={reversal.id}
                reversal={reversal}
                fromLayaway={sale.layawayId !== null}
                lineNames={reversal.lines.map(({ line }) => {
                  const saleLine = sale.lines[line];
                  const name =
                    names.get(saleLine?.productId ?? "") ?? "Producto";
                  return saleLine && saleLine.quantity > 1
                    ? `${saleLine.quantity} x ${name}`
                    : name;
                })}
                isAdministrator={isAdministrator}
                userName={userName}
              />
            ))}
          </ul>
        </section>
      ) : null}

      <p className="text-center text-xs text-quiet">
        Vendida por {userName(sale.recordedBy)} ·{" "}
        {formatBogotaDateTime(sale.recordedAt)}
      </p>

      <SalesReceipt sale={sale} />
    </div>
  );
}

/** One Sale Reversal: why, which lines, and the Refund it owes. */
function Reversal({
  reversal,
  fromLayaway,
  lineNames,
  isAdministrator,
  userName,
}: {
  reversal: SaleReversal;
  fromLayaway: boolean;
  lineNames: string[];
  isAdministrator: boolean;
  userName: (userId: string) => string;
}) {
  const { refund, refundPaid } = reversal;
  return (
    <li className={`${card} flex flex-col gap-1.5`}>
      <strong className="text-sm">Reversión · {lineNames.join(", ")}</strong>
      <span className="text-[13px]">Motivo: {reversal.reason}</span>
      <span className="text-xs text-quiet">
        {userName(reversal.recordedBy)} ·{" "}
        {formatBogotaDateTime(reversal.recordedAt)}
      </span>
      {fromLayaway ? (
        <p className="text-[13px] text-quiet">
          Sin reembolso: el dinero queda en el separado, que vuelve a estar
          pagado por completo.
        </p>
      ) : refundPaid ? (
        <p className="flex items-center gap-2 rounded-xl bg-ok-soft px-3 py-2 text-[13px] font-medium text-ok">
          <Icon name="check" size={16} />
          Reembolso pagado · {formatPesos(refundPaid.amount)} ·{" "}
          {methodName(refundPaid.method)} ·{" "}
          {formatBogotaDateTime(refundPaid.recordedAt)}
        </p>
      ) : (
        <>
          <p className="rounded-xl bg-warn-soft px-3 py-2 text-[13px] font-medium text-warn">
            Reembolso pendiente: {formatPesos(refund)}.
          </p>
          {isAdministrator ? (
            <PayRefund
              amount={refund}
              onPay={async (method) => {
                const result = await payRefund(devicePorts, currentActor(), {
                  reversalId: reversal.id,
                  method,
                });
                return result.ok ? null : REFUND_MESSAGES[result.error.kind];
              }}
            />
          ) : (
            <p className="text-xs text-quiet">
              El Administrador lo registra cuando entregue el dinero.
            </p>
          )}
        </>
      )}
    </li>
  );
}

/**
 * What a line's units cost the Store and its Estimated Margin: gross, in
 * pesos and as a share of the agreed price, or unknown with the cost.
 */
function LineMargin({ line, name }: { line: SaleLine; name: string }) {
  const margin = estimatedMargin(line);
  return (
    <dl
      aria-label={`Margen de ${name}`}
      className="mt-1.5 grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 border-t border-line pt-1.5 text-xs"
    >
      <dt className="text-quiet">Costo</dt>
      <dd className="text-right font-semibold">
        {line.productCost === null
          ? "Desconocido"
          : formatPesos(line.productCost)}
      </dd>
      <dt className="text-quiet">Margen estimado</dt>
      <dd
        className={`text-right font-semibold ${margin && margin.amount < 0 ? "text-bad" : ""}`}
      >
        {margin
          ? `${formatPesos(margin.amount)} · ${formatPercent(margin.percent)} %`
          : "Desconocido"}
      </dd>
    </dl>
  );
}
