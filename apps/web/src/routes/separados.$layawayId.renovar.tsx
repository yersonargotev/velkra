import { createFileRoute } from "@tanstack/react-router";

import { formatCalendarDate } from "@velkra/ui/lib/format";

import { RenewLayaway } from "../features/layaways/renew-layaway";

export const Route = createFileRoute("/separados/$layawayId/renovar")({
  component: RenewalScreen,
});

function RenewalScreen() {
  const navigate = Route.useNavigate();
  const { layawayId } = Route.useParams();
  const back = () =>
    void navigate({ to: "/separados/$layawayId", params: { layawayId } });
  return (
    <RenewLayaway
      layawayId={layawayId}
      onBack={back}
      onRenewed={(layaway) =>
        void navigate({
          to: "/separados/$layawayId",
          params: { layawayId },
          replace: true,
          state: {
            notice: `Separado renovado · precio guardado hasta ${formatCalendarDate(layaway.holdUntil)}`,
          },
        })
      }
    />
  );
}
