import { createFileRoute } from "@tanstack/react-router";

import { RecordProduct } from "../features/catalog/record-product";

export const Route = createFileRoute("/productos/nuevo")({
  component: NewProductScreen,
});

function NewProductScreen() {
  const navigate = Route.useNavigate();
  return (
    <RecordProduct
      onBack={() => void navigate({ to: "/productos" })}
      onRecorded={(product) =>
        void navigate({
          to: "/productos",
          state: { notice: `Producto creado · ${product.details.name}` },
        })
      }
    />
  );
}
