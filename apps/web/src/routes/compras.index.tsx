import { createFileRoute, Navigate, useLocation } from "@tanstack/react-router";

import { AdministratorOnly } from "../features/access/unlock-session";
import { PurchaseList } from "../features/purchasing/purchase-list";

export const Route = createFileRoute("/compras/")({
  component: PurchasesScreen,
});

function PurchasesScreen() {
  const navigate = Route.useNavigate();
  const notice = useLocation({ select: (location) => location.state.notice });
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <PurchaseList
        notice={notice}
        onBack={() => void navigate({ to: "/" })}
        onReceive={() => void navigate({ to: "/compras/nueva" })}
        onSuppliers={() => void navigate({ to: "/proveedores" })}
        onPayables={() => void navigate({ to: "/por-pagar" })}
        onOpen={(purchaseId) =>
          void navigate({ to: "/compras/$purchaseId", params: { purchaseId } })
        }
      />
    </AdministratorOnly>
  );
}
