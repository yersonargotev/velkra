import { createFileRoute, Link, useLocation } from "@tanstack/react-router";

import { Icon } from "@velkra/ui/components/icon";

import { lockSession, useSession } from "../adapters/session";
import { SyncStatus } from "../features/access/device-status";
import { RoleLabel } from "../features/access/unlock-session";
import { CashMovementList } from "../features/cash/cash-movement-list";
import { CloseReminder } from "../features/daily-close/close-reminder";
import { OpeningStateCard } from "../features/opening-state/record-opening-state";
import { PendingReviews } from "../features/oversight/review-list";
import { CountingProgress } from "../features/stock/counting-progress";

export const Route = createFileRoute("/")({
  component: HomeComponent,
});

const tile =
  "flex min-h-[84px] flex-col items-center justify-center gap-1.5 rounded-[14px] bg-surface text-[13px] font-semibold shadow-[0_0_0_1px_var(--color-line)]";

function HomeComponent() {
  const navigate = Route.useNavigate();
  const notice = useLocation({ select: (location) => location.state.notice });
  const session = useSession();
  // Sellers never see Administrator-only screens.
  const isAdministrator = session?.actor.role === "administrator";
  return (
    <main className="mx-auto flex max-w-md flex-col gap-4 px-4 py-8">
      <SyncStatus />
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-quiet">
            {session ? (
              <>
                {session.name} · <RoleLabel role={session.actor.role} />
              </>
            ) : null}
          </p>
          <h1 className="text-2xl font-semibold">Inicio</h1>
        </div>
        <button
          type="button"
          className="inline-flex min-h-10 flex-none items-center gap-1.5 rounded-full bg-surface px-3 text-[13px] font-semibold shadow-[0_0_0_1px_var(--color-line)]"
          onClick={lockSession}
        >
          <Icon name="lock" size={16} />
          Cambiar usuario
        </button>
      </header>
      {notice ? (
        <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
          {notice}
        </output>
      ) : null}
      {isAdministrator ? (
        <OpeningStateCard onOpen={() => void navigate({ to: "/arranque" })} />
      ) : null}
      <CloseReminder link />
      <Link
        to="/venta"
        className="inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-brand px-[18px] text-[16px] font-semibold text-white"
      >
        <Icon name="cart" size={20} />
        Nueva venta
      </Link>
      <div className="grid grid-cols-3 gap-2.5">
        <Link to="/gasto" className={tile}>
          <Icon name="wallet" size={22} />
          Gasto
        </Link>
        <Link to="/clientes" className={tile}>
          <Icon name="customer" size={22} />
          Clientes
        </Link>
        <Link to="/productos" className={tile}>
          <Icon name="box" size={22} />
          Productos
        </Link>
        <Link to="/conteo" className={tile}>
          <Icon name="clip" size={22} />
          Contar
        </Link>
        <Link to="/separados" className={tile}>
          <Icon name="receipt" size={22} />
          Separados
        </Link>
        <Link to="/entregas" className={tile}>
          <Icon name="truck" size={22} />
          Entregas
        </Link>
        <Link to="/cierre" className={tile}>
          <Icon name="lock" size={22} />
          Cierre
        </Link>
        {isAdministrator ? null : (
          <Link to="/compras/nueva" className={tile}>
            <Icon name="inflow" size={22} />
            Recibir compra
          </Link>
        )}
        {isAdministrator ? (
          <>
            <Link to="/nuevo-telefono" className={tile}>
              <Icon name="phone" size={22} />
              Vincular teléfono
            </Link>
            <Link to="/usuarios" className={tile}>
              <Icon name="users" size={22} />
              Usuarios
            </Link>
            <Link to="/telefonos" className={tile}>
              <Icon name="devices" size={22} />
              Teléfonos
            </Link>
            <Link to="/cuentas" className={tile}>
              <Icon name="bank" size={22} />
              Cuentas
            </Link>
            <Link to="/ventas" className={tile}>
              <Icon name="cart" size={22} />
              Ventas
            </Link>
            <Link to="/compras" className={tile}>
              <Icon name="inflow" size={22} />
              Compras
            </Link>
            <Link to="/movimientos/nuevo" className={tile}>
              <Icon name="transfer" size={22} />
              Movimiento
            </Link>
            <Link to="/reportes" className={tile}>
              <Icon name="chart" size={22} />
              Reportes
            </Link>
            <Link to="/actividad" className={tile}>
              <Icon name="history" size={22} />
              Actividad
            </Link>
            <Link to="/revision" className={tile}>
              <Icon name="clip" size={22} />
              <span className="flex items-center gap-1.5">
                Revisión
                <PendingReviews />
              </span>
            </Link>
          </>
        ) : null}
      </div>
      <CountingProgress
        onCount={(productId) =>
          void navigate({ to: "/conteo", search: { producto: productId } })
        }
      />
      <CashMovementList />
      {isAdministrator ? (
        <Link
          to="/movimientos"
          className="text-center text-[13px] font-semibold text-brand"
        >
          Ver movimientos de cierres anteriores
        </Link>
      ) : null}
    </main>
  );
}
