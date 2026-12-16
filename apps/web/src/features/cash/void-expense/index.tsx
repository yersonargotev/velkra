import { useForm } from "@tanstack/react-form";
import { useState } from "react";

import {
  type Expense,
  voidExpense,
  type VoidExpenseError,
} from "@velkra/core/cash";

import { devicePorts } from "../../../adapters/device-ports";
import { currentActor } from "../../../adapters/session";

const MESSAGES: Record<VoidExpenseError["kind"], string> = {
  ExpenseNotFound: "Ese gasto no existe en este teléfono.",
  ExpenseAlreadyVoided: "Ese gasto ya está anulado.",
  NotYourExpense: "Solo puedes anular tus propios gastos.",
  ReasonMissing: "Falta el motivo.",
};

const alertClass =
  "rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad";

/**
 * Asks for the reason before voiding an Expense. The Expense stays listed,
 * marked as voided; a Seller's void goes to the Administrator's Review List.
 */
export function VoidExpense({
  expense,
  onDone,
}: {
  expense: Expense;
  /** Called once the Expense is voided or the form is cancelled. */
  onDone: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: { reason: "" },
    onSubmit: async ({ value }) => {
      setError(null);
      const result = await voidExpense(devicePorts, currentActor(), {
        expenseId: expense.id,
        reason: value.reason,
      });
      if (result.ok) onDone();
      else setError(MESSAGES[result.error.kind]);
    },
  });

  return (
    <form
      aria-label={`Anular gasto ${expense.description}`}
      className="mt-3"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <form.Field name="reason">
        {(field) => (
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-semibold">
              Motivo de la anulación
            </span>
            <input
              autoComplete="off"
              placeholder="Ej.: lo registré dos veces"
              className="min-h-[46px] w-full rounded-[10px] bg-surface px-3 text-[15px] shadow-[0_0_0_1px_var(--color-line)] outline-0"
              value={field.state.value}
              onChange={(event) => {
                field.handleChange(event.target.value);
                setError(null);
              }}
            />
          </label>
        )}
      </form.Field>
      <p className="mt-2 text-[13px] leading-[1.45] text-quiet">
        El gasto queda en la lista, marcado como anulado.
      </p>
      {error ? (
        <p role="alert" className={`mt-3 ${alertClass}`}>
          {error}
        </p>
      ) : null}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          className="min-h-11 rounded-xl bg-sunk text-[14px] font-semibold"
          onClick={onDone}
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
