import { createFileRoute, Navigate } from "@tanstack/react-router";

import { AdministratorOnly } from "../features/access/unlock-session";
import { ReviewList } from "../features/oversight/review-list";

export const Route = createFileRoute("/revision")({
  component: ReviewScreen,
});

function ReviewScreen() {
  const navigate = Route.useNavigate();
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <ReviewList
        onBack={() => void navigate({ to: "/" })}
        onOpenProduct={(productId) =>
          void navigate({ to: "/productos/$productId", params: { productId } })
        }
        onOpenSale={(saleId) =>
          void navigate({ to: "/ventas/$saleId", params: { saleId } })
        }
        onOpenPurchase={(purchaseId) =>
          void navigate({ to: "/compras/$purchaseId", params: { purchaseId } })
        }
        onOpenLayaway={(layawayId) =>
          void navigate({ to: "/separados/$layawayId", params: { layawayId } })
        }
      />
    </AdministratorOnly>
  );
}
