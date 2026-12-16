import { createFileRoute } from "@tanstack/react-router";

import { LayawayList } from "../features/layaways/layaway-list";

export const Route = createFileRoute("/separados/")({
  component: LayawaysScreen,
});

function LayawaysScreen() {
  const navigate = Route.useNavigate();
  return (
    <LayawayList
      onBack={() => void navigate({ to: "/" })}
      onNew={() => void navigate({ to: "/separados/nuevo" })}
      onOpen={(layawayId) =>
        void navigate({ to: "/separados/$layawayId", params: { layawayId } })
      }
    />
  );
}
