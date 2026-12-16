import { createFileRoute, Navigate } from "@tanstack/react-router";

import { AdministratorOnly } from "../features/access/unlock-session";
import { PastDailyCloseReport } from "../features/reports/daily-closes-report";

export const Route = createFileRoute("/reportes/cierres/$closeId")({
  component: PastDailyCloseScreen,
});

function PastDailyCloseScreen() {
  const navigate = Route.useNavigate();
  const { closeId } = Route.useParams();
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <PastDailyCloseReport
        closeId={closeId}
        onBack={() =>
          void navigate({ to: "/reportes", search: { reporte: "cierres" } })
        }
      />
    </AdministratorOnly>
  );
}
