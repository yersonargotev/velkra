import { createFileRoute, Navigate } from "@tanstack/react-router";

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
        onChanged={(newSaleId, notice) =>
          void navigate({
            to: "/ventas/$saleId",
            params: { saleId: newSaleId },
            replace: true,
            state: { notice },
          })
        }
      />
    </AdministratorOnly>
  );
}
