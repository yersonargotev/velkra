import { useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import {
  type CompleteCostsError,
  completePurchaseCosts,
  lastUnitCosts,
  type Purchase,
} from "@velkra/core/purchasing";
import { formatPesos } from "@velkra/ui/lib/format";

import { devicePorts } from "../../../adapters/device-ports";
import { productsCollection } from "../../../adapters/products-collection";
import { purchasesCollection } from "../../../adapters/purchasing-collection";
import { currentActor } from "../../../adapters/session";
import { LineCosts } from "../line-costs";

const MESSAGES: Record<CompleteCostsError["kind"], string> = {
  AdministratorOnly: "Solo un Administrador completa los costos.",
  PurchaseNotFound: "Esa compra no existe en este teléfono.",
  CostsAlreadyComplete: "Los costos de esta compra ya están completos.",
  UnitCostMissing: "Escribe el costo unitario de cada producto.",
  ProductNotFound: "Un producto no llegó en esta compra.",
  PriceNotPositivePesos:
    "El nuevo precio de referencia debe ser mayor que cero.",
  DueDateInvalid: "La fecha límite de pago no es válida.",
};

const alertClass =
  "rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad";
const inputClass =
  "min-h-[46px] w-full rounded-[10px] bg-surface px-3 text-[15px] shadow-[0_0_0_1px_var(--color-line)] outline-0";

/**
 * The Administrator completes a Purchase a Seller received without costs:
 * each Product's unit cost beside its previous cost and Reference Price,
 * which she may update, and the Payable's optional due date.
 */
export function CompletePurchaseCosts({
  purchase,
  onCompleted,
}: {
  purchase: Purchase;
  onCompleted: (total: number) => void;
}) {
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const { data: purchases } = useLiveQuery((q) =>
    q.from({ purchase: purchasesCollection }),
  );
  const [costs, setCosts] = useState<Record<string, string>>({});
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [dueDate, setDueDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const byId = new Map(products.map((product) => [product.id, product]));
  const previousCosts = lastUnitCosts(
    purchases.toSorted(
      (a, b) =>
        b.recordedAt.getTime() - a.recordedAt.getTime() ||
        b.id.localeCompare(a.id),
    ),
  );
  const total = purchase.lines.reduce(
    (sum, line) => sum + line.quantity * Number(costs[line.productId] || 0),
    0,
  );

  async function submit() {
    setSaving(true);
    setError(null);
    const result = await completePurchaseCosts(devicePorts, currentActor(), {
      purchaseId: purchase.id,
      dueDate: dueDate || null,
      lines: purchase.lines.map(({ productId }) => ({
        productId,
        unitCost: Number(costs[productId] || 0),
        referencePrice: prices[productId] ? Number(prices[productId]) : null,
      })),
    });
    setSaving(false);
    if (result.ok) onCompleted(total);
    else setError(MESSAGES[result.error.kind]);
  }

  return (
    <form
      aria-label="Completar costos"
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <ul className="flex flex-col gap-1.5">
        {purchase.lines.map((line) => {
          const product = byId.get(line.productId);
          const name = product?.details.name ?? "Producto";
          return (
            <li
              key={line.productId}
              className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
            >
              <strong className="block truncate text-sm">
                {name} × {line.quantity}
              </strong>
              <LineCosts
                name={name}
                previousCost={previousCosts.get(line.productId)}
                referencePrice={product?.referencePrice ?? null}
                unitCost={costs[line.productId] ?? ""}
                newPrice={prices[line.productId] ?? ""}
                onUnitCost={(unitCost) => {
                  setCosts((current) => ({
                    ...current,
                    [line.productId]: unitCost,
                  }));
                  setError(null);
                }}
                onNewPrice={(price) => {
                  setPrices((current) => ({
                    ...current,
                    [line.productId]: price,
                  }));
                  setError(null);
                }}
              />
            </li>
          );
        })}
      </ul>

      <label className="block">
        <span className="mb-1.5 block text-[13px] font-semibold">
          Fecha límite de pago
          <span className="font-normal text-quiet"> (opcional)</span>
        </span>
        <input
          type="date"
          className={inputClass}
          value={dueDate}
          onChange={(event) => {
            setDueDate(event.target.value);
            setError(null);
          }}
        />
      </label>

      {error ? (
        <p role="alert" className={alertClass}>
          {error}
        </p>
      ) : null}
      <div className="flex items-center gap-3">
        <span className="flex-1 text-[13px] text-quiet">
          Por pagar <strong className="text-ink">{formatPesos(total)}</strong>
        </span>
        <button
          type="submit"
          disabled={saving}
          className="min-h-12 flex-none rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white disabled:opacity-45"
        >
          Completar compra
        </button>
      </div>
    </form>
  );
}
