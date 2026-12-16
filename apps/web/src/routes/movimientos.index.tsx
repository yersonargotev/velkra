import { createFileRoute, Navigate } from "@tanstack/react-router";

import { AdministratorOnly } from "../features/access/unlock-session";
import { ClosedCashMovements } from "../features/cash/cash-movement-list";

export const Route = createFileRoute("/movimientos/")({
  component: ClosedMovementsScreen,
});

function ClosedMovementsScreen() {
  const navigate = Route.useNavigate();
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <ClosedCashMovements onBack={() => void navigate({ to: "/" })} />
    </AdministratorOnly>
  );
}
