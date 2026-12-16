import { createFileRoute, Navigate } from "@tanstack/react-router";

import { AdministratorOnly } from "../features/access/unlock-session";
import { RecordPurchase } from "../features/purchasing/record-purchase";

export const Route = createFileRoute("/compras/nueva")({
  component: NewPurchaseScreen,
});

function NewPurchaseScreen() {
  const navigate = Route.useNavigate();
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <RecordPurchase
        onBack={() => void navigate({ to: "/compras" })}
        onSuppliers={() => void navigate({ to: "/proveedores" })}
        onRecorded={(purchase) =>
          void navigate({
            to: "/compras/$purchaseId",
            params: { purchaseId: purchase.id },
            state: { notice: "Compra recibida · Stock actualizado" },
          })
        }
      />
    </AdministratorOnly>
  );
}
