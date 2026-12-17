import { createFileRoute, Navigate } from "@tanstack/react-router";

import { ManageDevices } from "../features/access/manage-devices";
import { AdministratorOnly } from "../features/access/unlock-session";

export const Route = createFileRoute("/telefonos")({
  component: DevicesScreen,
});

function DevicesScreen() {
  const navigate = Route.useNavigate();
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <ManageDevices
        onBack={() => void navigate({ to: "/" })}
        onConnectAgent={() => void navigate({ to: "/conectar-agente" })}
      />
    </AdministratorOnly>
  );
}
