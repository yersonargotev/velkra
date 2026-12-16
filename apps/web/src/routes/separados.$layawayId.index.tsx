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
      onRenew={() =>
        void navigate({
          to: "/separados/$layawayId/renovar",
          params: { layawayId },
        })
      }
      onChangeProduct={(lineIndex) =>
        void navigate({
          to: "/separados/$layawayId/cambiar/$lineIndex",
          params: { layawayId, lineIndex: String(lineIndex) },
        })
      }
      onConvert={() =>
        void navigate({
          to: "/separados/$layawayId/convertir",
          params: { layawayId },
        })
      }
      onOpenSale={(saleId) =>
        void navigate({ to: "/ventas/$saleId", params: { saleId } })
      }
    />
  );
}
