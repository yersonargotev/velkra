import { createFileRoute, Navigate } from "@tanstack/react-router";

import { Icon } from "@velkra/ui/components/icon";

import { AdministratorOnly } from "../features/access/unlock-session";
import { CashMovementList } from "../features/cash/cash-movement-list";

export const Route = createFileRoute("/movimientos/")({
  component: ClosedMovementsScreen,
});

/** The Expenses and Cash Movements confirmed closes covered, to reverse. */
function ClosedMovementsScreen() {
  const navigate = Route.useNavigate();
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <div className="flex min-h-svh flex-col">
        <header className="grid grid-cols-[44px_1fr_44px] items-center px-2 pt-0.5 pb-2">
          <button
            type="button"
            aria-label="Volver"
            className="inline-flex size-11 items-center justify-center rounded-xl text-ink"
            onClick={() => void navigate({ to: "/" })}
          >
            <Icon name="back" />
          </button>
          <div className="text-center">
            <h1 className="text-base font-bold">Movimientos cerrados</h1>
            <p className="text-xs text-quiet">
              Se reversan en el próximo cierre
            </p>
          </div>
        </header>
        <div className="px-4 pt-1 pb-8">
          <CashMovementList closed />
        </div>
      </div>
    </AdministratorOnly>
  );
}
