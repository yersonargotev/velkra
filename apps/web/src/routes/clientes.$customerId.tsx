import { createFileRoute } from "@tanstack/react-router";

import { CustomerProfile } from "../features/customers/customer-profile";

export const Route = createFileRoute("/clientes/$customerId")({
  component: CustomerScreen,
});

function CustomerScreen() {
  const navigate = Route.useNavigate();
  const { customerId } = Route.useParams();
  return (
    <CustomerProfile
      customerId={customerId}
      onBack={() => void navigate({ to: "/clientes" })}
    />
  );
}
