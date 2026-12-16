import { useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import { Icon } from "@velkra/ui/components/icon";
import { formatBogotaTime, formatPesos } from "@velkra/ui/lib/format";
import { cn } from "@velkra/ui/lib/utils";

import { expensesCollection } from "../../../adapters/expenses-collection";
import { useSession } from "../../../adapters/session";
import { VoidExpense } from "../void-expense";

/**
 * Every Expense on this Device, newest first. A Seller voids her own, an
 * Administrator any; a voided Expense stays listed, marked as voided.
 */
export function ExpenseList() {
  const { data: expenses, isReady } = useLiveQuery((q) =>
    q
      .from({ expense: expensesCollection })
      .orderBy(({ expense }) => expense.recordedAt, "desc"),
  );
  const actor = useSession()?.actor;
  const [voiding, setVoiding] = useState<string | null>(null);

  return (
    <section aria-labelledby="expenses-title">
      <h2
        id="expenses-title"
        className="mb-2 text-[13px] font-semibold text-quiet"
      >
        Desde el último cierre
      </h2>
      {isReady && expenses.length === 0 ? (
        <p className="px-3 py-5 text-center text-[13px] leading-[1.45] text-quiet">
          Aún no hay movimientos.
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {expenses.map((expense) => {
            const voidable =
              !expense.voided &&
              voiding !== expense.id &&
              (actor?.role === "administrator" ||
                actor?.userId === expense.recordedBy);
            return (
              <li
                key={expense.id}
                className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
              >
                <div className="flex items-center gap-3">
                  <span className="grid size-[34px] flex-none place-items-center rounded-[10px] bg-outflow-soft text-outflow">
                    <Icon name="wallet" size={18} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block text-sm">
                      Gasto · {expense.category.name}
                    </strong>
                    <span className="block truncate text-xs text-quiet">
                      {formatBogotaTime(expense.recordedAt)} ·{" "}
                      {expense.paidWith === "cash"
                        ? ""
                        : `${expense.paidWith.name} · `}
                      {expense.description}
                    </span>
                    {expense.voided ? (
                      <span className="block truncate text-xs font-semibold text-bad">
                        Anulado · {expense.voided.reason}
                      </span>
                    ) : null}
                  </span>
                  <span
                    className={cn(
                      "text-sm font-semibold whitespace-nowrap text-outflow",
                      expense.voided && "text-faint line-through",
                    )}
                  >
                    − {formatPesos(expense.amount)}
                  </span>
                </div>
                {voidable ? (
                  <button
                    type="button"
                    aria-label={`Anular gasto ${expense.description}`}
                    className="mt-2 ml-[46px] min-h-9 rounded-full bg-sunk px-[13px] text-[13px] font-semibold"
                    onClick={() => setVoiding(expense.id)}
                  >
                    Anular
                  </button>
                ) : null}
                {voiding === expense.id ? (
                  <VoidExpense
                    expense={expense}
                    onDone={() => setVoiding(null)}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
