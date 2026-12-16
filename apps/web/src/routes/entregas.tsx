import { createFileRoute } from "@tanstack/react-router";

import { PendingDeliveries } from "../features/sales/pending-deliveries";

export const Route = createFileRoute("/entregas")({
  component: PendingDeliveriesScreen,
});

function PendingDeliveriesScreen() {
  const navigate = Route.useNavigate();
  return <PendingDeliveries onBack={() => void navigate({ to: "/" })} />;
}
