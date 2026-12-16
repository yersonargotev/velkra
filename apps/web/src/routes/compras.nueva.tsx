import { createFileRoute } from "@tanstack/react-router";

import { useSession } from "../adapters/session";
import { RecordPurchase } from "../features/purchasing/record-purchase";

export const Route = createFileRoute("/compras/nueva")({
  component: NewPurchaseScreen,
});

/** Any User receives goods; a Seller's receipt stays pending costs. */
function NewPurchaseScreen() {
  const navigate = Route.useNavigate();
  const isAdministrator = useSession()?.actor.role === "administrator";
  return (
    <RecordPurchase
      onBack={() => void navigate({ to: isAdministrator ? "/compras" : "/" })}
      onSuppliers={() => void navigate({ to: "/proveedores" })}
      onRecorded={(purchase) =>
        void navigate({
          to: "/compras/$purchaseId",
          params: { purchaseId: purchase.id },
          state: { notice: "Compra recibida · Stock actualizado" },
        })
      }
    />
  );
}
