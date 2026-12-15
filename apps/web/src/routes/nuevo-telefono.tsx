import { createFileRoute } from "@tanstack/react-router";

import { IssueEnrollmentCode } from "../features/access/issue-enrollment-code";

export const Route = createFileRoute("/nuevo-telefono")({
  component: NewPhoneScreen,
});

function NewPhoneScreen() {
  const navigate = Route.useNavigate();
  return <IssueEnrollmentCode onBack={() => void navigate({ to: "/" })} />;
}
