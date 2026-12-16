import { createFileRoute } from "@tanstack/react-router";

import { ProductDetail } from "../features/catalog/product-detail";

export const Route = createFileRoute("/productos/$productId/")({
  component: ProductScreen,
});

function ProductScreen() {
  const navigate = Route.useNavigate();
  const { productId } = Route.useParams();
  return (
    <ProductDetail
      productId={productId}
      onBack={() => void navigate({ to: "/productos" })}
      onCount={() =>
        void navigate({ to: "/conteo", search: { producto: productId } })
      }
      onDuplicate={() =>
        void navigate({
          to: "/productos/$productId/duplicar",
          params: { productId },
        })
      }
    />
  );
}
