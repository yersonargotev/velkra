import { createFileRoute, Navigate } from "@tanstack/react-router";

import { AdministratorOnly } from "../features/access/unlock-session";
import { RecordCashMovement } from "../features/cash/record-cash-movement";

type Search = {
  /** Other Income to start from, such as money a Supplier handed back. */
  tipo?: "otherIncome";
  /** Its amount, in whole pesos. */
  monto?: string;
  descripcion?: string;
};

export const Route = createFileRoute("/movimientos/nuevo")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...(search.tipo === "otherIncome" ? { tipo: "otherIncome" } : {}),
    ...(typeof search.monto === "string" || typeof search.monto === "number"
      ? { monto: String(search.monto).replace(/\D/g, "") }
      : {}),
    ...(typeof search.descripcion === "string"
      ? { descripcion: search.descripcion }
      : {}),
  }),
  component: CashMovementScreen,
});

function CashMovementScreen() {
  const navigate = Route.useNavigate();
  const { tipo, monto, descripcion } = Route.useSearch();
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <RecordCashMovement
        initial={{
          ...(tipo ? { kind: tipo } : {}),
          ...(monto ? { amount: monto } : {}),
          ...(descripcion ? { description: descripcion } : {}),
        }}
        onBack={() => void navigate({ to: "/" })}
        onRecorded={(notice) => void navigate({ to: "/", state: { notice } })}
      />
    </AdministratorOnly>
  );
}
