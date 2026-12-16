import { createFileRoute } from "@tanstack/react-router";

import { RecordCustomer } from "../features/customers/record-customer";

export const Route = createFileRoute("/clientes/nuevo")({
  component: NewCustomerScreen,
});

function NewCustomerScreen() {
  const navigate = Route.useNavigate();
  return (
    <RecordCustomer
      onBack={() => void navigate({ to: "/clientes" })}
      onRecorded={(customer) =>
        void navigate({
          to: "/clientes",
          state: { notice: `Cliente registrado · ${customer.details?.name}` },
        })
      }
    />
  );
}
