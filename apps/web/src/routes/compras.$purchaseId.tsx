import { createFileRoute, Navigate, useLocation } from "@tanstack/react-router";

import { AdministratorOnly } from "../features/access/unlock-session";
import { PurchaseDetail } from "../features/purchasing/purchase-detail";

export const Route = createFileRoute("/compras/$purchaseId")({
  component: PurchaseScreen,
});

function PurchaseScreen() {
  const navigate = Route.useNavigate();
  const { purchaseId } = Route.useParams();
  const notice = useLocation({ select: (location) => location.state.notice });
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <PurchaseDetail
        purchaseId={purchaseId}
        notice={notice}
        onBack={() => void navigate({ to: "/compras" })}
        onCount={(productId) =>
          void navigate({ to: "/conteo", search: { producto: productId } })
        }
        onPay={({ supplierId }) =>
          void navigate({
            to: "/por-pagar/pago",
            search: { proveedor: supplierId, compra: purchaseId },
          })
        }
      />
    </AdministratorOnly>
  );
}
