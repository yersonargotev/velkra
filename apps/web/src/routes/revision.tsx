import { createFileRoute, Navigate } from "@tanstack/react-router";

import { AdministratorOnly } from "../features/access/unlock-session";
import { ReviewList } from "../features/oversight/review-list";

export const Route = createFileRoute("/revision")({
  component: ReviewScreen,
});

function ReviewScreen() {
  const navigate = Route.useNavigate();
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <ReviewList onBack={() => void navigate({ to: "/" })} />
    </AdministratorOnly>
  );
}
