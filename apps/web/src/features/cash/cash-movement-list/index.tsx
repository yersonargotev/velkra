import { useLiveQuery } from "@tanstack/react-db";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import type { CashMovement, Expense } from "@velkra/core/cash";
import { Icon } from "@velkra/ui/components/icon";
import {
  formatBogotaDateTime,
  formatBogotaTime,
  formatPesos,
} from "@velkra/ui/lib/format";
import { cn } from "@velkra/ui/lib/utils";

import { cashMovementsCollection } from "../../../adapters/cash-movements-collection";
import { openDailyCloseCollection } from "../../../adapters/daily-close-collection";
import { expensesCollection } from "../../../adapters/expenses-collection";
import { useSession } from "../../../adapters/session";
import { ReverseCashMovement } from "../../daily-close/reverse-cash-movement";
import { direction, KIND_LABELS, methodName } from "../cash-movement-labels";
import { VoidExpense } from "../void-expense";

const card =
  "rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]";
const row = `flex items-center gap-3 ${card}`;
const badge = "grid size-[34px] flex-none place-items-center rounded-[10px]";

/**
 * Every Cash Movement on this Device no Daily Close covers yet, Expenses
 * included, newest first; or, `closed`, those a confirmed close covered,
 * which the Administrator reverses.
 */
export function CashMovementList({ closed = false }: { closed?: boolean }) {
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
    // Until the open close is read, no record is known to be open or closed.
    .filter(
      (item) =>
        openReady &&
        open.has("expense" in item ? item.expense.id : item.movement.id) !==
          closed,
    )
    .toSorted((a, b) => b.at.getTime() - a.at.getTime());

  return (
    <section aria-labelledby="movements-title">
      <h2
        id="movements-title"
        className="mb-2 text-[13px] font-semibold text-quiet"
      >
        {closed ? "Cubiertos por cierres" : "Desde el último cierre"}
      </h2>
      {expensesReady && movementsReady && openReady && items.length === 0 ? (
        <p className="px-3 py-5 text-center text-[13px] leading-[1.45] text-quiet">
          {closed
            ? "Ningún cierre cubre movimientos todavía."
            : "Aún no hay movimientos."}
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {items.map((item) =>
            "expense" in item ? (
              <ExpenseRow
                key={item.expense.id}
                expense={item.expense}
                closed={closed}
              />
            ) : (
              <MovementRow
                key={item.movement.id}
                movement={item.movement}
                closed={closed}
              />
            ),
          )}
        </ul>
      )}
    </section>
  );
}

/**
 * An Expense, which a Seller voids if it is hers and an Administrator any
 * before its close, and only the Administrator reverses after it; a voided or
 * reversed one stays listed, marked.
 */
function ExpenseRow({
  expense,
  closed,
}: {
  expense: Expense;
  closed: boolean;
}) {
  const actor = useSession()?.actor;
  const [voiding, setVoiding] = useState(false);
  const [reversing, setReversing] = useState(false);
  const voidable =
    !closed &&
    !expense.voided &&
    !voiding &&
    (actor?.role === "administrator" || actor?.userId === expense.recordedBy);
  const reversible =
    closed &&
    !expense.voided &&
    !expense.reversed &&
    !reversing &&
    actor?.role === "administrator";
  const undone = expense.voided !== null || expense.reversed !== null;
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
            {(closed ? formatBogotaDateTime : formatBogotaTime)(
              expense.recordedAt,
            )}{" "}
            · {expense.paidWith === "cash" ? "" : `${expense.paidWith.name} · `}
            {expense.description}
          </span>
          {expense.voided ? (
            <span className="block truncate text-xs font-semibold text-bad">
              Anulado · {expense.voided.reason}
            </span>
          ) : null}
          {expense.reversed ? (
            <span className="block truncate text-xs font-semibold text-bad">
              Reversado · {expense.reversed.reason}
            </span>
          ) : null}
        </span>
        <span
          className={cn(
            "text-sm font-semibold whitespace-nowrap",
            undone ? "text-faint line-through" : "text-outflow",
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
      {reversible ? (
        <button
          type="button"
          aria-label={`Reversar gasto ${expense.description}`}
          className="mt-2 ml-[46px] min-h-9 rounded-full bg-sunk px-[13px] text-[13px] font-semibold"
          onClick={() => setReversing(true)}
        >
          Reversar
        </button>
      ) : null}
      {reversing ? (
        <ReverseCashMovement
          cashMovementId={expense.id}
          label={`Reversar gasto ${expense.description}`}
          onDone={() => setReversing(false)}
        />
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

function MovementRow({
  movement,
  closed,
}: {
  movement: CashMovement;
  closed: boolean;
}) {
  const flow = direction(movement);
  const look = LOOKS[flow];
  const voided = movement.voided !== null || movement.reversed !== null;
  const details = [
    (closed ? formatBogotaDateTime : formatBogotaTime)(movement.recordedAt),
    movement.voided ? "Anulado" : movement.reversed ? "Reversado" : "",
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

/** The Administrator's screen of what confirmed closes covered, to reverse. */
export function ClosedCashMovements({ onBack }: { onBack: () => void }) {
  return (
    <div className="flex min-h-svh flex-col">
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
          <h1 className="text-base font-bold">Movimientos cerrados</h1>
          <p className="text-xs text-quiet">Se reversan en el próximo cierre</p>
        </div>
      </header>
      <div className="px-4 pt-1 pb-8">
        <CashMovementList closed />
      </div>
    </div>
  );
}
