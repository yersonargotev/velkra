import { createFileRoute, useLocation } from "@tanstack/react-router";

import { useSession } from "../adapters/session";
import { PurchaseDetail } from "../features/purchasing/purchase-detail";

export const Route = createFileRoute("/compras/$purchaseId")({
  component: PurchaseScreen,
});

/** Any User opens a Purchase; only an Administrator sees its costs. */
function PurchaseScreen() {
  const navigate = Route.useNavigate();
  const { purchaseId } = Route.useParams();
  const notice = useLocation({ select: (location) => location.state.notice });
  const isAdministrator = useSession()?.actor.role === "administrator";
  return (
    <PurchaseDetail
      purchaseId={purchaseId}
      notice={notice}
      onBack={() => void navigate({ to: isAdministrator ? "/compras" : "/" })}
      onCount={(productId) =>
        void navigate({ to: "/conteo", search: { producto: productId } })
      }
      onPay={({ supplierId }) =>
        void navigate({
          to: "/por-pagar/pago",
          search: { proveedor: supplierId, compra: purchaseId },
        })
      }
      onRecordAgain={() =>
        void navigate({ to: "/compras/nueva", search: { desde: purchaseId } })
      }
      onAdjustStock={(productId) =>
        void navigate({ to: "/productos/$productId", params: { productId } })
      }
      onOtherIncome={({ amount, description }) =>
        void navigate({
          to: "/movimientos/nuevo",
          search: {
            tipo: "otherIncome",
            monto: String(amount),
            descripcion: description,
          },
        })
      }
    />
  );
}
