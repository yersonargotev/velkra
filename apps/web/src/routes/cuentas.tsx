import { createFileRoute, Navigate } from "@tanstack/react-router";

import { AdministratorOnly } from "../features/access/unlock-session";
import { ManageAccountsAndCategories } from "../features/cash/manage-accounts-and-categories";

export const Route = createFileRoute("/cuentas")({
  component: AccountsScreen,
});

function AccountsScreen() {
  const navigate = Route.useNavigate();
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <ManageAccountsAndCategories onBack={() => void navigate({ to: "/" })} />
    </AdministratorOnly>
  );
}
