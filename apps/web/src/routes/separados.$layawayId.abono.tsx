import { createFileRoute } from "@tanstack/react-router";

import { RecordInstallment } from "../features/layaways/record-installment";

export const Route = createFileRoute("/separados/$layawayId/abono")({
  component: InstallmentScreen,
});

function InstallmentScreen() {
  const navigate = Route.useNavigate();
  const { layawayId } = Route.useParams();
  return (
    <RecordInstallment
      layawayId={layawayId}
      onBack={() =>
        void navigate({ to: "/separados/$layawayId", params: { layawayId } })
      }
      onHome={() => void navigate({ to: "/" })}
    />
  );
}
