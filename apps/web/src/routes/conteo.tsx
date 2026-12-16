import { createFileRoute } from "@tanstack/react-router";

import { RecordStockCount } from "../features/stock/record-stock-count";

export const Route = createFileRoute("/conteo")({
  /** `producto`: a Product to start the count with. */
  validateSearch: (search: Record<string, unknown>): { producto?: string } =>
    typeof search.producto === "string" ? { producto: search.producto } : {},
  component: StockCountScreen,
});

function StockCountScreen() {
  const navigate = Route.useNavigate();
  const { producto } = Route.useSearch();
  return (
    <RecordStockCount
      productId={producto}
      onBack={() => void navigate({ to: "/" })}
      onRecorded={(notice) => void navigate({ to: "/", state: { notice } })}
    />
  );
}
