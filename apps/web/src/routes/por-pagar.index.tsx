import { createFileRoute, Navigate, useLocation } from "@tanstack/react-router";

import { AdministratorOnly } from "../features/access/unlock-session";
import { Payables } from "../features/purchasing/payables";

export const Route = createFileRoute("/por-pagar/")({
  component: PayablesScreen,
});

function PayablesScreen() {
  const navigate = Route.useNavigate();
  const notice = useLocation({ select: (location) => location.state.notice });
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <Payables
        notice={notice}
        onBack={() => void navigate({ to: "/compras" })}
        onPay={(payable) =>
          void navigate({
            to: "/por-pagar/pago",
            search: !payable
              ? {}
              : payable.purchaseId === null
                ? { proveedor: payable.supplierId, cuenta: payable.id }
                : { proveedor: payable.supplierId, compra: payable.purchaseId },
          })
        }
        onOpen={(purchaseId) =>
          void navigate({ to: "/compras/$purchaseId", params: { purchaseId } })
        }
      />
    </AdministratorOnly>
  );
}
