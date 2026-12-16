import { useLiveQuery } from "@tanstack/react-db";
import { useForm } from "@tanstack/react-form";
import { useState } from "react";

import {
  editSupplier,
  type EditSupplierError,
  recordSupplier,
  type RecordSupplierError,
  type Supplier,
  type SupplierChange,
  type SupplierDetailsInput,
} from "@velkra/core/purchasing";
import { Icon } from "@velkra/ui/components/icon";
import { formatBogotaDateTime, formatPesos } from "@velkra/ui/lib/format";

import { devicePorts } from "../../../adapters/device-ports";
import {
  payablesCollection,
  suppliersCollection,
} from "../../../adapters/purchasing-collection";
import { currentActor } from "../../../adapters/session";
import { useUserName } from "../../../adapters/users-collection";

const MESSAGES: Record<
  RecordSupplierError["kind"] | EditSupplierError["kind"],
  string
> = {
  AdministratorOnly: "Solo un Administrador gestiona proveedores.",
  NameMissing: "Falta el nombre.",
  PhoneMissing: "Falta el teléfono.",
  PhoneInvalid: "El teléfono debe tener entre 7 y 15 dígitos.",
  SupplierNotFound: "Ese proveedor no existe en este teléfono.",
  NothingChanged: "No cambiaste ningún dato.",
};

const alertClass =
  "rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad";
const inputClass =
  "min-h-[46px] w-full rounded-[10px] bg-surface px-3 text-[15px] shadow-[0_0_0_1px_var(--color-line)] outline-0";
const fieldLabel = "mt-3 mb-1.5 block text-[13px] font-semibold";
const pillClass = "min-h-9 rounded-full px-[13px] text-[13px] font-semibold";

const EMPTY: SupplierDetailsInput = { name: "", phone: "", nit: "", notes: "" };

/**
 * The Administrator's Suppliers: she records them with a name, a phone, an
 * optional NIT, and notes, edits them, and each keeps its change history and
 * shows what the Store owes it.
 */
export function ManageSuppliers({ onBack }: { onBack: () => void }) {
  const { data: suppliers, isReady } = useLiveQuery((q) =>
    q.from({ supplier: suppliersCollection }),
  );
  const { data: payables } = useLiveQuery((q) =>
    q.from({ payable: payablesCollection }),
  );
  const sorted = suppliers.toSorted((a, b) =>
    a.details.name.localeCompare(b.details.name, "es"),
  );
  const owed = new Map<string, number>();
  for (const payable of payables)
    owed.set(
      payable.supplierId,
      (owed.get(payable.supplierId) ?? 0) + payable.balance,
    );
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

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
          <h1 className="text-base font-bold">Proveedores</h1>
          <p className="text-xs text-quiet">A quién le compra la tienda</p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-8 px-4 pt-1 pb-8">
        {notice ? (
          <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
            {notice}
          </output>
        ) : null}

        <section aria-labelledby="suppliers-title">
          <h2
            id="suppliers-title"
            className="mb-2 text-[13px] font-semibold text-quiet"
          >
            Proveedores de la tienda
          </h2>
          {isReady && sorted.length === 0 ? (
            <p className="px-3 py-4 text-center text-[13px] text-quiet">
              Aún no hay proveedores.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {sorted.map((supplier) => {
                const { name, phone, nit, notes } = supplier.details;
                const debt = owed.get(supplier.id) ?? 0;
                return (
                  <li
                    key={supplier.id}
                    className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
                  >
                    <div className="flex items-start gap-2">
                      <span className="min-w-0 flex-1">
                        <strong className="block truncate text-sm">
                          {name}
                        </strong>
                        <span className="block text-xs text-quiet">
                          {phone}
                          {nit ? ` · NIT ${nit}` : ""}
                        </span>
                        {notes ? (
                          <span className="block text-xs text-quiet">
                            {notes}
                          </span>
                        ) : null}
                        <span className="block text-xs font-semibold">
                          {debt > 0
                            ? `Por pagar ${formatPesos(debt)}`
                            : "Sin saldo por pagar"}
                        </span>
                      </span>
                      {editing === supplier.id ? null : (
                        <button
                          type="button"
                          aria-label={`Editar ${name}`}
                          className={`${pillClass} flex-none bg-sunk`}
                          onClick={() => {
                            setEditing(supplier.id);
                            setNotice(null);
                          }}
                        >
                          Editar
                        </button>
                      )}
                    </div>
                    {editing === supplier.id ? (
                      <EditSupplier
                        supplier={supplier}
                        onDone={(saved) => {
                          setEditing(null);
                          if (saved) setNotice(`Proveedor guardado · ${saved}`);
                        }}
                      />
                    ) : null}
                    <History supplier={supplier} />
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <RecordSupplier
          onRecorded={(name) => setNotice(`Proveedor creado · ${name}`)}
        />
      </div>
    </div>
  );
}

function SupplierFields({
  values,
  onChange,
}: {
  values: SupplierDetailsInput;
  onChange: (values: SupplierDetailsInput) => void;
}) {
  const field = (
    key: keyof SupplierDetailsInput,
    label: string,
    extra: { optional?: boolean; inputMode?: "tel" } = {},
  ) => (
    <label className="block">
      <span className={fieldLabel}>
        {label}
        {extra.optional ? (
          <span className="font-normal text-quiet"> (opcional)</span>
        ) : null}
      </span>
      <input
        autoComplete="off"
        inputMode={extra.inputMode}
        className={inputClass}
        value={values[key]}
        onChange={(event) => onChange({ ...values, [key]: event.target.value })}
      />
    </label>
  );
  return (
    <>
      {field("name", "Nombre")}
      {field("phone", "Teléfono", { inputMode: "tel" })}
      {field("nit", "NIT", { optional: true })}
      {field("notes", "Notas", { optional: true })}
    </>
  );
}

function RecordSupplier({
  onRecorded,
}: {
  onRecorded: (name: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: EMPTY,
    onSubmit: async ({ value, formApi }) => {
      setError(null);
      const result = await recordSupplier(devicePorts, currentActor(), value);
      if (!result.ok) {
        setError(MESSAGES[result.error.kind]);
        return;
      }
      formApi.reset();
      onRecorded(result.supplier.details.name);
    },
  });

  return (
    <form
      aria-labelledby="new-supplier-title"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <h2
        id="new-supplier-title"
        className="text-[13px] font-semibold text-quiet"
      >
        Nuevo proveedor
      </h2>
      <form.Subscribe selector={(state) => state.values}>
        {(values) => (
          <SupplierFields
            values={values}
            onChange={(next) => {
              form.setFieldValue("name", next.name);
              form.setFieldValue("phone", next.phone);
              form.setFieldValue("nit", next.nit);
              form.setFieldValue("notes", next.notes);
              setError(null);
            }}
          />
        )}
      </form.Subscribe>
      {error ? (
        <p role="alert" className={`mt-3 ${alertClass}`}>
          {error}
        </p>
      ) : null}
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(isSubmitting) => (
          <button
            type="submit"
            disabled={isSubmitting}
            className="mt-4 min-h-12 w-full rounded-xl bg-brand text-[15px] font-semibold text-white disabled:opacity-45"
          >
            Crear proveedor
          </button>
        )}
      </form.Subscribe>
    </form>
  );
}

function EditSupplier({
  supplier,
  onDone,
}: {
  supplier: Supplier;
  /** The saved name, or null when cancelled. */
  onDone: (name: string | null) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const { name, phone, nit, notes } = supplier.details;
  const form = useForm({
    defaultValues: { name, phone, nit: nit ?? "", notes: notes ?? "" },
    onSubmit: async ({ value }) => {
      setError(null);
      const result = await editSupplier(devicePorts, currentActor(), {
        supplierId: supplier.id,
        ...value,
      });
      if (result.ok) onDone(value.name.trim());
      else setError(MESSAGES[result.error.kind]);
    },
  });

  return (
    <form
      aria-label={`Editar ${name}`}
      className="mt-2"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <form.Subscribe selector={(state) => state.values}>
        {(values) => (
          <SupplierFields
            values={values}
            onChange={(next) => {
              form.setFieldValue("name", next.name);
              form.setFieldValue("phone", next.phone);
              form.setFieldValue("nit", next.nit);
              form.setFieldValue("notes", next.notes);
              setError(null);
            }}
          />
        )}
      </form.Subscribe>
      {error ? (
        <p role="alert" className={`mt-3 ${alertClass}`}>
          {error}
        </p>
      ) : null}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          className="min-h-11 rounded-xl bg-sunk text-[14px] font-semibold"
          onClick={() => onDone(null)}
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
              Guardar proveedor
            </button>
          )}
        </form.Subscribe>
      </div>
    </form>
  );
}

function describe(change: SupplierChange) {
  const { name, phone, nit, notes } = change.details;
  return [
    `${change.change === "recorded" ? "Creado" : "Editado"} como «${name}»`,
    phone,
    nit ? `NIT ${nit}` : "sin NIT",
    notes ?? "sin notas",
  ].join(" · ");
}

/** Each change to a Supplier, oldest first, with who made it and when, in Bogota time. */
function History({ supplier }: { supplier: Supplier }) {
  const userName = useUserName();
  return (
    <details className="mt-2 text-xs text-quiet">
      <summary className="cursor-pointer font-semibold">Historial</summary>
      <ol
        aria-label={`Historial de ${supplier.details.name}`}
        className="mt-1.5 flex flex-col gap-1"
      >
        {supplier.history.map((change) => (
          <li key={change.id}>
            {describe(change)} · {userName(change.by)} ·{" "}
            {formatBogotaDateTime(change.at)}
          </li>
        ))}
      </ol>
    </details>
  );
}
