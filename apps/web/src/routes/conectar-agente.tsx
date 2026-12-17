import { createFileRoute, Navigate } from "@tanstack/react-router";

import { ConnectAgent } from "../features/access/connect-agent";
import { AdministratorOnly } from "../features/access/unlock-session";

export const Route = createFileRoute("/conectar-agente")({
  component: ConnectAgentScreen,
});

function ConnectAgentScreen() {
  const navigate = Route.useNavigate();
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <ConnectAgent onBack={() => void navigate({ to: "/telefonos" })} />
    </AdministratorOnly>
  );
}
