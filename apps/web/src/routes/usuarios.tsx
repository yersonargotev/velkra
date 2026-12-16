import { createFileRoute, Navigate } from "@tanstack/react-router";

import { ManageUsers } from "../features/access/manage-users";
import { AdministratorOnly } from "../features/access/unlock-session";

export const Route = createFileRoute("/usuarios")({
  component: UsersScreen,
});

function UsersScreen() {
  const navigate = Route.useNavigate();
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <ManageUsers onBack={() => void navigate({ to: "/" })} />
    </AdministratorOnly>
  );
}
