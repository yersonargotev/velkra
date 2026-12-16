import { createFileRoute, Navigate } from "@tanstack/react-router";

import { AdministratorOnly } from "../features/access/unlock-session";
import { RecordCashMovement } from "../features/cash/record-cash-movement";

export const Route = createFileRoute("/movimientos/nuevo")({
  component: CashMovementScreen,
});

function CashMovementScreen() {
  const navigate = Route.useNavigate();
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <RecordCashMovement
        onBack={() => void navigate({ to: "/" })}
        onRecorded={(notice) => void navigate({ to: "/", state: { notice } })}
      />
    </AdministratorOnly>
  );
}
