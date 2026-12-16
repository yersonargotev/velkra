import { useLiveQuery } from "@tanstack/react-db";
import { useForm } from "@tanstack/react-form";
import { useState } from "react";

import {
  createExpenseCategory,
  type CreateNamedError,
  createTransferAccount,
  deactivateExpenseCategory,
  type DeactivateNamedError,
  deactivateTransferAccount,
  type NamedChange,
  type NamedItem,
  renameExpenseCategory,
  type RenameNamedError,
  renameTransferAccount,
} from "@velkra/core/cash";
import { Icon } from "@velkra/ui/components/icon";
import { formatBogotaDateTime } from "@velkra/ui/lib/format";

import { devicePorts } from "../../../adapters/device-ports";
import { expenseCategoriesCollection } from "../../../adapters/expense-categories-collection";
import { currentActor } from "../../../adapters/session";
import { transferAccountsCollection } from "../../../adapters/transfer-accounts-collection";
import { usersCollection } from "../../../adapters/users-collection";

type ListError = (
  CreateNamedError | RenameNamedError | DeactivateNamedError
)["kind"];

type ListedItem = NamedItem & { position: number };

/** What one section manages: its words and its commands. */
type Kind = {
  title: string;
  /** Singular and feminine, as "cuenta" and "categoría" both are. */
  noun: string;
  Noun: string;
  newLabel: string;
  empty: string;
  items: ListedItem[];
  create: typeof createTransferAccount;
  rename: typeof renameTransferAccount;
  deactivate: typeof deactivateTransferAccount;
};

function message(kind: ListError, noun: string) {
  const messages: Record<ListError, string> = {
    AdministratorOnly: "Solo un Administrador puede hacerlo.",
    NameMissing: "Falta el nombre.",
    NameTaken: `Ya hay una ${noun} activa con ese nombre.`,
    NotFound: `Esa ${noun} no existe en este teléfono.`,
    Inactive: `Esa ${noun} ya está desactivada.`,
  };
  return messages[kind];
}

const alertClass =
  "rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad";
const inputClass =
  "min-h-[46px] w-full rounded-[10px] bg-surface px-3 text-[15px] shadow-[0_0_0_1px_var(--color-line)] outline-0";
const pillClass = "min-h-9 rounded-full px-[13px] text-[13px] font-semibold";

/**
 * The Administrator's Transfer Accounts and Expense Categories: she creates,
 * renames, and deactivates them, and each keeps its change history. A change
 * reaches another Device once it syncs.
 */
export function ManageAccountsAndCategories({
  onBack,
}: {
  onBack: () => void;
}) {
  const { data: accounts } = useLiveQuery((q) =>
    q
      .from({ account: transferAccountsCollection })
      .orderBy(({ account }) => account.position, "asc"),
  );
  const { data: categories } = useLiveQuery((q) =>
    q
      .from({ category: expenseCategoriesCollection })
      .orderBy(({ category }) => category.position, "asc"),
  );
  const [notice, setNotice] = useState<string | null>(null);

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
          <h1 className="text-base font-bold">Cuentas y categorías</h1>
          <p className="text-xs text-quiet">Cómo paga y gasta la tienda</p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-8 px-4 pt-1 pb-8">
        {notice ? (
          <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
            {notice}
          </output>
        ) : null}
        <NamedList
          kind={{
            title: "Cuentas de transferencia",
            noun: "cuenta",
            Noun: "Cuenta",
            newLabel: "Nueva cuenta",
            empty: "Aún no hay cuentas. Los gastos se pagan en efectivo.",
            items: accounts,
            create: createTransferAccount,
            rename: renameTransferAccount,
            deactivate: deactivateTransferAccount,
          }}
          onNotice={setNotice}
        />
        <NamedList
          kind={{
            title: "Categorías de gasto",
            noun: "categoría",
            Noun: "Categoría",
            newLabel: "Nueva categoría",
            empty: "Aún no hay categorías.",
            items: categories,
            create: createExpenseCategory,
            rename: renameExpenseCategory,
            deactivate: deactivateExpenseCategory,
          }}
          onNotice={setNotice}
        />
      </div>
    </div>
  );
}

function NamedList({
  kind,
  onNotice,
}: {
  kind: Kind;
  onNotice: (notice: string | null) => void;
}) {
  const [open, setOpen] = useState<{
    id: string;
    action: "rename" | "deactivate";
  } | null>(null);
  const titleId = `${kind.noun}-list-title`;

  return (
    <section aria-labelledby={titleId}>
      <h2 id={titleId} className="mb-2 text-[13px] font-semibold text-quiet">
        {kind.title}
      </h2>
      {kind.items.length === 0 ? (
        <p className="px-3 py-4 text-center text-[13px] leading-[1.45] text-quiet">
          {kind.empty}
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {kind.items.map((item) => (
            <li
              key={item.id}
              className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
            >
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1">
                  <strong className="block truncate text-sm">
                    {item.name}
                  </strong>
                  <span className="block text-xs text-quiet">
                    {item.active ? "Activa" : "Inactiva"}
                  </span>
                </span>
                {item.active && open?.id !== item.id ? (
                  <>
                    <button
                      type="button"
                      aria-label={`Renombrar ${item.name}`}
                      className={`${pillClass} bg-sunk`}
                      onClick={() => {
                        setOpen({ id: item.id, action: "rename" });
                        onNotice(null);
                      }}
                    >
                      Renombrar
                    </button>
                    <button
                      type="button"
                      aria-label={`Desactivar ${item.name}`}
                      className={`${pillClass} bg-bad-soft text-bad`}
                      onClick={() => {
                        setOpen({ id: item.id, action: "deactivate" });
                        onNotice(null);
                      }}
                    >
                      Desactivar
                    </button>
                  </>
                ) : null}
              </div>
              {open?.id === item.id && open.action === "rename" ? (
                <Rename
                  kind={kind}
                  item={item}
                  onDone={(name) => {
                    setOpen(null);
                    if (name) onNotice(`${kind.Noun} renombrada · ${name}`);
                  }}
                />
              ) : null}
              {open?.id === item.id && open.action === "deactivate" ? (
                <Deactivate
                  kind={kind}
                  item={item}
                  onDone={(deactivated) => {
                    setOpen(null);
                    if (deactivated)
                      onNotice(`${kind.Noun} desactivada · ${item.name}`);
                  }}
                />
              ) : null}
              <History item={item} />
            </li>
          ))}
        </ul>
      )}
      <Create
        kind={kind}
        onCreated={(name) => onNotice(`${kind.Noun} creada · ${name}`)}
      />
    </section>
  );
}

function describe(change: NamedChange) {
  if (change.kind === "created") return `Creada como «${change.name}»`;
  if (change.kind === "renamed")
    return `Renombrada de «${change.from}» a «${change.to}»`;
  return "Desactivada";
}

/** Each change to an item, oldest first, with who made it and when, in Bogota time. */
function History({ item }: { item: NamedItem }) {
  const { data: users } = useLiveQuery((q) =>
    q.from({ user: usersCollection }),
  );
  const nameOf = (userId: string) =>
    users.find((user) => user.id === userId)?.name ?? "Usuario quitado";

  return (
    <details className="mt-2 text-xs text-quiet">
      <summary className="cursor-pointer font-semibold">Historial</summary>
      {item.history.length === 0 ? (
        <p className="mt-1.5">Sin cambios desde que la tienda empezó.</p>
      ) : (
        <ol
          aria-label={`Historial de ${item.name}`}
          className="mt-1.5 flex flex-col gap-1"
        >
          {item.history.map((change) => (
            <li key={`${change.kind}-${change.at.getTime()}-${change.by}`}>
              {describe(change)} · {nameOf(change.by)} ·{" "}
              {formatBogotaDateTime(change.at)}
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}

function Create({
  kind,
  onCreated,
}: {
  kind: Kind;
  onCreated: (name: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: { name: "" },
    onSubmit: async ({ value, formApi }) => {
      setError(null);
      const result = await kind.create(devicePorts, currentActor(), value);
      if (!result.ok) {
        setError(message(result.error.kind, kind.noun));
        return;
      }
      formApi.reset();
      onCreated(result.item.name);
    },
  });

  return (
    <form
      className="mt-3"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <form.Field name="name">
        {(field) => (
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-semibold">
              {kind.newLabel}
            </span>
            <span className="flex gap-2">
              <input
                autoComplete="off"
                className={inputClass}
                value={field.state.value}
                onChange={(event) => {
                  field.handleChange(event.target.value);
                  setError(null);
                }}
              />
              <form.Subscribe selector={(state) => state.isSubmitting}>
                {(isSubmitting) => (
                  <button
                    type="submit"
                    aria-label={`Agregar ${kind.noun}`}
                    disabled={isSubmitting}
                    className="min-h-[46px] flex-none rounded-[10px] bg-brand px-4 text-[14px] font-semibold text-white disabled:opacity-45"
                  >
                    Agregar
                  </button>
                )}
              </form.Subscribe>
            </span>
          </label>
        )}
      </form.Field>
      {error ? (
        <p role="alert" className={`mt-3 ${alertClass}`}>
          {error}
        </p>
      ) : null}
    </form>
  );
}

function Rename({
  kind,
  item,
  onDone,
}: {
  kind: Kind;
  item: NamedItem;
  /** The new name, or null when cancelled. */
  onDone: (name: string | null) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: { name: item.name },
    onSubmit: async ({ value }) => {
      setError(null);
      const result = await kind.rename(devicePorts, currentActor(), {
        id: item.id,
        name: value.name,
      });
      if (result.ok) onDone(value.name.trim());
      else setError(message(result.error.kind, kind.noun));
    },
  });

  return (
    <form
      aria-label={`Renombrar ${item.name}`}
      className="mt-3"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <form.Field name="name">
        {(field) => (
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-semibold">
              Nombre nuevo
            </span>
            <input
              autoComplete="off"
              className={inputClass}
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
              Guardar nombre
            </button>
          )}
        </form.Subscribe>
      </div>
    </form>
  );
}

/** Asks before deactivating: it is for good, and Expenses already recorded keep it. */
function Deactivate({
  kind,
  item,
  onDone,
}: {
  kind: Kind;
  item: NamedItem;
  onDone: (deactivated: boolean) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [deactivating, setDeactivating] = useState(false);

  async function deactivate() {
    setDeactivating(true);
    setError(null);
    const result = await kind.deactivate(devicePorts, currentActor(), {
      id: item.id,
    });
    if (result.ok) onDone(true);
    else {
      setDeactivating(false);
      setError(message(result.error.kind, kind.noun));
    }
  }

  return (
    <fieldset aria-label={`Desactivar ${item.name}`} className="mt-3">
      <p className="text-[13px] leading-[1.45] text-quiet">
        {item.name} dejará de aparecer al registrar gastos en cada teléfono
        cuando este sincronice. Los gastos que ya la usan la conservan.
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
          disabled={deactivating}
          className="min-h-11 rounded-xl bg-bad text-[14px] font-semibold text-white disabled:opacity-45"
          onClick={() => void deactivate()}
        >
          Sí, desactivar
        </button>
      </div>
    </fieldset>
  );
}
