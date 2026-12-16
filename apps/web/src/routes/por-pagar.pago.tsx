import { createFileRoute, Navigate } from "@tanstack/react-router";

import { AdministratorOnly } from "../features/access/unlock-session";
import { RecordSupplierPayment } from "../features/purchasing/record-supplier-payment";

type Search = {
  /** The Supplier to pay. */
  proveedor?: string;
  /** The Purchase whose Payable to pay; the payment returns to it. */
  compra?: string;
  /** An Opening Payable to pay; the payment returns to Por pagar. */
  cuenta?: string;
};

export const Route = createFileRoute("/por-pagar/pago")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...(typeof search.proveedor === "string"
      ? { proveedor: search.proveedor }
      : {}),
    ...(typeof search.compra === "string" ? { compra: search.compra } : {}),
    ...(typeof search.cuenta === "string" ? { cuenta: search.cuenta } : {}),
  }),
  component: SupplierPaymentScreen,
});

function SupplierPaymentScreen() {
  const navigate = Route.useNavigate();
  const { proveedor, compra, cuenta } = Route.useSearch();
  const back = (notice?: string) =>
    void (compra
      ? navigate({
          to: "/compras/$purchaseId",
          params: { purchaseId: compra },
          state: { notice },
        })
      : navigate({ to: "/por-pagar", state: { notice } }));
  return (
    <AdministratorOnly otherwise={<Navigate to="/" />}>
      <RecordSupplierPayment
        supplierId={proveedor}
        payableId={compra ?? cuenta}
        onBack={() => back()}
        onRecorded={(notice) => back(notice)}
      />
    </AdministratorOnly>
  );
}
