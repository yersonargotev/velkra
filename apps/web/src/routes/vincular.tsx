import { createFileRoute } from "@tanstack/react-router";

import { EnrollDevice } from "../features/access/enroll-device";

export const Route = createFileRoute("/vincular")({
  component: EnrollScreen,
});

function EnrollScreen() {
  const navigate = Route.useNavigate();
  return (
    <EnrollDevice
      onEnrolled={(enrolled) =>
        void navigate({
          to: "/",
          state: {
            notice: `Teléfono vinculado · recibos con prefijo ${enrolled.receiptPrefix}`,
          },
        })
      }
    />
  );
}
