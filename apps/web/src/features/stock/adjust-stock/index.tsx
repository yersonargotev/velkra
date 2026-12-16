import { useForm } from "@tanstack/react-form";
import { useState } from "react";

import type { Product } from "@velkra/core/catalog";
import { adjustStock, type AdjustStockError } from "@velkra/core/stock";

import { devicePorts } from "../../../adapters/device-ports";
import { currentActor } from "../../../adapters/session";

const MESSAGES: Record<AdjustStockError["kind"], string> = {
  AdministratorOnly: "Solo un Administrador ajusta el Stock.",
  ReasonMissing: "Falta el motivo.",
  ProductNotFound: "Ese producto no existe en este teléfono.",
  QuantityNotWholeNumber: "Faltan las unidades.",
  ProductUncounted: "Este producto está sin contar: cuéntalo primero.",
};

const alertClass =
  "rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad";
const field =
  "min-h-[46px] w-full rounded-[10px] bg-sunk px-3 text-[15px] outline-0";

/**
 * The Administrator corrects a counted Product's Stock by some units, with a
 * reason, as for a damaged or missing unit. `onAdjusted` receives the new Stock.
 */
export function AdjustStockForm({
  product,
  onAdjusted,
}: {
  product: Product;
  onAdjusted: (stock: number) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: { direction: -1, units: "", reason: "" },
    onSubmit: async ({ value, formApi }) => {
      setError(null);
      const result = await adjustStock(devicePorts, currentActor(), {
        productId: product.id,
        quantity: value.direction * Number(value.units || 0),
        reason: value.reason,
      });
      if (!result.ok) {
        setError(MESSAGES[result.error.kind]);
        return;
      }
      formApi.reset();
      onAdjusted(result.stock);
    },
  });

  return (
    <form
      aria-label="Ajustar Stock"
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <strong className="text-sm">Ajustar Stock</strong>
      <form.Field name="direction">
        {(direction) => (
          <fieldset className="grid grid-cols-2 gap-1 rounded-[11px] bg-sunk p-[3px]">
            <legend className="sr-only">Dirección del ajuste</legend>
            {[
              { value: -1, label: "Restar" },
              { value: 1, label: "Sumar" },
            ].map((choice) => (
              <button
                key={choice.label}
                type="button"
                aria-pressed={direction.state.value === choice.value}
                className="min-h-10 rounded-lg text-[13px] font-semibold aria-pressed:bg-surface aria-pressed:text-brand aria-pressed:shadow-[0_1px_3px_rgba(0,0,0,0.1)]"
                onClick={() => direction.handleChange(choice.value)}
              >
                {choice.label}
              </button>
            ))}
          </fieldset>
        )}
      </form.Field>
      <form.Field name="units">
        {(units) => (
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-semibold">
              Unidades
            </span>
            <input
              inputMode="numeric"
              autoComplete="off"
              className={field}
              value={units.state.value}
              onChange={(event) => {
                units.handleChange(
                  event.target.value.replace(/\D/g, "").slice(0, 6),
                );
                setError(null);
              }}
            />
          </label>
        )}
      </form.Field>
      <form.Field name="reason">
        {(reason) => (
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-semibold">
              Motivo del ajuste
            </span>
            <input
              autoComplete="off"
              placeholder="Ej.: llegó rota"
              className={field}
              value={reason.state.value}
              onChange={(event) => {
                reason.handleChange(event.target.value);
                setError(null);
              }}
            />
          </label>
        )}
      </form.Field>
      {error ? (
        <p role="alert" className={alertClass}>
          {error}
        </p>
      ) : null}
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(isSubmitting) => (
          <button
            type="submit"
            disabled={isSubmitting}
            className="min-h-11 rounded-xl bg-brand text-[14px] font-semibold text-white disabled:opacity-45"
          >
            Guardar ajuste
          </button>
        )}
      </form.Subscribe>
    </form>
  );
}
