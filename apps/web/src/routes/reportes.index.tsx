import { createFileRoute, Navigate } from "@tanstack/react-router";

import { AdministratorOnly } from "../features/access/unlock-session";
import { Reports } from "../features/reports/report-list";

export const Route = createFileRoute("/reportes/")({
  /** `reporte`: which report of the list shows; Sales and margin by default. */
  validateSearch: (search: Record<string, unknown>): { reporte?: string } =>
    typeof search.reporte === "string" ? { reporte: search.reporte } : {},
  component: ReportsScreen,
});

function ReportsScreen() {
  const navigate = Route.useNavigate();
  const { reporte } = Route.useSearch();
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <Reports
        report={reporte}
        onReport={(report) =>
          void navigate({
            search: report === "ventas" ? {} : { reporte: report },
            replace: true,
          })
        }
        onBack={() => void navigate({ to: "/" })}
        onOpenClose={(closeId) =>
          void navigate({
            to: "/reportes/cierres/$closeId",
            params: { closeId },
          })
        }
      />
    </AdministratorOnly>
  );
}
