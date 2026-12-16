import { useForm } from "@tanstack/react-form";
import { useState } from "react";

import type { Product } from "@velkra/core/catalog";
import {
  type Purchase,
  voidPurchase,
  type VoidPurchaseError,
} from "@velkra/core/purchasing";
import { listStock } from "@velkra/core/stock";

import { devicePorts } from "../../../adapters/device-ports";
import { currentActor } from "../../../adapters/session";

const MESSAGES: Record<
  Exclude<VoidPurchaseError["kind"], "StockWouldGoNegative">,
  string
> = {
  AdministratorOnly: "Solo un Administrador anula compras.",
  PurchaseNotFound: "Esa compra no existe en este teléfono.",
  AlreadyVoided: "Esta compra ya está anulada.",
  ReasonMissing: "Falta el motivo.",
};

const alertClass =
  "rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad";

/**
 * Asks for the reason before voiding a Purchase recorded by mistake, so it can
 * be recorded again. A void that would leave a Product's known Stock below
 * zero is refused, and offers to adjust that Product's Stock instead.
 */
export function VoidPurchase({
  purchase,
  products,
  onVoided,
  onCancel,
  onAdjustStock,
}: {
  purchase: Purchase;
  products: ReadonlyMap<string, Product>;
  /** Receives what was paid toward it, now held as the Supplier's advance. */
  onVoided: (heldAsAdvance: number) => void;
  onCancel: () => void;
  onAdjustStock: (productId: string) => void;
}) {
  const [error, setError] = useState<VoidPurchaseError | null>(null);
  const form = useForm({
    defaultValues: { reason: "" },
    onSubmit: async ({ value }) => {
      setError(null);
      const result = await voidPurchase(
        devicePorts,
        currentActor(),
        { purchaseId: purchase.id, reason: value.reason },
        () => listStock(devicePorts),
      );
      if (result.ok) onVoided(result.heldAsAdvance);
      else setError(result.error);
    },
  });
  const name = (productId: string) =>
    products.get(productId)?.details.name ?? "Producto";

  return (
    <form
      aria-label="Anular compra"
      className="flex flex-col gap-3 rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <strong className="text-sm">Anular compra</strong>
      <form.Field name="reason">
        {(field) => (
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-semibold">
              Motivo de la anulación
            </span>
            <input
              autoComplete="off"
              placeholder="Ej.: los costos estaban errados"
              className="min-h-[46px] w-full rounded-[10px] bg-sunk px-3 text-[15px] outline-0"
              value={field.state.value}
              onChange={(event) => {
                field.handleChange(event.target.value);
                setError(null);
              }}
            />
          </label>
        )}
      </form.Field>
      <p className="text-[13px] leading-[1.45] text-quiet">
        La compra queda en la lista, marcada como anulada: lo que sigue en Stock
        de ella sale, lo pagado queda como anticipo del proveedor y las ventas
        anteriores conservan su costo. Luego regístrala de nuevo.
      </p>
      {error?.kind === "StockWouldGoNegative" ? (
        <div role="alert" className={alertClass}>
          {error.products.map(({ productId, stock, removing }) => (
            <p key={productId}>
              Anularla dejaría el Stock de {name(productId)} en{" "}
              {stock - removing} (hay {stock}, saldrían {removing}). Registra un
              ajuste de Stock en su lugar.
            </p>
          ))}
          <div className="mt-2 flex flex-wrap gap-1.5">
            {error.products.map(({ productId }) => (
              <button
                key={productId}
                type="button"
                className="min-h-9 rounded-full bg-surface px-[13px] text-[13px] font-semibold text-ink"
                onClick={() => onAdjustStock(productId)}
              >
                Ajustar Stock de {name(productId)}
              </button>
            ))}
          </div>
        </div>
      ) : error ? (
        <p role="alert" className={alertClass}>
          {MESSAGES[error.kind]}
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          className="min-h-11 rounded-xl bg-sunk text-[14px] font-semibold"
          onClick={onCancel}
        >
          Cancelar
        </button>
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-11 rounded-xl bg-bad text-[14px] font-semibold text-white disabled:opacity-45"
            >
              Sí, anular
            </button>
          )}
        </form.Subscribe>
      </div>
    </form>
  );
}
