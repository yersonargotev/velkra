import { createFileRoute } from "@tanstack/react-router";

import { ConvertLayaway } from "../features/layaways/convert-layaway";

export const Route = createFileRoute("/separados/$layawayId/convertir")({
  component: ConversionScreen,
});

function ConversionScreen() {
  const navigate = Route.useNavigate();
  const { layawayId } = Route.useParams();
  return (
    <ConvertLayaway
      layawayId={layawayId}
      onBack={() =>
        void navigate({ to: "/separados/$layawayId", params: { layawayId } })
      }
      // The Sale's screen shows its Sales Receipt; back returns to the Layaway.
      onConverted={(sale) =>
        void navigate({
          to: "/ventas/$saleId",
          params: { saleId: sale.id },
          replace: true,
        })
      }
    />
  );
}
