import { createFileRoute } from "@tanstack/react-router";

import { RecordSale } from "../features/sales/record-sale";

export const Route = createFileRoute("/venta")({
  component: SaleScreen,
});

function SaleScreen() {
  const navigate = Route.useNavigate();
  return (
    <RecordSale
      onHome={(notice) =>
        void navigate({ to: "/", state: notice ? { notice } : {} })
      }
    />
  );
}
