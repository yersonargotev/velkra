import { createFileRoute, Navigate } from "@tanstack/react-router";

import { AdministratorOnly } from "../features/access/unlock-session";
import { ReverseSale } from "../features/sales/reverse-sale";

export const Route = createFileRoute("/ventas/$saleId/reversar")({
  component: ReversalScreen,
});

function ReversalScreen() {
  const navigate = Route.useNavigate();
  const { saleId } = Route.useParams();
  return (
    <AdministratorOnly
      otherwise={<Navigate to="/ventas/$saleId" params={{ saleId }} />}
    >
      <ReverseSale
        saleId={saleId}
        onBack={() =>
          void navigate({ to: "/ventas/$saleId", params: { saleId } })
        }
        // The Sale shows its reversal and the Refund to pay; back skips this form.
        onReversed={(notice) =>
          void navigate({
            to: "/ventas/$saleId",
            params: { saleId },
            replace: true,
            state: { notice },
          })
        }
      />
    </AdministratorOnly>
  );
}
