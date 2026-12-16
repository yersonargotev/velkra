import { createFileRoute } from "@tanstack/react-router";

import { CashMovementDetail } from "../features/cash/cash-movement-detail";

export const Route = createFileRoute("/movimientos/$movementId")({
  component: CashMovementScreen,
});

function CashMovementScreen() {
  const navigate = Route.useNavigate();
  const { movementId } = Route.useParams();
  return (
    <CashMovementDetail
      cashMovementId={movementId}
      onBack={() => void navigate({ to: "/" })}
    />
  );
}
