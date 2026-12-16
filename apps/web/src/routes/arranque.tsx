import { createFileRoute, Navigate } from "@tanstack/react-router";

import { AdministratorOnly } from "../features/access/unlock-session";
import { RecordOpeningState } from "../features/opening-state/record-opening-state";

export const Route = createFileRoute("/arranque")({
  component: OpeningStateScreen,
});

/** Only the Administrator records and confirms the Opening State. */
function OpeningStateScreen() {
  const navigate = Route.useNavigate();
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <RecordOpeningState
        onBack={() => void navigate({ to: "/" })}
        onCount={() => void navigate({ to: "/conteo" })}
        onSuppliers={() => void navigate({ to: "/proveedores" })}
        onConfirmed={() =>
          void navigate({ to: "/", state: { notice: "Arranque confirmado" } })
        }
      />
    </AdministratorOnly>
  );
}
