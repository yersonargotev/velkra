import { useForm } from "@tanstack/react-form";
import { useState } from "react";

import {
  type Customer,
  recordCustomer,
  type RecordCustomerError,
} from "@velkra/core/customers";
import { Icon } from "@velkra/ui/components/icon";

import { devicePorts } from "../../../adapters/device-ports";
import { currentActor } from "../../../adapters/session";
import { CustomerFields } from "./customer-fields";
import { DETAILS_MESSAGES } from "./messages";
import { PRIVACY_NOTICE } from "./privacy-notice";

const MESSAGES: Record<RecordCustomerError["kind"], string> = {
  ...DETAILS_MESSAGES,
  DataConsentMissing: "Falta la autorización de datos del cliente.",
};

/**
 * The new Customer screen: name and phone, optional address and identity
 * document, and Data Consent after the Customer reads the privacy text.
 */
export function RecordCustomer({
  onBack,
  onRecorded,
}: {
  onBack: () => void;
  onRecorded: (customer: Customer) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: {
      name: "",
      phone: "",
      address: "",
      identityDocument: "",
      dataConsent: false,
    },
    onSubmit: async ({ value }) => {
      const result = await recordCustomer(devicePorts, currentActor(), value);
      if (result.ok) onRecorded(result.customer);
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
          <h1 className="text-base font-bold">Nuevo cliente</h1>
          <p className="text-xs text-quiet">Con autorización de datos</p>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 pt-1 pb-5">
        <form.Subscribe selector={(state) => state.values}>
          {(values) => (
            <CustomerFields
              values={values}
              onChange={(name, value) => {
                form.setFieldValue(name, value);
                setError(null);
              }}
            />
          )}
        </form.Subscribe>

        <section
          aria-labelledby="privacy-title"
          className="mt-6 rounded-xl bg-sunk px-3.5 py-3"
        >
          <h2 id="privacy-title" className="text-[13px] font-semibold">
            Aviso de privacidad
          </h2>
          {PRIVACY_NOTICE.map((paragraph) => (
            <p
              key={paragraph}
              className="mt-1.5 text-[13px] leading-[1.45] text-quiet"
            >
              {paragraph}
            </p>
          ))}
        </section>

        <form.Field name="dataConsent">
          {(field) => (
            <label className="mt-3 flex items-start gap-3 rounded-xl bg-surface px-3 py-3 shadow-[0_0_0_1px_var(--color-line)]">
              <input
                type="checkbox"
                className="mt-0.5 size-5 flex-none accent-brand"
                checked={field.state.value}
                onChange={(event) => {
                  field.handleChange(event.target.checked);
                  setError(null);
                }}
              />
              <span className="text-[14px] leading-[1.4] font-semibold">
                El cliente leyó el aviso y autoriza el tratamiento de sus datos
              </span>
            </label>
          )}
        </form.Field>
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
        <form.Subscribe
          selector={(state) => [state.values, state.isSubmitting] as const}
        >
          {([values, isSubmitting]) => (
            <button
              type="submit"
              disabled={isSubmitting}
              // Stays tappable while incomplete, so the tap says what is missing.
              data-ready={
                values.name.trim() !== "" &&
                values.phone.trim() !== "" &&
                values.dataConsent
              }
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white data-[ready=false]:opacity-45"
            >
              Registrar cliente
            </button>
          )}
        </form.Subscribe>
      </footer>
    </form>
  );
}
