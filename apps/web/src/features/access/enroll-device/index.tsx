import { useForm } from "@tanstack/react-form";
import { useState } from "react";

import {
  type EnrollError,
  type Enrollment,
  enrollThisDevice,
} from "../../../adapters/enrollment";

const MESSAGES: Record<EnrollError["kind"], string> = {
  CodeNotRedeemable:
    "El código no sirve: ya se usó, venció o no existe. Pide uno nuevo.",
  Unreachable: "Sin conexión. Vincular el teléfono necesita internet.",
};

/** The first screen on a new Device: redeem the code the Administrator issued. */
export function EnrollDevice({
  onEnrolled,
}: {
  onEnrolled: (enrollment: Enrollment) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: { code: "" },
    onSubmit: async ({ value }) => {
      setError(null);
      if (!value.code.trim()) {
        setError("Falta el código.");
        return;
      }
      const result = await enrollThisDevice(value.code);
      if (result.ok) onEnrolled(result.enrollment);
      else setError(MESSAGES[result.error.kind]);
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
      <h1 className="text-2xl font-semibold">Vincular este teléfono</h1>
      <p className="mt-2 text-sm leading-[1.45] text-quiet">
        Pide un código al Administrador. Sirve una sola vez y vence a los 10
        minutos. Vincular necesita internet; después el teléfono trabaja sin
        conexión.
      </p>
      <form.Field name="code">
        {(field) => (
          <label className="mt-6 block">
            <span className="mb-1.5 block text-[13px] font-semibold">
              Código de vinculación
            </span>
            <input
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="ABCD-EFGH"
              className="min-h-[60px] w-full rounded-[10px] bg-sunk px-3 font-mono text-[24px] font-semibold tracking-[0.12em] uppercase outline-0"
              value={field.state.value}
              onChange={(event) => {
                field.handleChange(event.target.value);
                setError(null);
              }}
            />
          </label>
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
            {isSubmitting ? "Vinculando…" : "Vincular"}
          </button>
        )}
      </form.Subscribe>
    </form>
  );
}
