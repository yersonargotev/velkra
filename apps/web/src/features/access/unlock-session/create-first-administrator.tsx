import { useForm } from "@tanstack/react-form";
import { useState } from "react";

import {
  createFirstAdministrator,
  type CreateFirstAdministratorError,
} from "@velkra/core/access";

import { devicePorts } from "../../../adapters/device-ports";
import { thisDeviceId } from "../../../adapters/enrollment";
import { unlock } from "../../../adapters/session";
import { PinField } from "./pin-field";

const MESSAGES: Record<CreateFirstAdministratorError["kind"], string> = {
  NameMissing: "Falta el nombre.",
  PinInvalid: "El PIN es de 4 dígitos.",
  UsersExist: "Este teléfono ya tiene usuarios. Desbloquea con tu PIN.",
};

/**
 * A Device that knows no Users, which happens only in a Store that has none
 * (or whose every User was removed): its first Administrator creates herself
 * and starts her session.
 */
export function CreateFirstAdministrator() {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: { name: "", pin: "", repeated: "" },
    onSubmit: async ({ value }) => {
      setError(null);
      if (value.pin !== value.repeated) {
        setError("Los PIN no coinciden.");
        return;
      }
      const result = await createFirstAdministrator(
        devicePorts,
        thisDeviceId(),
        { name: value.name, pin: value.pin },
      );
      if (!result.ok) {
        setError(MESSAGES[result.error.kind]);
        return;
      }
      await unlock(result.user.id, value.pin);
    },
  });

  return (
    <form
      className="mx-auto flex min-h-svh max-w-md flex-col px-4 py-8"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <h1 className="text-2xl font-semibold">Crea el Administrador</h1>
      <p className="mt-2 text-sm leading-[1.45] text-quiet">
        La tienda aún no tiene usuarios. Quien la administra se crea primero,
        con un PIN personal de 4 dígitos, y luego crea a los Vendedores.
      </p>
      <form.Field name="name">
        {(field) => (
          <label className="mt-6 block">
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
      <form.Field name="repeated">
        {(field) => (
          <PinField
            label="Repite el PIN"
            value={field.state.value}
            onChange={(pin) => {
              field.handleChange(pin);
              setError(null);
            }}
          />
        )}
      </form.Field>
      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad"
        >
          {error}
        </p>
      ) : null}
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(isSubmitting) => (
          <button
            type="submit"
            disabled={isSubmitting}
            className="mt-6 inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white disabled:opacity-45"
          >
            {isSubmitting ? "Creando…" : "Crear y entrar"}
          </button>
        )}
      </form.Subscribe>
    </form>
  );
}
