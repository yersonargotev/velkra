import { useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import { layawayState } from "@velkra/core/layaways";
import { discountPercent } from "@velkra/core/sales";
import { Icon } from "@velkra/ui/components/icon";
import { formatBogotaDateTime, formatPesos } from "@velkra/ui/lib/format";

import { customersCollection } from "../../../adapters/customers-collection";
import { layawaysCollection } from "../../../adapters/layaways-collection";
import { productsCollection } from "../../../adapters/products-collection";
import { useUserName } from "../../../adapters/users-collection";
import { InstallmentReceipt } from "../installment-receipt";
import { LayawaySummary } from "../layaway-summary";
import {
  installmentReceiptNumber,
  methodName,
  productsLine,
} from "../layaway-summary/labels";

const percent = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });

/**
 * A Layaway: its Customer, held products and prices, state, what is paid and
 * what remains, and each Installment with its Installment Receipt to print
 * or share again. While a balance remains, an Installment is one tap away.
 */
export function LayawayDetail({
  layawayId,
  notice,
  onBack,
  onInstallment,
}: {
  layawayId: string;
  notice: string | undefined;
  onBack: () => void;
  onInstallment: () => void;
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
  const [now] = useState(() => new Date());
  const [shown, setShown] = useState<string | null>(null);
  const layaway = layaways.find(({ id }) => id === layawayId);
  const customer = customers.find(({ id }) => id === layaway?.customerId);
  const customerName = customer?.details?.name ?? "Cliente";
  const names = new Map(
    products.map((product) => [product.id, product.details.name]),
  );
  const userName = useUserName();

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
            {notice ? (
              <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
                {notice}
              </output>
            ) : null}
            <LayawaySummary
              layaway={layaway}
              state={layawayState(layaway, now)}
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
                {layaway.lines.map((line) => {
                  const off = discountPercent(
                    line.referencePrice,
                    line.heldPrice,
                  );
                  return (
                    <li
                      key={line.productId}
                      className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
                    >
                      <strong className="block text-sm">
                        {names.get(line.productId) ?? "Producto"}
                      </strong>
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
                Abierto por {userName(layaway.openedBy)} ·{" "}
                {formatBogotaDateTime(layaway.openedAt)}
              </p>
            </section>

            <section aria-labelledby="installments-title">
              <h2
                id="installments-title"
                className="mb-2 text-[13px] font-semibold text-quiet"
              >
                Abonos
              </h2>
              {layaway.installments.length === 0 ? (
                <p className="px-3 py-5 text-center text-[13px] leading-[1.45] text-quiet">
                  Aún no hay abonos.
                </p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {layaway.installments.toReversed().map((installment) => {
                    const number = installmentReceiptNumber(installment);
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
          {layaway.balance > 0 ? (
            <footer className="sticky bottom-0 flex flex-col gap-2 border-t border-line bg-surface px-4 pt-3 pb-4">
              <button
                type="button"
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white"
                onClick={onInstallment}
              >
                <Icon name="plus" size={18} />
                Registrar abono
              </button>
            </footer>
          ) : null}
        </>
      ) : isReady ? (
        <p className="px-4 py-5 text-center text-[13px] text-quiet">
          Ese separado no existe en este teléfono.
        </p>
      ) : null}
    </div>
  );
}
