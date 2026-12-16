import { createFileRoute, useLocation } from "@tanstack/react-router";

import { LayawayDetail } from "../features/layaways/layaway-detail";

export const Route = createFileRoute("/separados/$layawayId/")({
  component: LayawayScreen,
});

function LayawayScreen() {
  const navigate = Route.useNavigate();
  const notice = useLocation({ select: (location) => location.state.notice });
  const { layawayId } = Route.useParams();
  return (
    <LayawayDetail
      layawayId={layawayId}
      notice={notice}
      onBack={() => void navigate({ to: "/separados" })}
      onInstallment={() =>
        void navigate({
          to: "/separados/$layawayId/abono",
          params: { layawayId },
        })
      }
    />
  );
}
