import { useLiveQuery } from "@tanstack/react-db";
import { type ReactNode, useState } from "react";

import type { User } from "@velkra/core/access";

import { useSession } from "../../../adapters/session";
import { usersCollection } from "../../../adapters/users-collection";
import { CreateFirstAdministrator } from "./create-first-administrator";
import { PinPad } from "./pin-pad";
import { RoleLabel } from "./role-label";

export { PinField } from "./pin-field";

export { PinKeys } from "./pin-pad";

export { RoleLabel } from "./role-label";

/** Shows the app only to an unlocked session; otherwise asks who is using the Device. */
export function SessionGate({ children }: { children: ReactNode }) {
  const session = useSession();
  return session ? children : <UnlockSession />;
}

/** Shows Administrator-only screens to Administrators, and `otherwise` to Sellers. */
export function AdministratorOnly({
  children,
  otherwise,
}: {
  children: ReactNode;
  otherwise: ReactNode;
}) {
  const session = useSession();
  return session?.actor.role === "administrator" ? children : otherwise;
}

function UnlockSession() {
  const { data: users, isReady } = useLiveQuery((q) =>
    q.from({ user: usersCollection }).orderBy(({ user }) => user.name, "asc"),
  );
  const [chosen, setChosen] = useState<User | null>(null);

  if (!isReady)
    return (
      <main className="mx-auto flex min-h-svh max-w-md items-center justify-center px-4">
        <p className="text-sm text-quiet">Abriendo…</p>
      </main>
    );
  if (users.length === 0) return <CreateFirstAdministrator />;
  if (chosen) return <PinPad user={chosen} onBack={() => setChosen(null)} />;
  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col px-4 py-8">
      <h1 className="text-2xl font-semibold">¿Quién usa el teléfono?</h1>
      <p className="mt-2 text-sm leading-[1.45] text-quiet">
        Elige tu nombre y escribe tu PIN. Todo lo que registres queda a tu
        nombre.
      </p>
      <ul className="mt-6 flex flex-col gap-1.5">
        {users.map((user) => (
          <li key={user.id}>
            <button
              type="button"
              aria-label={user.name}
              aria-describedby={`role-${user.id}`}
              className="flex min-h-14 w-full items-center gap-3 rounded-xl bg-surface px-3 text-left shadow-[0_0_0_1px_var(--color-line)]"
              onClick={() => setChosen(user)}
            >
              <span
                aria-hidden="true"
                className="grid size-9 flex-none place-items-center rounded-full bg-sunk text-sm font-semibold"
              >
                {user.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block truncate text-sm">{user.name}</strong>
                <span
                  id={`role-${user.id}`}
                  className="block text-xs text-quiet"
                >
                  <RoleLabel role={user.role} />
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}
