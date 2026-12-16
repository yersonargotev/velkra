import { useLiveQuery } from "@tanstack/react-db";
import { useForm } from "@tanstack/react-form";
import { useState } from "react";

import {
  anonymizeCustomer,
  type AnonymizeCustomerError,
  type Customer,
  type CustomerChange,
  type CustomerDetails,
  editCustomer,
  type EditCustomerError,
} from "@velkra/core/customers";
import { Icon } from "@velkra/ui/components/icon";
import { formatBogotaDateTime } from "@velkra/ui/lib/format";

import { customersCollection } from "../../../adapters/customers-collection";
import { devicePorts } from "../../../adapters/device-ports";
import { currentActor, useSession } from "../../../adapters/session";
import { usersCollection } from "../../../adapters/users-collection";
import { CustomerFields, DETAILS_MESSAGES } from "../record-customer";

const MESSAGES: Record<
  EditCustomerError["kind"] | AnonymizeCustomerError["kind"],
  string
> = {
  ...DETAILS_MESSAGES,
  CustomerNotFound: "Ese cliente no existe en este teléfono.",
  CustomerAnonymized: "Este cliente ya fue anonimizado.",
  NothingChanged: "No cambiaste ningún dato.",
  AdministratorOnly: "Solo un Administrador puede hacerlo.",
};

const CHANGES: Record<CustomerChange["change"], string> = {
  recorded: "Registrado",
  edited: "Editado",
  anonymized: "Anonimizado",
};

const alertClass =
  "rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad";
const card =
  "rounded-xl bg-surface px-3.5 py-3 shadow-[0_0_0_1px_var(--color-line)]";

/** The names of the Users this Device knows, by id. */
function useUserNames() {
  const { data: users } = useLiveQuery((q) =>
    q.from({ user: usersCollection }),
  );
  const names = new Map(users.map((user) => [user.id, user.name]));
  return (userId: string) => names.get(userId) ?? "un usuario quitado";
}

/**
 * One Customer: their details and Data Consent, their change history, and,
 * for the Administrator, anonymizing them on request.
 */
export function CustomerProfile({
  customerId,
  onBack,
}: {
  customerId: string;
  onBack: () => void;
}) {
  const { data: customers, isReady } = useLiveQuery((q) =>
    q.from({ customer: customersCollection }),
  );
  const customer = customers.find(({ id }) => id === customerId);
  const userName = useUserNames();
  const session = useSession();
  const [notice, setNotice] = useState<string | null>(null);
  const [open, setOpen] = useState<"edit" | "anonymize" | null>(null);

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
        <div className="min-w-0 text-center">
          <h1 className="truncate text-base font-bold">
            {customer
              ? (customer.details?.name ?? "Cliente anonimizado")
              : "Cliente"}
          </h1>
          <p className="text-xs text-quiet">Cliente</p>
        </div>
      </header>

      {!customer ? (
        isReady ? (
          <p className="px-4 py-5 text-center text-[13px] text-quiet">
            Ese cliente no existe en este teléfono.
          </p>
        ) : null
      ) : (
        <div className="flex flex-1 flex-col gap-6 px-4 pt-1 pb-8">
          {notice ? (
            <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
              {notice}
            </output>
          ) : null}

          {customer.anonymized ? (
            <p
              role="note"
              className="rounded-xl bg-sunk px-3.5 py-3 text-[13px] leading-[1.45]"
            >
              Sus datos personales se eliminaron a pedido del cliente. Sus
              ventas se conservan.
            </p>
          ) : null}

          {customer.details ? (
            <section aria-labelledby="details-title">
              <h2
                id="details-title"
                className="mb-2 text-[13px] font-semibold text-quiet"
              >
                Datos del cliente
              </h2>
              {open === "edit" ? (
                <EditDetails
                  customerId={customer.id}
                  details={customer.details}
                  onDone={(edited) => {
                    setOpen(null);
                    if (edited) setNotice("Cambios guardados");
                  }}
                />
              ) : (
                <div className={card}>
                  <DetailsList details={customer.details} />
                  {open === null ? (
                    <button
                      type="button"
                      className="mt-3 min-h-9 rounded-full bg-sunk px-[13px] text-[13px] font-semibold"
                      onClick={() => {
                        setOpen("edit");
                        setNotice(null);
                      }}
                    >
                      Editar datos
                    </button>
                  ) : null}
                </div>
              )}
            </section>
          ) : null}

          <section aria-labelledby="consent-title">
            <h2
              id="consent-title"
              className="mb-2 text-[13px] font-semibold text-quiet"
            >
              Autorización de datos
            </h2>
            <p className={`${card} text-[13px] leading-[1.45]`}>
              Autorizó el tratamiento de sus datos. La registró{" "}
              {userName(customer.dataConsent.capturedBy)} el{" "}
              {formatBogotaDateTime(customer.dataConsent.capturedAt)}.
            </p>
          </section>

          <section aria-labelledby="history-title">
            <h2
              id="history-title"
              className="mb-2 text-[13px] font-semibold text-quiet"
            >
              Historial de cambios
            </h2>
            <ol className="flex flex-col gap-1.5">
              {customer.history.toReversed().map((change) => (
                <li
                  key={`${change.change}-${change.at.getTime()}-${change.by}`}
                  className={card}
                >
                  <strong className="block text-sm">
                    {CHANGES[change.change]} por {userName(change.by)}
                  </strong>
                  <span className="block text-xs text-quiet">
                    {formatBogotaDateTime(change.at)}
                    {change.change === "anonymized"
                      ? ""
                      : ` · ${change.details ? summary(change.details) : "Datos eliminados"}`}
                  </span>
                </li>
              ))}
            </ol>
          </section>

          {session?.actor.role === "administrator" && !customer.anonymized ? (
            open === "anonymize" ? (
              <Anonymize
                customer={customer}
                onDone={(anonymized) => {
                  setOpen(null);
                  if (anonymized) setNotice("Cliente anonimizado");
                }}
              />
            ) : open === null ? (
              <button
                type="button"
                className="min-h-11 rounded-xl bg-bad-soft text-[14px] font-semibold text-bad"
                onClick={() => {
                  setOpen("anonymize");
                  setNotice(null);
                }}
              >
                Anonimizar cliente
              </button>
            ) : null
          ) : null}
        </div>
      )}
    </div>
  );
}

function summary(details: CustomerDetails) {
  return [
    details.name,
    details.phone,
    details.address,
    details.identityDocument,
  ]
    .filter(Boolean)
    .join(" · ");
}

function DetailsList({ details }: { details: CustomerDetails }) {
  const rows = [
    ["Teléfono", details.phone],
    ["Dirección", details.address ?? "Sin dirección"],
    ["Documento", details.identityDocument ?? "Sin documento"],
  ] as const;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[14px]">
      {rows.map(([term, value]) => (
        <div key={term} className="contents">
          <dt className="text-quiet">{term}</dt>
          <dd className="min-w-0 font-semibold break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function EditDetails({
  customerId,
  details,
  onDone,
}: {
  customerId: string;
  details: CustomerDetails;
  onDone: (edited: boolean) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: {
      name: details.name,
      phone: details.phone,
      address: details.address ?? "",
      identityDocument: details.identityDocument ?? "",
    },
    onSubmit: async ({ value }) => {
      setError(null);
      const result = await editCustomer(devicePorts, currentActor(), {
        customerId,
        ...value,
      });
      if (result.ok) onDone(true);
      else setError(MESSAGES[result.error.kind]);
    },
  });

  return (
    <form
      aria-label="Editar datos del cliente"
      className={card}
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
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
      {error ? (
        <p role="alert" className={`mt-4 ${alertClass}`}>
          {error}
        </p>
      ) : null}
      <div className="mt-4 grid grid-cols-2 gap-2">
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
              Guardar cambios
            </button>
          )}
        </form.Subscribe>
      </div>
    </form>
  );
}

/** Asks before anonymizing: the erasure reaches every Device as it syncs, and cannot be undone. */
function Anonymize({
  customer,
  onDone,
}: {
  customer: Customer;
  onDone: (anonymized: boolean) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [anonymizing, setAnonymizing] = useState(false);

  async function anonymize() {
    setAnonymizing(true);
    setError(null);
    const result = await anonymizeCustomer(devicePorts, currentActor(), {
      customerId: customer.id,
    });
    if (result.ok) onDone(true);
    else {
      setAnonymizing(false);
      setError(MESSAGES[result.error.kind]);
    }
  }

  return (
    <fieldset aria-label="Anonimizar cliente" className={card}>
      <p className="text-[13px] leading-[1.45]">
        Se borrarán el nombre, el teléfono, la dirección y el documento de{" "}
        {customer.details?.name} en cada teléfono cuando sincronice. Sus ventas
        se conservan. No se puede deshacer.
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
          disabled={anonymizing}
          className="min-h-11 rounded-xl bg-bad text-[14px] font-semibold text-white disabled:opacity-45"
          onClick={() => void anonymize()}
        >
          Sí, anonimizar
        </button>
      </div>
    </fieldset>
  );
}
