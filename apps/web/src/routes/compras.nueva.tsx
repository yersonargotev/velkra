import { createFileRoute } from "@tanstack/react-router";

import { useSession } from "../adapters/session";
import { RecordPurchase } from "../features/purchasing/record-purchase";

type Search = {
  /** A voided Purchase whose Supplier and lines the new one starts from. */
  desde?: string;
};

export const Route = createFileRoute("/compras/nueva")({
  validateSearch: (search: Record<string, unknown>): Search =>
    typeof search.desde === "string" ? { desde: search.desde } : {},
  component: NewPurchaseScreen,
});

/** Any User receives goods; a Seller's receipt stays pending costs. */
function NewPurchaseScreen() {
  const navigate = Route.useNavigate();
  const { desde } = Route.useSearch();
  const isAdministrator = useSession()?.actor.role === "administrator";
  return (
    <RecordPurchase
      copyOfId={desde}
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
