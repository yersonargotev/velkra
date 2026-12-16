import { createFileRoute } from "@tanstack/react-router";

import { ConfirmDailyClose } from "../features/daily-close/confirm-daily-close";

export const Route = createFileRoute("/cierre")({
  component: DailyCloseScreen,
});

function DailyCloseScreen() {
  const navigate = Route.useNavigate();
  return <ConfirmDailyClose onBack={() => void navigate({ to: "/" })} />;
}
