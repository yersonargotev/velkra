import { createFileRoute } from "@tanstack/react-router";

import { RecordProduct } from "../features/catalog/record-product";

export const Route = createFileRoute("/productos/$productId/duplicar")({
  component: DuplicateProductScreen,
});

function DuplicateProductScreen() {
  const navigate = Route.useNavigate();
  const { productId } = Route.useParams();
  return (
    <RecordProduct
      copyOf={productId}
      onBack={() =>
        void navigate({ to: "/productos/$productId", params: { productId } })
      }
      onRecorded={(product) =>
        void navigate({
          to: "/productos",
          state: { notice: `Producto creado · ${product.details.name}` },
        })
      }
    />
  );
}
