import { createFileRoute, Link, useLocation } from "@tanstack/react-router";

import { Button } from "@velkra/ui/components/button";
import { Icon } from "@velkra/ui/components/icon";

import { currentActor } from "../adapters/session";
import { SyncStatus } from "../features/access/device-status";
import { ExpenseList } from "../features/cash/expense-list";

export const Route = createFileRoute("/")({
  component: HomeComponent,
});

const tile =
  "flex min-h-[84px] flex-col items-center justify-center gap-1.5 rounded-[14px] bg-surface text-[13px] font-semibold shadow-[0_0_0_1px_var(--color-line)]";

function HomeComponent() {
  const notice = useLocation({ select: (location) => location.state.notice });
  // Only Administrators enroll phones. The API admits any enrolled Device, since
  // it knows Devices, not Users; PIN sessions (#20) make this role real.
  const isAdministrator = currentActor().role === "administrator";
  return (
    <main className="mx-auto flex max-w-md flex-col gap-4 px-4 py-8">
      <SyncStatus />
      <h1 className="text-2xl font-semibold">Inicio</h1>
      {notice ? (
        <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
          {notice}
        </output>
      ) : null}
      <Button size="lg" disabled>
        Nueva venta
      </Button>
      <div className="grid grid-cols-3 gap-2.5">
        <Link to="/gasto" className={tile}>
          <Icon name="wallet" size={22} />
          Gasto
        </Link>
        {isAdministrator ? (
          <Link to="/nuevo-telefono" className={tile}>
            <Icon name="phone" size={22} />
            Vincular teléfono
          </Link>
        ) : null}
      </div>
      <ExpenseList />
    </main>
  );
}
