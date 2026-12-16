import { createFileRoute, Navigate } from "@tanstack/react-router";

import { IssueEnrollmentCode } from "../features/access/issue-enrollment-code";
import { AdministratorOnly } from "../features/access/unlock-session";

export const Route = createFileRoute("/nuevo-telefono")({
  component: NewPhoneScreen,
});

function NewPhoneScreen() {
  const navigate = Route.useNavigate();
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <IssueEnrollmentCode onBack={() => void navigate({ to: "/" })} />
    </AdministratorOnly>
  );
}
