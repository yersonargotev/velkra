import { createFileRoute, Navigate } from "@tanstack/react-router";

import { AdministratorOnly } from "../features/access/unlock-session";
import { ManageSuppliers } from "../features/purchasing/manage-suppliers";

export const Route = createFileRoute("/proveedores")({
  component: SuppliersScreen,
});

function SuppliersScreen() {
  const navigate = Route.useNavigate();
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <ManageSuppliers onBack={() => void navigate({ to: "/compras" })} />
    </AdministratorOnly>
  );
}
