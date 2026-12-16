import { createFileRoute, Navigate } from "@tanstack/react-router";

import { AdministratorOnly } from "../features/access/unlock-session";
import { SaleList } from "../features/sales/sale-list";

export const Route = createFileRoute("/ventas/")({
  component: SalesScreen,
});

function SalesScreen() {
  const navigate = Route.useNavigate();
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <SaleList
        onBack={() => void navigate({ to: "/" })}
        onOpenSale={(saleId) =>
          void navigate({ to: "/ventas/$saleId", params: { saleId } })
        }
      />
    </AdministratorOnly>
  );
}
