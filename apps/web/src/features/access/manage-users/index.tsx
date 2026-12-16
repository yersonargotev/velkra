import { useLiveQuery } from "@tanstack/react-db";
import { useForm } from "@tanstack/react-form";
import { useState } from "react";

import {
  changePin,
  type ChangePinError,
  createUser,
  type CreateUserError,
  removeUser,
  type RemoveUserError,
  type User,
} from "@velkra/core/access";
import type { Role } from "@velkra/core/events";
import { Icon } from "@velkra/ui/components/icon";

import { devicePorts } from "../../../adapters/device-ports";
import { currentActor, useSession } from "../../../adapters/session";
import { usersCollection } from "../../../adapters/users-collection";
import { PinField, RoleLabel } from "../unlock-session";

const MESSAGES: Record<
  CreateUserError["kind"] | ChangePinError["kind"] | RemoveUserError["kind"],
  string
> = {
  NameMissing: "Falta el nombre.",
  PinInvalid: "El PIN es de 4 dígitos.",
  AdministratorOnly: "Solo un Administrador puede hacerlo.",
  UserNotFound: "Ese usuario no existe en este teléfono.",
  RemovingSelf: "No puedes quitar tu propio usuario.",
};

const ROLES: Role[] = ["seller", "administrator"];

const alertClass =
  "rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad";
const submitClass =
  "inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white disabled:opacity-45";

/**
 * The Administrator's Users: each with a role and a personal PIN. A new User,
 * a changed PIN, or a removal takes effect on another Device once it syncs.
 */
export function ManageUsers({ onBack }: { onBack: () => void }) {
  const { data: users } = useLiveQuery((q) =>
    q.from({ user: usersCollection }).orderBy(({ user }) => user.name, "asc"),
  );
  const session = useSession();
  const [notice, setNotice] = useState<string | null>(null);
  const [open, setOpen] = useState<{
    userId: string;
    action: "change-pin" | "remove";
  } | null>(null);

  return (
    <div className="flex min-h-svh flex-col">
      <header className="grid grid-cols-[44px_1fr_44px] items-center px-2 pt-0.5 pb-2">
        <button
          type="button"
          aria-label="Volver"
          className="inline-flex size-11 items-center justify-center rounded-xl text-ink"
          onClick={onBack}
        >
          <Icon name="back" />
        </button>
        <div className="text-center">
          <h1 className="text-base font-bold">Usuarios</h1>
          <p className="text-xs text-quiet">Cada persona con su PIN</p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-6 px-4 pt-1 pb-8">
        {notice ? (
          <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
            {notice}
          </output>
        ) : null}

        <section aria-labelledby="users-title">
          <h2
            id="users-title"
            className="mb-2 text-[13px] font-semibold text-quiet"
          >
            Usuarios de la tienda
          </h2>
          <ul className="flex flex-col gap-1.5">
            {users.map((user) => (
              <li
                key={user.id}
                className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
              >
                <div className="flex items-center gap-3">
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate text-sm">
                      {user.name}
                    </strong>
                    <span className="block text-xs text-quiet">
                      <RoleLabel role={user.role} />
                    </span>
                  </span>
                  {open?.userId === user.id ? null : (
                    <>
                      <button
                        type="button"
                        aria-label={`Cambiar PIN de ${user.name}`}
                        className="min-h-9 rounded-full bg-sunk px-[13px] text-[13px] font-semibold"
                        onClick={() => {
                          setOpen({ userId: user.id, action: "change-pin" });
                          setNotice(null);
                        }}
                      >
                        Cambiar PIN
                      </button>
                      {user.id === session?.actor.userId ? null : (
                        <button
                          type="button"
                          aria-label={`Quitar a ${user.name}`}
                          className="min-h-9 rounded-full bg-bad-soft px-[13px] text-[13px] font-semibold text-bad"
                          onClick={() => {
                            setOpen({ userId: user.id, action: "remove" });
                            setNotice(null);
                          }}
                        >
                          Quitar
                        </button>
                      )}
                    </>
                  )}
                </div>
                {open?.userId === user.id && open.action === "change-pin" ? (
                  <ChangePin
                    user={user}
                    onDone={(changed) => {
                      setOpen(null);
                      if (changed) setNotice(`PIN cambiado · ${user.name}`);
                    }}
                  />
                ) : null}
                {open?.userId === user.id && open.action === "remove" ? (
                  <RemoveUser
                    user={user}
                    onDone={(removed) => {
                      setOpen(null);
                      if (removed) setNotice(`Usuario quitado · ${user.name}`);
                    }}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        </section>

        <NewUser
          onCreated={(user) => setNotice(`Usuario creado · ${user.name}`)}
        />
      </div>
    </div>
  );
}

function NewUser({ onCreated }: { onCreated: (user: User) => void }) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: { name: "", role: "seller" as Role, pin: "" },
    onSubmit: async ({ value, formApi }) => {
      setError(null);
      const result = await createUser(devicePorts, currentActor(), value);
      if (!result.ok) {
        setError(MESSAGES[result.error.kind]);
        return;
      }
      formApi.reset();
      onCreated(result.user);
    },
  });

  return (
    <form
      aria-labelledby="new-user-title"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <h2 id="new-user-title" className="text-[13px] font-semibold text-quiet">
        Nuevo usuario
      </h2>
      <form.Field name="name">
        {(field) => (
          <label className="mt-2 block">
            <span className="mb-1.5 block text-[13px] font-semibold">
              Nombre
            </span>
            <input
              autoComplete="off"
              className="min-h-[46px] w-full rounded-[10px] bg-surface px-3 text-[15px] shadow-[0_0_0_1px_var(--color-line)] outline-0"
              value={field.state.value}
              onChange={(event) => {
                field.handleChange(event.target.value);
                setError(null);
              }}
            />
          </label>
        )}
      </form.Field>
      <form.Field name="role">
        {(field) => (
          <fieldset>
            <legend className="block pt-[18px] pb-1.5 text-[13px] font-semibold">
              Rol
            </legend>
            <div className="grid grid-cols-2 gap-1 rounded-[11px] bg-sunk p-[3px]">
              {ROLES.map((role) => (
                <button
                  key={role}
                  type="button"
                  aria-pressed={field.state.value === role}
                  className="min-h-10 rounded-lg text-[13px] font-semibold aria-pressed:bg-surface aria-pressed:text-brand aria-pressed:shadow-[0_1px_3px_rgba(0,0,0,0.1)]"
                  onClick={() => field.handleChange(role)}
                >
                  <RoleLabel role={role} />
                </button>
              ))}
            </div>
          </fieldset>
        )}
      </form.Field>
      <form.Field name="pin">
        {(field) => (
          <PinField
            label="PIN de 4 dígitos"
            value={field.state.value}
            onChange={(pin) => {
              field.handleChange(pin);
              setError(null);
            }}
          />
        )}
      </form.Field>
      {error ? (
        <p role="alert" className={`mt-4 ${alertClass}`}>
          {error}
        </p>
      ) : null}
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(isSubmitting) => (
          <button
            type="submit"
            disabled={isSubmitting}
            className={`mt-6 ${submitClass}`}
          >
            Crear usuario
          </button>
        )}
      </form.Subscribe>
    </form>
  );
}

function ChangePin({
  user,
  onDone,
}: {
  user: User;
  onDone: (changed: boolean) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: { pin: "" },
    onSubmit: async ({ value }) => {
      setError(null);
      const result = await changePin(devicePorts, currentActor(), {
        userId: user.id,
        pin: value.pin,
      });
      if (result.ok) onDone(true);
      else setError(MESSAGES[result.error.kind]);
    },
  });

  return (
    <form
      aria-label={`Nuevo PIN de ${user.name}`}
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <form.Field name="pin">
        {(field) => (
          <PinField
            label="PIN nuevo"
            value={field.state.value}
            onChange={(pin) => {
              field.handleChange(pin);
              setError(null);
            }}
          />
        )}
      </form.Field>
      {error ? (
        <p role="alert" className={`mt-3 ${alertClass}`}>
          {error}
        </p>
      ) : null}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          className="min-h-11 rounded-xl bg-sunk text-[14px] font-semibold"
          onClick={() => onDone(false)}
        >
          Cancelar
        </button>
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-11 rounded-xl bg-brand text-[14px] font-semibold text-white disabled:opacity-45"
            >
              Guardar PIN
            </button>
          )}
        </form.Subscribe>
      </div>
    </form>
  );
}

/** Asks before removing a User: the removal reaches every Device as it syncs. */
function RemoveUser({
  user,
  onDone,
}: {
  user: User;
  onDone: (removed: boolean) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  async function remove() {
    setRemoving(true);
    setError(null);
    const result = await removeUser(devicePorts, currentActor(), {
      userId: user.id,
    });
    if (result.ok) onDone(true);
    else {
      setRemoving(false);
      setError(MESSAGES[result.error.kind]);
    }
  }

  return (
    <fieldset aria-label={`Quitar a ${user.name}`} className="mt-3">
      <p className="text-[13px] leading-[1.45] text-quiet">
        {user.name} dejará de poder entrar en cada teléfono cuando este
        sincronice. Lo que ya registró se conserva.
      </p>
      {error ? (
        <p role="alert" className={`mt-3 ${alertClass}`}>
          {error}
        </p>
      ) : null}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          className="min-h-11 rounded-xl bg-sunk text-[14px] font-semibold"
          onClick={() => onDone(false)}
        >
          Cancelar
        </button>
        <button
          type="button"
          disabled={removing}
          className="min-h-11 rounded-xl bg-bad text-[14px] font-semibold text-white disabled:opacity-45"
          onClick={() => void remove()}
        >
          Sí, quitar
        </button>
      </div>
    </fieldset>
  );
}
