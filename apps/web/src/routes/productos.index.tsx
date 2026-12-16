import { createFileRoute, useLocation } from "@tanstack/react-router";

import { ProductList } from "../features/catalog/product-list";

export const Route = createFileRoute("/productos/")({
  component: ProductsScreen,
});

function ProductsScreen() {
  const navigate = Route.useNavigate();
  const notice = useLocation({ select: (location) => location.state.notice });
  return (
    <ProductList
      notice={notice}
      onBack={() => void navigate({ to: "/" })}
      onNew={() => void navigate({ to: "/productos/nuevo" })}
      onOpen={(productId) =>
        void navigate({ to: "/productos/$productId", params: { productId } })
      }
      onOpenSale={(saleId) =>
        void navigate({ to: "/ventas/$saleId", params: { saleId } })
      }
      onCategories={() => void navigate({ to: "/categorias" })}
    />
  );
}
