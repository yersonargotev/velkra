import { createFileRoute } from "@tanstack/react-router";

import { formatPesos } from "@velkra/ui/lib/format";

import { ChangeLayawayProduct } from "../features/layaways/change-layaway-product";

export const Route = createFileRoute(
  "/separados/$layawayId/cambiar/$lineIndex",
)({ component: ProductChangeScreen });

function ProductChangeScreen() {
  const navigate = Route.useNavigate();
  const { layawayId, lineIndex } = Route.useParams();
  return (
    <ChangeLayawayProduct
      layawayId={layawayId}
      lineIndex={Number(lineIndex)}
      onBack={() =>
        void navigate({ to: "/separados/$layawayId", params: { layawayId } })
      }
      onChanged={(layaway) =>
        void navigate({
          to: "/separados/$layawayId",
          params: { layawayId },
          replace: true,
          state: {
            notice:
              layaway.pendingRefund > 0
                ? `Producto cambiado · reembolso pendiente ${formatPesos(layaway.pendingRefund)}`
                : `Producto cambiado · saldo ${formatPesos(layaway.balance)}`,
          },
        })
      }
    />
  );
}
