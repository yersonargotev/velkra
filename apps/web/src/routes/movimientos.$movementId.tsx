import {
  createFileRoute,
  useCanGoBack,
  useRouter,
} from "@tanstack/react-router";

import { CashMovementDetail } from "../features/cash/cash-movement-detail";

export const Route = createFileRoute("/movimientos/$movementId")({
  component: CashMovementScreen,
});

function CashMovementScreen() {
  const navigate = Route.useNavigate();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const { movementId } = Route.useParams();
  return (
    <CashMovementDetail
      cashMovementId={movementId}
      // Opened from Home or from the closed movements: back returns there.
      onBack={() =>
        canGoBack ? router.history.back() : void navigate({ to: "/" })
      }
    />
  );
}
