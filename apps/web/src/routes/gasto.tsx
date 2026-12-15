import { createFileRoute } from "@tanstack/react-router";

import { formatPesos } from "@velkra/ui/lib/format";

import { RecordExpense } from "../features/cash/record-expense";

export const Route = createFileRoute("/gasto")({
  component: ExpenseScreen,
});

function ExpenseScreen() {
  const navigate = Route.useNavigate();
  return (
    <RecordExpense
      onBack={() => void navigate({ to: "/" })}
      onRecorded={(expense) =>
        void navigate({
          to: "/",
          state: {
            notice: `Gasto registrado · ${formatPesos(expense.amount)}`,
          },
        })
      }
    />
  );
}
