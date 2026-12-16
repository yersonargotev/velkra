import { useLiveQuery } from "@tanstack/react-db";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import type { CashMovement, Expense } from "@velkra/core/cash";
import { Icon } from "@velkra/ui/components/icon";
import { formatBogotaTime, formatPesos } from "@velkra/ui/lib/format";
import { cn } from "@velkra/ui/lib/utils";

import { cashMovementsCollection } from "../../../adapters/cash-movements-collection";
import { openDailyCloseCollection } from "../../../adapters/daily-close-collection";
import { expensesCollection } from "../../../adapters/expenses-collection";
import { useSession } from "../../../adapters/session";
import { direction, KIND_LABELS, methodName } from "../cash-movement-labels";
import { VoidExpense } from "../void-expense";

const card =
  "rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]";
const row = `flex items-center gap-3 ${card}`;
const badge = "grid size-[34px] flex-none place-items-center rounded-[10px]";

/**
 * Every Cash Movement on this Device no Daily Close covers yet, Expenses
 * included, newest first.
 */
export function CashMovementList() {
  const { data: expenses, isReady: expensesReady } = useLiveQuery((q) =>
    q.from({ expense: expensesCollection }),
  );
  const { data: movements, isReady: movementsReady } = useLiveQuery((q) =>
    q.from({ movement: cashMovementsCollection }),
  );
  const { data: opened, isReady: openReady } = useLiveQuery((q) =>
    q.from({ open: openDailyCloseCollection }),
  );
  const open = new Set(opened[0]?.entries.map(({ id }) => id));
  const items = [
    ...expenses.map((expense) => ({ at: expense.recordedAt, expense })),
    ...movements.map((movement) => ({ at: movement.recordedAt, movement })),
  ]
    .filter((item) =>
      open.has("expense" in item ? item.expense.id : item.movement.id),
    )
    .toSorted((a, b) => b.at.getTime() - a.at.getTime());

  return (
    <section aria-labelledby="movements-title">
      <h2
        id="movements-title"
        className="mb-2 text-[13px] font-semibold text-quiet"
      >
        Desde el último cierre
      </h2>
      {expensesReady && movementsReady && openReady && items.length === 0 ? (
        <p className="px-3 py-5 text-center text-[13px] leading-[1.45] text-quiet">
          Aún no hay movimientos.
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {items.map((item) =>
            "expense" in item ? (
              <ExpenseRow key={item.expense.id} expense={item.expense} />
            ) : (
              <MovementRow key={item.movement.id} movement={item.movement} />
            ),
          )}
        </ul>
      )}
    </section>
  );
}

/**
 * An Expense, which a Seller voids if it is hers and an Administrator any; a
 * voided one stays listed, marked as voided.
 */
function ExpenseRow({ expense }: { expense: Expense }) {
  const actor = useSession()?.actor;
  const [voiding, setVoiding] = useState(false);
  const voidable =
    !expense.voided &&
    !voiding &&
    (actor?.role === "administrator" || actor?.userId === expense.recordedBy);
  return (
    <li className={card}>
      <div className="flex items-center gap-3">
        <span className={cn(badge, "bg-outflow-soft text-outflow")}>
          <Icon name="wallet" size={18} />
        </span>
        <span className="min-w-0 flex-1">
          <strong className="block text-sm">
            Gasto · {expense.category.name}
          </strong>
          <span className="block truncate text-xs text-quiet">
            {formatBogotaTime(expense.recordedAt)} ·{" "}
            {expense.paidWith === "cash" ? "" : `${expense.paidWith.name} · `}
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
            "text-sm font-semibold whitespace-nowrap",
            expense.voided ? "text-faint line-through" : "text-outflow",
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
          onClick={() => setVoiding(true)}
        >
          Anular
        </button>
      ) : null}
      {voiding ? (
        <VoidExpense expense={expense} onDone={() => setVoiding(false)} />
      ) : null}
    </li>
  );
}

const LOOKS = {
  out: {
    icon: "wallet",
    badge: "bg-outflow-soft text-outflow",
    amount: "text-outflow",
    sign: "− ",
  },
  in: {
    icon: "inflow",
    badge: "bg-ok-soft text-ok",
    amount: "text-ok",
    sign: "+ ",
  },
  within: {
    icon: "transfer",
    badge: "bg-sunk text-brand",
    amount: "text-ink",
    sign: "",
  },
} as const;

/** Where the money moved, as Expenses show it: cash goes unsaid, except in a transfer. */
function route({ from, to }: CashMovement) {
  if (from && to) return `${methodName(from)} → ${methodName(to)}`;
  const method = from ?? to;
  return method && method !== "cash" ? method.name : "";
}

function MovementRow({ movement }: { movement: CashMovement }) {
  const flow = direction(movement);
  const look = LOOKS[flow];
  const voided = movement.voided !== null;
  const details = [
    formatBogotaTime(movement.recordedAt),
    voided ? "Anulado" : "",
    route(movement),
    movement.description,
  ].filter(Boolean);
  return (
    <li>
      <Link
        to="/movimientos/$movementId"
        params={{ movementId: movement.id }}
        className={row}
      >
        <span className={cn(badge, look.badge)}>
          <Icon name={look.icon} size={18} />
        </span>
        <span className="min-w-0 flex-1">
          <strong className="block text-sm">
            {KIND_LABELS[movement.kind]}
            {movement.worker ? ` · ${movement.worker}` : ""}
          </strong>
          <span className="block truncate text-xs text-quiet">
            {details.join(" · ")}
          </span>
        </span>
        <span
          className={cn(
            "text-sm font-semibold whitespace-nowrap",
            voided ? "text-faint line-through" : look.amount,
          )}
        >
          {look.sign}
          {formatPesos(movement.amount)}
        </span>
      </Link>
    </li>
  );
}
