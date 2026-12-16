import { useLiveQuery } from "@tanstack/react-db";

import { estimatedMargin, type Sale, type SaleLine } from "@velkra/core/sales";
import { Icon } from "@velkra/ui/components/icon";
import { formatBogotaDateTime, formatPesos } from "@velkra/ui/lib/format";

import { productsCollection } from "../../../adapters/products-collection";
import { salesCollection } from "../../../adapters/sales-collection";
import { useSession } from "../../../adapters/session";
import { useUserName } from "../../../adapters/users-collection";
import { formatPercent } from "../record-sale/draft";
import { SalesReceipt } from "../sales-receipt";
import { salesReceiptNumber } from "../sales-receipt/receipt";

const card =
  "rounded-xl bg-surface px-3.5 py-3 shadow-[0_0_0_1px_var(--color-line)]";
const sectionTitle = "mb-2 text-[13px] font-semibold text-quiet";

/**
 * One recorded Sale, as a warranty claim needs it: who sold what, when, each
 * unit's serial, the agreed prices, how it was paid, and its Sales Receipt
 * to print or share again. The Administrator also sees each line's Product
 * Cost and Estimated Margin; a Seller never does.
 */
export function SaleDetail({
  saleId,
  onBack,
  onOpenProduct,
}: {
  saleId: string;
  onBack: () => void;
  onOpenProduct: (productId: string) => void;
}) {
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
        <SaleBody sale={sale} onOpenProduct={onOpenProduct} />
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
  onOpenProduct,
}: {
  sale: Sale;
  onOpenProduct: (productId: string) => void;
}) {
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const userName = useUserName();
  const isAdministrator = useSession()?.actor.role === "administrator";
  const names = new Map(products.map((p) => [p.id, p.details.name]));

  return (
    <div className="flex flex-1 flex-col gap-6 px-4 pt-1 pb-8">
      <section aria-labelledby="sale-lines-title">
        <h2 id="sale-lines-title" className={sectionTitle}>
          Productos vendidos
        </h2>
        <ul className="flex flex-col gap-1.5">
          {sale.lines.map((line) => {
            const name = names.get(line.productId) ?? "Producto";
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

      <p className="text-center text-xs text-quiet">
        Vendida por {userName(sale.recordedBy)} ·{" "}
        {formatBogotaDateTime(sale.recordedAt)}
      </p>

      <SalesReceipt sale={sale} />
    </div>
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
