import { createFileRoute, Navigate } from "@tanstack/react-router";

import { AdministratorOnly } from "../features/access/unlock-session";
import { Reports } from "../features/reports/period-report";

export const Route = createFileRoute("/reportes")({
  component: ReportsScreen,
});

function ReportsScreen() {
  const navigate = Route.useNavigate();
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <Reports onBack={() => void navigate({ to: "/" })} />
    </AdministratorOnly>
  );
}
