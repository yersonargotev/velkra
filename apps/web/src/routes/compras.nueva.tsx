import { useLiveQuery } from "@tanstack/react-db";
import { createFileRoute } from "@tanstack/react-router";

import { purchasesCollection } from "../adapters/purchasing-collection";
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
  const { data: purchases, isReady } = useLiveQuery((q) =>
    q.from({ purchase: purchasesCollection }),
  );
  // A Purchase recorded again starts from the one it replaces, once loaded.
  if (desde && !isReady) return null;
  const copyOf = desde
    ? purchases.find((purchase) => purchase.id === desde)
    : undefined;
  return (
    <RecordPurchase
      copyOf={copyOf}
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
