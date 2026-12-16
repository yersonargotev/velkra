import { useLiveQuery } from "@tanstack/react-db";
import { useForm } from "@tanstack/react-form";
import { useState } from "react";

import {
  setExpenseThreshold,
  type SetExpenseThresholdError,
} from "@velkra/core/oversight";
import { formatDigits, formatPesos } from "@velkra/ui/lib/format";

import { devicePorts } from "../../../adapters/device-ports";
import { expenseThresholdCollection } from "../../../adapters/review-list-collection";
import { currentActor } from "../../../adapters/session";

const MESSAGES: Record<SetExpenseThresholdError["kind"], string> = {
  AdministratorOnly: "Solo un Administrador puede hacerlo.",
  AmountNotPositivePesos: "Falta el monto.",
};

const alertClass =
  "rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad";

/**
 * The Administrator's Expense threshold: Expenses recorded above it are
 * recorded as usual and flagged for her review.
 */
export function ExpenseThreshold() {
  const { data } = useLiveQuery((q) =>
    q.from({ threshold: expenseThresholdCollection }),
  );
  const current = data[0]?.amount ?? null;
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const form = useForm({
    defaultValues: { amount: "" },
    onSubmit: async ({ value, formApi }) => {
      setError(null);
      const amount = Number(value.amount || 0);
      const result = await setExpenseThreshold(devicePorts, currentActor(), {
        amount,
      });
      if (!result.ok) {
        setError(MESSAGES[result.error.kind]);
        return;
      }
      formApi.reset();
      setNotice(`Tope guardado · ${formatPesos(amount)}`);
    },
  });

  return (
    <form
      aria-labelledby="threshold-title"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <h2 id="threshold-title" className="text-[13px] font-semibold text-quiet">
        Tope de gastos
      </h2>
      <p className="mt-1 text-[13px] leading-[1.45] text-quiet">
        {current === null
          ? "Sin tope: ningún gasto entra a revisión por su monto."
          : `Los gastos de más de ${formatPesos(current)} se registran y entran a revisión.`}
      </p>
      {notice ? (
        <output className="mt-2 block rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
          {notice}
        </output>
      ) : null}
      <div className="mt-2 flex gap-2">
        <form.Field name="amount">
          {(field) => (
            <span className="flex min-h-12 min-w-0 flex-1 items-center gap-1 rounded-[10px] bg-sunk px-3">
              <span className="font-semibold text-faint">$</span>
              <input
                aria-label="Monto del tope"
                inputMode="numeric"
                autoComplete="off"
                placeholder={
                  current === null ? "0" : formatDigits(String(current))
                }
                className="h-12 min-w-0 flex-1 bg-transparent text-[17px] font-semibold outline-0"
                value={formatDigits(field.state.value)}
                onChange={(event) => {
                  // Twelve digits stay exact as integer pesos.
                  field.handleChange(
                    event.target.value.replace(/\D/g, "").slice(0, 12),
                  );
                  setError(null);
                  setNotice(null);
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
              className="min-h-12 flex-none rounded-xl bg-brand px-4 text-[14px] font-semibold text-white disabled:opacity-45"
            >
              Guardar tope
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
