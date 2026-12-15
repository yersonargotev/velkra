import { useForm } from "@tanstack/react-form";
import { useState } from "react";

import {
  type Expense,
  recordExpense,
  type RecordExpenseError,
} from "@velkra/core/cash";
import { Icon } from "@velkra/ui/components/icon";
import { formatDigits, formatPesos } from "@velkra/ui/lib/format";
import { cn } from "@velkra/ui/lib/utils";

import { devicePorts } from "../../../adapters/device-ports";
import { currentActor } from "../../../adapters/session";

/** Store-managed Expense categories, preset until the Administrator can manage them. */
const CATEGORIES = ["Servicios", "Transporte", "Aseo", "Arriendo", "Otro"];

const MESSAGES: Record<RecordExpenseError["kind"], string> = {
  AmountNotPositivePesos: "Falta el monto.",
  CategoryMissing: "Falta la categoría.",
  DescriptionMissing: "Falta la descripción.",
};

const fieldLabel = "mt-[18px] mb-1.5 block text-[13px] font-semibold";
// A legend ignores margins, so it takes the same spacing as padding.
const legendLabel = "block pt-[18px] pb-1.5 text-[13px] font-semibold";

/** The Expense screen: amount first, category with one tap, paid in cash. */
export function RecordExpense({
  onBack,
  onRecorded,
}: {
  onBack: () => void;
  onRecorded: (expense: Expense) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: {
      amount: "",
      category: CATEGORIES[0] ?? "",
      description: "",
    },
    onSubmit: async ({ value }) => {
      const result = await recordExpense(devicePorts, currentActor(), {
        amount: Number(value.amount || 0),
        category: value.category,
        description: value.description,
        paidWith: "cash",
      });
      if (result.ok) onRecorded(result.expense);
      else setError(MESSAGES[result.error.kind]);
    },
  });

  return (
    <form
      className="flex min-h-svh flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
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
          <h1 className="text-base font-bold">Gasto</h1>
          <p className="text-xs text-quiet">Una sola forma de pago</p>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 pt-1 pb-5">
        <form.Field name="amount">
          {(field) => (
            <label className="block">
              <span className={cn(fieldLabel, "mt-1")}>Monto</span>
              <span className="flex min-h-[60px] items-center gap-1 rounded-[10px] bg-sunk px-3">
                <span className="font-semibold text-faint">$</span>
                <input
                  aria-label="Monto del gasto"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="0"
                  className="h-[58px] min-w-0 flex-1 bg-transparent text-[26px] font-semibold tracking-[-0.01em] outline-0"
                  value={formatDigits(field.state.value)}
                  onChange={(event) => {
                    // Twelve digits, up to $ 999.999.999.999, stay exact as integer pesos.
                    field.handleChange(
                      event.target.value.replace(/\D/g, "").slice(0, 12),
                    );
                    setError(null);
                  }}
                />
              </span>
            </label>
          )}
        </form.Field>

        <form.Field name="category">
          {(field) => (
            <fieldset>
              <legend className={legendLabel}>Categoría</legend>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {CATEGORIES.map((category) => (
                  <button
                    key={category}
                    type="button"
                    aria-pressed={field.state.value === category}
                    className="min-h-9 rounded-full bg-surface px-[13px] text-[13px] font-semibold shadow-[0_0_0_1px_var(--color-line)] aria-pressed:bg-brand aria-pressed:text-white aria-pressed:shadow-none"
                    onClick={() => field.handleChange(category)}
                  >
                    {category}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
        </form.Field>

        <fieldset>
          <legend className={legendLabel}>Pagado con</legend>
          <div className="grid grid-cols-3 gap-1 rounded-[11px] bg-sunk p-[3px]">
            <button
              type="button"
              aria-pressed="true"
              className="min-h-10 rounded-lg bg-surface text-[13px] font-semibold text-brand shadow-[0_1px_3px_rgba(0,0,0,0.1)]"
            >
              Efectivo
            </button>
          </div>
        </fieldset>

        <form.Field name="description">
          {(field) => (
            <label className="block">
              <span className={fieldLabel}>Descripción</span>
              <input
                className="min-h-[46px] w-full rounded-[10px] bg-surface px-3 text-[15px] shadow-[0_0_0_1px_var(--color-line)] outline-0"
                placeholder="Ej.: recibo de luz"
                value={field.state.value}
                onChange={(event) => {
                  field.handleChange(event.target.value);
                  setError(null);
                }}
              />
            </label>
          )}
        </form.Field>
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
        <form.Subscribe
          selector={(state) => [state.values, state.isSubmitting] as const}
        >
          {([values, isSubmitting]) => {
            const amount = Number(values.amount || 0);
            const ready = amount > 0 && values.description.trim() !== "";
            return (
              <button
                type="submit"
                disabled={isSubmitting}
                // Stays tappable while incomplete, so the tap says what is missing.
                data-ready={ready}
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white data-[ready=false]:opacity-45"
              >
                Registrar gasto{amount ? ` · ${formatPesos(amount)}` : ""}
              </button>
            );
          }}
        </form.Subscribe>
      </footer>
    </form>
  );
}
