import { createFileRoute } from "@tanstack/react-router";

import { formatCalendarDate } from "@velkra/ui/lib/format";

import { OpenLayaway } from "../features/layaways/open-layaway";

export const Route = createFileRoute("/separados/nuevo")({
  component: NewLayawayScreen,
});

function NewLayawayScreen() {
  const navigate = Route.useNavigate();
  return (
    <OpenLayaway
      onBack={() => void navigate({ to: "/separados" })}
      onOpened={(layaway) =>
        void navigate({
          to: "/separados/$layawayId",
          params: { layawayId: layaway.id },
          replace: true,
          state: {
            notice: `Separado abierto · precio guardado hasta ${formatCalendarDate(layaway.holdUntil)}`,
          },
        })
      }
    />
  );
}
