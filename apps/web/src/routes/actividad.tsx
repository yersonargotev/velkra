import { createFileRoute, Navigate } from "@tanstack/react-router";

import { AdministratorOnly } from "../features/access/unlock-session";
import { ActivityHistory } from "../features/oversight/activity-history";

export const Route = createFileRoute("/actividad")({
  component: ActivityScreen,
});

function ActivityScreen() {
  const navigate = Route.useNavigate();
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <ActivityHistory onBack={() => void navigate({ to: "/" })} />
    </AdministratorOnly>
  );
}
