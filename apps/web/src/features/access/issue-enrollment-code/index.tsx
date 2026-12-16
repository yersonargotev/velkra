import { useForm } from "@tanstack/react-form";
import { useState } from "react";

import { parseReceiptPrefix } from "@velkra/core/access";
import { Icon } from "@velkra/ui/components/icon";
import { formatBogotaTime } from "@velkra/ui/lib/format";

import {
  type IssueCodeError,
  issueEnrollmentCode,
} from "../../../adapters/enrollment";

const MESSAGES: Record<IssueCodeError["kind"], string> = {
  ReceiptPrefixInvalid: "El prefijo es de una a tres letras, de la A a la Z.",
  ReceiptPrefixTaken: "Ese prefijo ya es de otro teléfono. Elige otro.",
  DeviceNotEnrolled: "Este teléfono ya no está vinculado.",
  DeviceRevoked: "Este teléfono fue desvinculado.",
  Unreachable: "Sin conexión. Crear un código necesita internet.",
};

/** An Administrator issues a one-time code that enrolls another phone. */
export function IssueEnrollmentCode({ onBack }: { onBack: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<{
    code: string;
    prefix: string;
    expiresAt: Date;
  } | null>(null);
  const form = useForm({
    defaultValues: { prefix: "" },
    onSubmit: async ({ value }) => {
      setError(null);
      const parsed = parseReceiptPrefix(value.prefix);
      if (!parsed.ok) {
        setError(MESSAGES.ReceiptPrefixInvalid);
        return;
      }
      const result = await issueEnrollmentCode(parsed.prefix);
      if (result.ok)
        setIssued({
          code: result.code,
          prefix: parsed.prefix,
          expiresAt: result.expiresAt,
        });
      else setError(MESSAGES[result.error.kind]);
    },
  });

  return (
    <form
      className="flex min-h-svh flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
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
          <h1 className="text-base font-bold">Vincular otro teléfono</h1>
          <p className="text-xs text-quiet">Código de un solo uso</p>
        </div>
      </header>

      <div className="flex-1 px-4 pt-1 pb-5">
        <form.Field name="prefix">
          {(field) => (
            <label className="block">
              <span className="mt-1 mb-1.5 block text-[13px] font-semibold">
                Prefijo de recibos
              </span>
              <input
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={3}
                placeholder="B"
                disabled={issued !== null}
                className="min-h-[46px] w-full rounded-[10px] bg-surface px-3 text-[15px] uppercase shadow-[0_0_0_1px_var(--color-line)] outline-0"
                value={field.state.value}
                onChange={(event) => {
                  field.handleChange(event.target.value);
                  setError(null);
                }}
              />
            </label>
          )}
        </form.Field>
        <form.Subscribe selector={(state) => state.values.prefix}>
          {(prefix) => (
            <p className="mt-1.5 text-xs text-quiet">
              Los recibos del teléfono nuevo se numeran con él, como{" "}
              {(prefix.trim().toUpperCase() || "B") + "-000001"}.
            </p>
          )}
        </form.Subscribe>

        {issued ? (
          <section
            aria-label="Código de vinculación"
            className="mt-6 rounded-[14px] bg-surface px-4 py-5 text-center shadow-[0_0_0_1px_var(--color-line)]"
          >
            <p className="font-mono text-[30px] font-bold tracking-[0.12em]">
              {issued.code}
            </p>
            <p className="mt-2 text-[13px] leading-[1.45] text-quiet">
              Vence a las {formatBogotaTime(issued.expiresAt)}
              <br />
              Escríbelo en el teléfono nuevo. Sirve una sola vez; sus recibos
              usarán el prefijo {issued.prefix}.
            </p>
          </section>
        ) : null}
      </div>

      <footer className="sticky bottom-0 flex flex-col gap-2 border-t border-line bg-surface px-4 pt-3 pb-4">
        {error ? (
          <p
            role="alert"
            className="rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad"
          >
            {error}
          </p>
        ) : null}
        {issued ? (
          <button
            type="button"
            className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white"
            onClick={onBack}
          >
            Listo
          </button>
        ) : (
          <form.Subscribe selector={(state) => state.isSubmitting}>
            {(isSubmitting) => (
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white disabled:opacity-45"
              >
                Crear código
              </button>
            )}
          </form.Subscribe>
        )}
      </footer>
    </form>
  );
}
