import {
  createFileRoute,
  useCanGoBack,
  useLocation,
  useRouter,
} from "@tanstack/react-router";

import { SaleDetail } from "../features/sales/sale-detail";

export const Route = createFileRoute("/ventas/$saleId/")({
  component: SaleScreen,
});

function SaleScreen() {
  const navigate = Route.useNavigate();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const notice = useLocation({ select: (location) => location.state.notice });
  const { saleId } = Route.useParams();
  return (
    <SaleDetail
      saleId={saleId}
      notice={notice}
      // Opened from a search, the Review List, or Ventas: back returns there.
      onBack={() =>
        canGoBack ? router.history.back() : void navigate({ to: "/" })
      }
      onOpenProduct={(productId) =>
        void navigate({ to: "/productos/$productId", params: { productId } })
      }
      onReverse={() =>
        void navigate({ to: "/ventas/$saleId/reversar", params: { saleId } })
      }
      onChangeProduct={(line) =>
        void navigate({
          to: "/ventas/$saleId/cambiar/$line",
          params: { saleId, line: String(line) },
        })
      }
      onOpenSale={(id) =>
        void navigate({ to: "/ventas/$saleId", params: { saleId: id } })
      }
    />
  );
}
