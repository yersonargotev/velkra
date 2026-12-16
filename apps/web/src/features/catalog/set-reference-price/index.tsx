import { useForm } from "@tanstack/react-form";
import { useState } from "react";

import {
  type Product,
  setReferencePrice,
  type SetReferencePriceError,
} from "@velkra/core/catalog";
import { formatDigits } from "@velkra/ui/lib/format";

import { devicePorts } from "../../../adapters/device-ports";
import { currentActor } from "../../../adapters/session";

const MESSAGES: Record<SetReferencePriceError["kind"], string> = {
  AdministratorOnly: "Solo un Administrador fija el precio de referencia.",
  PriceNotPositivePesos: "Falta el precio.",
  ProductNotFound: "Ese producto no existe en este teléfono.",
  NothingChanged: "Ese ya es su precio.",
};

/**
 * The Administrator sets or changes a Product's Reference Price inline, on
 * the Product or in her Review List. `onSet` receives the price she set.
 */
export function ReferencePriceForm({
  product,
  onSet,
}: {
  product: Product;
  onSet: (price: number) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: { price: "" },
    onSubmit: async ({ value, formApi }) => {
      setError(null);
      const price = Number(value.price || 0);
      const result = await setReferencePrice(devicePorts, currentActor(), {
        productId: product.id,
        price,
      });
      if (!result.ok) {
        setError(MESSAGES[result.error.kind]);
        return;
      }
      formApi.reset();
      onSet(price);
    },
  });

  return (
    <form
      aria-label={`Precio de ${product.details.name}`}
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <div className="flex gap-2">
        <form.Field name="price">
          {(field) => (
            <span className="flex min-h-11 min-w-0 flex-1 items-center gap-1 rounded-[10px] bg-sunk px-3">
              <span className="font-semibold text-faint">$</span>
              <input
                aria-label={`Precio de referencia de ${product.details.name}`}
                inputMode="numeric"
                autoComplete="off"
                placeholder={
                  product.referencePrice === null
                    ? "Fijar precio"
                    : "Cambiar precio"
                }
                className="h-11 min-w-0 flex-1 bg-transparent text-[16px] font-semibold outline-0"
                value={formatDigits(field.state.value)}
                onChange={(event) => {
                  // Twelve digits stay exact as integer pesos.
                  field.handleChange(
                    event.target.value.replace(/\D/g, "").slice(0, 12),
                  );
                  setError(null);
                }}
              />
            </span>
          )}
        </form.Field>
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-11 flex-none rounded-xl bg-brand px-4 text-[14px] font-semibold text-white disabled:opacity-45"
            >
              Fijar precio
            </button>
          )}
        </form.Subscribe>
      </div>
      {error ? (
        <p
          role="alert"
          className="mt-2 rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad"
        >
          {error}
        </p>
      ) : null}
    </form>
  );
}
