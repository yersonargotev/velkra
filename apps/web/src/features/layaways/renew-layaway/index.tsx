import { useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import {
  holdUntilDate,
  type Layaway,
  layawayState,
  layawayTotal,
  renewLayaway,
  type RenewLayawayError,
} from "@velkra/core/layaways";
import { beyondDiscountLimit, discountPercent } from "@velkra/core/sales";
import { Icon } from "@velkra/ui/components/icon";
import {
  formatCalendarDate,
  formatDigits,
  formatPesos,
} from "@velkra/ui/lib/format";

import { customersCollection } from "../../../adapters/customers-collection";
import { devicePorts } from "../../../adapters/device-ports";
import { discountLimitCollection } from "../../../adapters/discount-limit-collection";
import { layawaysCollection } from "../../../adapters/layaways-collection";
import { productsCollection } from "../../../adapters/products-collection";
import { currentActor, useSession } from "../../../adapters/session";
import {
  AuthorizationSheet,
  type GrantedAuthorization,
} from "../../access/authorize";

const MESSAGES: Record<RenewLayawayError["kind"], string> = {
  LayawayNotFound: "Ese separado no existe en este teléfono.",
  LayawayNotExpired: "Solo se renueva un separado vencido con saldo.",
  LinesDoNotMatch: "El separado cambió. Vuelve a abrir la renovación.",
  PriceNotPositivePesos: "Hay un precio en cero.",
  ProductNotFound: "Un producto del separado no existe en este teléfono.",
  ReferencePriceMissing:
    "Un producto no tiene precio de referencia: el Administrador debe fijarlo.",
  DiscountBeyondLimit: "Un descuento supera el tope: pide Autorización.",
};

/** Usual reasons for a Discount beyond the Discount Limit. */
const DISCOUNT_REASONS = [
  "Cliente frecuente",
  "Producto con detalle",
  "Igualar precio",
];

const percent = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });

/** Typed money as digits only, twelve at most, which stay exact as integer pesos. */
function digits(value: string) {
  return value.replace(/\D/g, "").slice(0, 12);
}

const badge =
  "inline-flex items-center gap-1 rounded-full px-2 text-[11px] leading-5 font-semibold";

/**
 * A Layaway Renewal: an Expired Layaway, its Installments and history kept,
 * holds each line at a new price, beside the Product's Reference Price now,
 * for five months from today. A Seller's Discount beyond the Discount Limit
 * renews it only once an Administrator authorizes it in person.
 */
export function RenewLayaway({
  layawayId,
  onBack,
  onRenewed,
}: {
  layawayId: string;
  onBack: () => void;
  onRenewed: (layaway: Layaway) => void;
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
  const { data: limits } = useLiveQuery((q) =>
    q.from({ limit: discountLimitCollection }),
  );
  const limit = limits[0]?.percent ?? 0;
  // The Administrator's own Discounts need no Authorization.
  const isSeller = useSession()?.actor.role === "seller";
  const [now] = useState(() => new Date());
  const layaway = layaways.find(({ id }) => id === layawayId);
  const customer = customers.find(({ id }) => id === layaway?.customerId);
  const byId = new Map(products.map((product) => [product.id, product]));
  // Each line's new price as typed, by its place; its held price until typed.
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [authorization, setAuthorization] =
    useState<GrantedAuthorization | null>(null);
  const [authorizing, setAuthorizing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const lines = (layaway?.lines ?? []).map((line, index) => {
    const product = byId.get(line.productId);
    return {
      index,
      name: product?.details.name ?? "Producto",
      quantity: line.quantity,
      referencePrice: product?.referencePrice ?? line.referencePrice,
      price: Number(typed[index] ?? line.heldPrice),
      typed: typed[index] ?? String(line.heldPrice),
    };
  });
  const total = layawayTotal(
    lines.map(({ quantity, price }) => ({ quantity, heldPrice: price })),
  );
  const beyondLimit = isSeller
    ? lines.filter(
        (line) =>
          line.price > 0 &&
          beyondDiscountLimit(line.referencePrice, line.price, limit),
      )
    : [];
  const paid = layaway?.paid ?? 0;

  function type(index: number, value: string) {
    setTyped({ ...typed, [index]: digits(value) });
    // Changed prices need a new Authorization.
    setAuthorization(null);
    setError(null);
  }

  function submit() {
    if (lines.some((line) => line.price <= 0)) {
      setError(MESSAGES.PriceNotPositivePesos);
      return;
    }
    if (beyondLimit.length > 0 && !authorization) {
      setAuthorizing(true);
      return;
    }
    void renew(authorization);
  }

  async function renew(granted: GrantedAuthorization | null) {
    setSaving(true);
    const actor = currentActor();
    const result = await renewLayaway(
      devicePorts,
      granted ? { ...actor, authorization: granted.authorization } : actor,
      {
        layawayId,
        lines: lines.map(({ price }) => ({ heldPrice: price })),
      },
    );
    setSaving(false);
    if (result.ok) onRenewed(result.layaway);
    else setError(MESSAGES[result.error.kind]);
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
          <h1 className="text-base font-bold">Renovar separado</h1>
          <p className="text-xs text-quiet">
            {customer?.details?.name ?? "Cliente"}
          </p>
        </div>
      </header>

      {authorizing ? (
        <AuthorizationSheet
          title={
            limit === 0
              ? "Este descuento pide Autorización"
              : `Este descuento supera el tope del ${limit} %`
          }
          reasons={DISCOUNT_REASONS}
          cancelLabel="Volver a la renovación"
          onAuthorized={(granted) => {
            setAuthorizing(false);
            setAuthorization(granted);
            void renew(granted);
          }}
          onCancel={() => setAuthorizing(false)}
        >
          <ul className="flex flex-col gap-1.5">
            {beyondLimit.map((line) => (
              <li
                key={line.index}
                className="flex items-center gap-3 rounded-xl bg-sunk px-3 py-2"
              >
                <span className="min-w-0 flex-1">
                  <strong className="block truncate text-sm">
                    {line.name}
                  </strong>
                  <span className="block text-xs text-quiet">
                    <s>{formatPesos(line.referencePrice)}</s> →{" "}
                    {formatPesos(line.price)}
                  </span>
                </span>
                <span className="rounded-full bg-warn-soft px-2 text-[12px] leading-5 font-semibold text-warn">
                  −
                  {percent.format(
                    discountPercent(line.referencePrice, line.price),
                  )}{" "}
                  %
                </span>
              </li>
            ))}
          </ul>
        </AuthorizationSheet>
      ) : null}

      {layaway ? (
        <>
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 pt-1 pb-5">
            {layawayState(layaway, now) === "expired" ? (
              <p className="rounded-xl bg-warn-soft px-3 py-2 text-[13px] font-medium text-warn">
                Venció el {formatCalendarDate(layaway.holdUntil)}. La renovación
                guarda los precios hasta{" "}
                {formatCalendarDate(holdUntilDate(now))}.
              </p>
            ) : (
              <p className="rounded-xl bg-sunk px-3 py-2 text-[13px] font-medium">
                {MESSAGES.LayawayNotExpired}
              </p>
            )}

            <section aria-labelledby="renewal-lines-title">
              <h2
                id="renewal-lines-title"
                className="mb-2 text-[13px] font-semibold text-quiet"
              >
                Nuevos precios guardados
              </h2>
              <ul className="flex flex-col gap-1.5">
                {lines.map((line) => {
                  const off =
                    line.price > 0
                      ? discountPercent(line.referencePrice, line.price)
                      : 0;
                  const needed = beyondLimit.includes(line);
                  return (
                    <li
                      key={line.index}
                      className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
                    >
                      <strong className="block text-sm">
                        {line.quantity > 1 ? `${line.quantity} x ` : ""}
                        {line.name}
                      </strong>
                      <span className="mt-2 flex min-h-11 items-center gap-1 rounded-[10px] bg-sunk px-3">
                        <span className="font-semibold text-faint">$</span>
                        <input
                          aria-label={`Nuevo precio de ${line.name}`}
                          inputMode="numeric"
                          autoComplete="off"
                          placeholder="0"
                          className="h-11 min-w-0 flex-1 bg-transparent text-[16px] font-semibold outline-0"
                          value={formatDigits(line.typed)}
                          onChange={(event) =>
                            type(line.index, event.target.value)
                          }
                        />
                      </span>
                      <span className="mt-2 flex flex-wrap items-center gap-1">
                        <span className="text-xs text-quiet">
                          Referencia {formatPesos(line.referencePrice)}
                          {line.quantity > 1 ? " c/u" : ""}
                        </span>
                        {off > 0 && needed && !authorization ? (
                          <span className={`${badge} bg-warn-soft text-warn`}>
                            <Icon name="shield" size={14} />
                            Descuento {percent.format(off)} % · pide
                            Autorización
                          </span>
                        ) : off > 0 && needed ? (
                          <span className={`${badge} bg-ok-soft text-ok`}>
                            <Icon name="shield" size={14} />
                            Descuento {percent.format(off)} % · autorizado
                          </span>
                        ) : off > 0 ? (
                          <span className={`${badge} bg-sunk text-quiet`}>
                            Descuento {percent.format(off)} %
                          </span>
                        ) : off < 0 ? (
                          <span className={`${badge} bg-sunk text-quiet`}>
                            {percent.format(-off)} % sobre la referencia
                          </span>
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section
              aria-label="Después de renovar"
              className="flex flex-col gap-1 rounded-xl bg-surface p-3 text-[13px] shadow-[0_0_0_1px_var(--color-line)]"
            >
              <p className="flex justify-between">
                <span className="text-quiet">Total del separado</span>
                <span>
                  {formatPesos(layaway.total)} → {formatPesos(total)}
                </span>
              </p>
              <p className="flex justify-between">
                <span className="text-quiet">Abonado</span>
                <span>{formatPesos(paid)}</span>
              </p>
              <p className="flex justify-between text-[15px]">
                <span className="text-quiet">Nuevo saldo</span>
                <strong>{formatPesos(Math.max(0, total - paid))}</strong>
              </p>
              {paid > total ? (
                <p className="font-medium text-warn">
                  Reembolso pendiente: {formatPesos(paid - total)}.
                </p>
              ) : null}
              <p className="text-xs leading-[1.45] text-quiet">
                Los abonos y el historial del separado se conservan.
              </p>
            </section>
          </div>

          <footer className="sticky bottom-0 flex flex-col gap-2 border-t border-line bg-surface px-4 pt-3 pb-4">
            {error ? (
              <p
                role="alert"
                className="rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad"
              >
                {error}
              </p>
            ) : null}
            <button
              type="button"
              disabled={saving}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white disabled:opacity-45"
              onClick={submit}
            >
              Renovar separado · {formatPesos(total)}
            </button>
          </footer>
        </>
      ) : isReady ? (
        <p className="px-4 py-5 text-center text-[13px] text-quiet">
          Ese separado no existe en este teléfono.
        </p>
      ) : null}
    </div>
  );
}
