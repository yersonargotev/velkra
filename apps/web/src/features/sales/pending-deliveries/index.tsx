import { useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import {
  receiptNumber,
  recordDelivery,
  type RecordDeliveryError,
} from "@velkra/core/sales";
import { Icon } from "@velkra/ui/components/icon";
import { formatBogotaDate, formatBogotaDateTime } from "@velkra/ui/lib/format";

import { customersCollection } from "../../../adapters/customers-collection";
import { devicePorts } from "../../../adapters/device-ports";
import { devicePrefixes } from "../../../adapters/enrollment";
import { pendingDeliveriesCollection } from "../../../adapters/pending-deliveries-collection";
import { productsCollection } from "../../../adapters/products-collection";
import { currentActor } from "../../../adapters/session";
import { useUserName } from "../../../adapters/users-collection";

const card =
  "rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]";

const MESSAGES: Record<RecordDeliveryError["kind"], string> = {
  PendingDeliveryNotFound: "Esa entrega no existe en este teléfono.",
  AlreadyDelivered: "Esa entrega ya estaba registrada.",
};

const bogotaDay = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "America/Bogota",
});

/** A moment's date in America/Bogota, as the UTC midnight of that date. */
function bogotaMidnight(date: Date) {
  return Date.parse(bogotaDay.format(date));
}

/** Whole days between two moments' dates in America/Bogota. */
function daysBetween(from: Date, to: Date) {
  return Math.round((bogotaMidnight(to) - bogotaMidnight(from)) / 86_400_000);
}

/** How long a Pending Delivery has waited, as "Vendido hoy" or "Hace 3 días". */
function ageLabel(days: number) {
  if (days <= 0) return "Vendido hoy";
  if (days === 1) return "Vendido ayer";
  return `Hace ${days} días`;
}

/** Home's count of Pending Deliveries still waiting at the Store; nothing when none. */
export function PendingDeliveryCount() {
  const { data } = useLiveQuery((q) =>
    q.from({ delivery: pendingDeliveriesCollection }),
  );
  const count = data.filter((delivery) => delivery.delivered === null).length;
  return count > 0 ? (
    <span className="rounded-full bg-warn-soft px-1.5 text-[11px] leading-5 font-semibold text-warn">
      {count}
    </span>
  ) : null;
}

/**
 * The Pending Deliveries screen: what waits at the Store, the oldest first so
 * it is followed up, and what was handed over, with who delivered it and
 * when. Any User records a delivery; none expires.
 */
export function PendingDeliveries({ onBack }: { onBack: () => void }) {
  const { data: deliveries, isReady } = useLiveQuery((q) =>
    q.from({ delivery: pendingDeliveriesCollection }),
  );
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const { data: customers } = useLiveQuery((q) =>
    q.from({ customer: customersCollection }),
  );
  const userName = useUserName();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Ages are read when the screen opens.
  const [now] = useState(() => new Date());
  const prefixes = devicePrefixes(null);

  const productName = (id: string) =>
    products.find((product) => product.id === id)?.details.name ?? "Producto";
  const customerOf = (id: string | null) =>
    customers.find((customer) => customer.id === id)?.details ?? null;
  const waiting = deliveries
    .filter((delivery) => delivery.delivered === null)
    // A live query keeps no order: the oldest Sale first, as core lists them.
    .toSorted((a, b) => a.soldAt.getTime() - b.soldAt.getTime());
  const delivered = deliveries
    .flatMap((delivery) =>
      delivery.delivered
        ? [{ ...delivery, delivered: delivery.delivered }]
        : [],
    )
    .toSorted((a, b) => b.delivered.at.getTime() - a.delivered.at.getTime());

  async function deliver(saleId: string, line: number, name: string) {
    const result = await recordDelivery(devicePorts, currentActor(), {
      saleId,
      line,
    });
    setConfirming(null);
    if (result.ok) {
      setError(null);
      setNotice(`Entrega registrada · ${name}`);
    } else setError(MESSAGES[result.error.kind]);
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
        <div className="text-center">
          <h1 className="text-base font-bold">Entregas pendientes</h1>
          <p className="text-xs text-quiet">Pagadas, aún en la tienda</p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-4 px-4 pt-1 pb-8">
        {notice ? (
          <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
            {notice}
          </output>
        ) : null}
        {error ? (
          <p
            role="alert"
            className="rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad"
          >
            {error}
          </p>
        ) : null}

        <section aria-labelledby="waiting-title">
          <h2
            id="waiting-title"
            className="mb-2 text-[13px] font-semibold text-quiet"
          >
            Por entregar, la más antigua primero
          </h2>
          {isReady && waiting.length === 0 ? (
            <p className="px-3 py-5 text-center text-[13px] leading-[1.45] text-quiet">
              No hay entregas pendientes.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {waiting.map((delivery) => {
                const name = productName(delivery.productId);
                const customer = customerOf(delivery.customerId);
                const days = daysBetween(delivery.soldAt, now);
                const number = receiptNumber(
                  prefixes[delivery.deviceId] ?? "?",
                  delivery.receiptSeq,
                );
                return (
                  <li
                    key={delivery.id}
                    aria-label={`Entrega de ${name}`}
                    className={card}
                  >
                    <div className="flex items-start gap-3">
                      <span className="grid size-[34px] flex-none place-items-center rounded-[10px] bg-sunk">
                        <Icon name="truck" size={18} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <strong className="block text-sm">
                          {delivery.quantity} x {name}
                        </strong>
                        <span className="block text-xs text-quiet">
                          {customer
                            ? `${customer.name} · ${customer.phone}`
                            : "Cliente sin datos"}
                        </span>
                        {delivery.serials.length > 0 ? (
                          <span className="block font-mono text-xs text-quiet">
                            {delivery.serials
                              .map((serial) => `Serial ${serial}`)
                              .join(" · ")}
                          </span>
                        ) : null}
                        <span className="block text-xs text-quiet">
                          Recibo {number} · {formatBogotaDate(delivery.soldAt)}
                        </span>
                      </span>
                      <span
                        className={`flex-none rounded-full px-2 text-[11px] leading-5 font-semibold ${days >= 7 ? "bg-warn-soft text-warn" : "bg-sunk text-quiet"}`}
                      >
                        {ageLabel(days)}
                      </span>
                    </div>
                    {confirming === delivery.id ? (
                      <div
                        role="alertdialog"
                        aria-label={`¿Entregar ${name}?`}
                        className="mt-2 flex flex-col gap-2 border-t border-line pt-2"
                      >
                        <p className="text-[13px]">
                          Queda registrado que tú lo entregas ahora
                          {customer ? ` a ${customer.name}` : ""}.
                        </p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            className="min-h-11 flex-1 rounded-xl bg-sunk px-3 text-[14px] font-semibold"
                            onClick={() => setConfirming(null)}
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            className="min-h-11 flex-1 rounded-xl bg-brand px-3 text-[14px] font-semibold text-white"
                            onClick={() =>
                              void deliver(delivery.saleId, delivery.line, name)
                            }
                          >
                            Confirmar entrega
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl text-[14px] font-semibold text-brand shadow-[inset_0_0_0_1.5px_var(--color-line)]"
                        onClick={() => {
                          setNotice(null);
                          setConfirming(delivery.id);
                        }}
                      >
                        <Icon name="check" size={18} />
                        Registrar entrega
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {delivered.length > 0 ? (
          <section aria-labelledby="delivered-title">
            <h2
              id="delivered-title"
              className="mb-2 text-[13px] font-semibold text-quiet"
            >
              Entregadas
            </h2>
            <ul className="flex flex-col gap-1.5">
              {delivered.map((delivery) => {
                const name = productName(delivery.productId);
                const customer = customerOf(delivery.customerId);
                return (
                  <li key={delivery.id} className={card}>
                    <strong className="block text-sm">
                      {delivery.quantity} x {name}
                    </strong>
                    <span className="block text-xs text-quiet">
                      {customer?.name ?? "Cliente sin datos"}
                    </span>
                    <span className="block text-xs text-quiet">
                      Entregado por {userName(delivery.delivered.by)} ·{" "}
                      {formatBogotaDateTime(delivery.delivered.at)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}
