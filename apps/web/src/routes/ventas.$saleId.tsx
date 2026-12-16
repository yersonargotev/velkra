import {
  createFileRoute,
  useCanGoBack,
  useRouter,
} from "@tanstack/react-router";

import { SaleDetail } from "../features/sales/sale-detail";

export const Route = createFileRoute("/ventas/$saleId")({
  component: SaleScreen,
});

function SaleScreen() {
  const navigate = Route.useNavigate();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const { saleId } = Route.useParams();
  return (
    <SaleDetail
      saleId={saleId}
      // Opened from a search or the Review List: back returns there.
      onBack={() =>
        canGoBack ? router.history.back() : void navigate({ to: "/" })
      }
      onOpenProduct={(productId) =>
        void navigate({ to: "/productos/$productId", params: { productId } })
      }
    />
  );
}
