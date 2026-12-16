import { createFileRoute, Navigate } from "@tanstack/react-router";

import { formatPesos } from "@velkra/ui/lib/format";

import { AdministratorOnly } from "../features/access/unlock-session";
import { ChangeSaleProduct } from "../features/sales/change-sale-product";

export const Route = createFileRoute("/ventas/$saleId/cambiar/$line")({
  component: ProductChangeScreen,
});

function ProductChangeScreen() {
  const navigate = Route.useNavigate();
  const { saleId, line } = Route.useParams();
  return (
    <AdministratorOnly
      otherwise={<Navigate to="/ventas/$saleId" params={{ saleId }} />}
    >
      <ChangeSaleProduct
        saleId={saleId}
        line={Number(line)}
        onBack={() =>
          void navigate({ to: "/ventas/$saleId", params: { saleId } })
        }
        // The new Sale opens with its receipt; back skips this form.
        onChanged={(sale, change) =>
          void navigate({
            to: "/ventas/$saleId",
            params: { saleId: sale.id },
            replace: true,
            state: {
              notice:
                change.refund > 0
                  ? `Producto cambiado · reembolso pendiente ${formatPesos(change.refund)}`
                  : sale.payments.length > 0
                    ? `Producto cambiado · el cliente pagó ${formatPesos(sale.total - (sale.changeOf?.credit ?? 0))}`
                    : "Producto cambiado",
            },
          })
        }
      />
    </AdministratorOnly>
  );
}
