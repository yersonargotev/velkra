import { createFileRoute, useLocation } from "@tanstack/react-router";

import { CustomerList } from "../features/customers/customer-list";

export const Route = createFileRoute("/clientes/")({
  component: CustomersScreen,
});

function CustomersScreen() {
  const navigate = Route.useNavigate();
  const notice = useLocation({ select: (location) => location.state.notice });
  return (
    <CustomerList
      notice={notice}
      onBack={() => void navigate({ to: "/" })}
      onNew={() => void navigate({ to: "/clientes/nuevo" })}
      onOpen={(customerId) =>
        void navigate({ to: "/clientes/$customerId", params: { customerId } })
      }
    />
  );
}
