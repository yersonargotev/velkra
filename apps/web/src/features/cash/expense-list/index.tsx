import { useLiveQuery } from "@tanstack/react-db";

import { Icon } from "@velkra/ui/components/icon";
import { formatBogotaTime, formatPesos } from "@velkra/ui/lib/format";

import { expensesCollection } from "../../../adapters/expenses-collection";

/** Every Expense on this Device, newest first. */
export function ExpenseList() {
  const { data: expenses, isReady } = useLiveQuery((q) =>
    q
      .from({ expense: expensesCollection })
      .orderBy(({ expense }) => expense.recordedAt, "desc"),
  );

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
          {expenses.map((expense) => (
            <li
              key={expense.id}
              className="flex items-center gap-3 rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
            >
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
              </span>
              <span className="text-sm font-semibold whitespace-nowrap text-outflow">
                − {formatPesos(expense.amount)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
