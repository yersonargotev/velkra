import { createFileRoute, Navigate } from "@tanstack/react-router";

import { AdministratorOnly } from "../features/access/unlock-session";
import { ManageCategories } from "../features/catalog/manage-categories";

export const Route = createFileRoute("/categorias")({
  component: CategoriesScreen,
});

function CategoriesScreen() {
  const navigate = Route.useNavigate();
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <ManageCategories onBack={() => void navigate({ to: "/productos" })} />
    </AdministratorOnly>
  );
}
