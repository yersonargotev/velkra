import { useLiveQuery } from "@tanstack/react-db";
import { useForm } from "@tanstack/react-form";
import { useState } from "react";

import {
  setDiscountLimit,
  type SetDiscountLimitError,
} from "@velkra/core/sales";

import { devicePorts } from "../../../adapters/device-ports";
import { discountLimitCollection } from "../../../adapters/discount-limit-collection";
import { currentActor } from "../../../adapters/session";

const MESSAGES: Record<SetDiscountLimitError["kind"], string> = {
  AdministratorOnly: "Solo un Administrador puede hacerlo.",
  PercentInvalid: "Escribe un porcentaje de 0 a 100.",
};

const alertClass =
  "rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad";

/**
 * The Administrator's Discount Limit: a Seller's Sale Line with a larger
 * Discount needs her Authorization before it is paid.
 */
export function DiscountLimit() {
  const { data } = useLiveQuery((q) =>
    q.from({ limit: discountLimitCollection }),
  );
  const current = data[0]?.percent ?? 0;
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const form = useForm({
    defaultValues: { percent: "" },
    onSubmit: async ({ value, formApi }) => {
      setError(null);
      if (value.percent === "") {
        setError("Falta el porcentaje.");
        return;
      }
      const percent = Number(value.percent);
      const result = await setDiscountLimit(devicePorts, currentActor(), {
        percent,
      });
      if (!result.ok) {
        setError(MESSAGES[result.error.kind]);
        return;
      }
      formApi.reset();
      setNotice(`Tope de descuento guardado · ${percent} %`);
    },
  });

  return (
    <form
      aria-labelledby="discount-limit-title"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <h2
        id="discount-limit-title"
        className="text-[13px] font-semibold text-quiet"
      >
        Tope de descuento
      </h2>
      <p className="mt-1 text-[13px] leading-[1.45] text-quiet">
        {current === 0
          ? "Sin tope: todo descuento de un vendedor pide tu Autorización."
          : `Un vendedor da hasta ${current} % de descuento sobre la referencia; más pide tu Autorización.`}
      </p>
      {notice ? (
        <output className="mt-2 block rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
          {notice}
        </output>
      ) : null}
      <div className="mt-2 flex gap-2">
        <form.Field name="percent">
          {(field) => (
            <span className="flex min-h-12 min-w-0 flex-1 items-center gap-1 rounded-[10px] bg-sunk px-3">
              <input
                aria-label="Porcentaje del tope de descuento"
                inputMode="numeric"
                autoComplete="off"
                placeholder={String(current)}
                className="h-12 min-w-0 flex-1 bg-transparent text-[17px] font-semibold outline-0"
                value={field.state.value}
                onChange={(event) => {
                  field.handleChange(
                    event.target.value.replace(/\D/g, "").slice(0, 3),
                  );
                  setError(null);
                  setNotice(null);
                }}
              />
              <span className="font-semibold text-faint">%</span>
            </span>
          )}
        </form.Field>
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-12 flex-none rounded-xl bg-brand px-4 text-[14px] font-semibold text-white disabled:opacity-45"
            >
              Fijar tope de descuento
            </button>
          )}
        </form.Subscribe>
      </div>
      {error ? (
        <p role="alert" className={`mt-2 ${alertClass}`}>
          {error}
        </p>
      ) : null}
    </form>
  );
}
