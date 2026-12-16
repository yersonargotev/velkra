import { useLiveQuery } from "@tanstack/react-db";
import { useEffect, useRef, useState } from "react";

import {
  confirmOpeningState,
  type ConfirmOpeningStateError,
  type OpeningLayawayProblem,
  type OpeningState,
} from "@velkra/core/opening-state";
import { Icon } from "@velkra/ui/components/icon";
import {
  formatBogotaDateTime,
  formatCalendarDate,
  formatDigits,
  formatPesos,
} from "@velkra/ui/lib/format";

import { customersCollection } from "../../../adapters/customers-collection";
import { devicePorts } from "../../../adapters/device-ports";
import { openingStateCollection } from "../../../adapters/opening-state-collection";
import {
  productsCollection,
  stockCollection,
} from "../../../adapters/products-collection";
import { suppliersCollection } from "../../../adapters/purchasing-collection";
import { currentActor } from "../../../adapters/session";
import { useUserName } from "../../../adapters/users-collection";
import {
  digits,
  type Draft,
  draftLayawayTotal,
  openingStateInput,
  useDraft,
} from "./draft";
import { OpeningLayawayForm } from "./layaway-form";

const LAYAWAY_PROBLEMS: Record<OpeningLayawayProblem, string> = {
  CustomerNotFound: "su cliente no existe en este teléfono.",
  CustomerAnonymized: "su cliente fue anonimizado.",
  IdentityDocumentMissing: "su cliente no tiene documento de identidad.",
  NoLines: "no tiene productos.",
  QuantityNotWholeNumber: "cada cantidad es un número entero.",
  PriceNotPositivePesos: "hay un precio en cero.",
  ProductNotFound: "un producto no existe en este teléfono.",
  NameMissing: "un producto nuevo no tiene nombre.",
  HoldDateInvalid: "la fecha del precio guardado no es válida.",
  HoldDatePassed:
    "su precio guardado ya venció: solo entran separados activos.",
  PaidNotPesos: "lo abonado no es válido.",
  PaidBeyondTotal: "lo abonado supera su total.",
};

const UNIT_COST_PROBLEMS: Record<
  Extract<ConfirmOpeningStateError, { kind: "UnitCost" }>["problem"],
  string
> = {
  ProductNotCounted: "el costo es solo para productos contados.",
  UnitCostNotPositivePesos: "el costo unitario debe ser mayor que cero.",
  CostRepeated: "tiene más de un costo.",
};

function message(
  error: ConfirmOpeningStateError,
  productName: (id: string) => string,
) {
  switch (error.kind) {
    case "AdministratorOnly":
      return "Solo un Administrador confirma el arranque.";
    case "AlreadyConfirmed":
      return "El arranque ya se confirmó: se corrige solo con correcciones ordinarias.";
    case "CashNotPesos":
      return "Cuenta el efectivo en caja.";
    case "Layaway":
      return `Separado ${error.index + 1}: ${LAYAWAY_PROBLEMS[error.problem]}`;
    case "Payable":
      return `Cuenta por pagar ${error.index + 1}: ${
        error.problem === "SupplierNotFound"
          ? "elige el proveedor."
          : error.problem === "DueDateInvalid"
            ? "la fecha de vencimiento no es válida."
            : "el saldo debe ser mayor que cero."
      }`;
    case "Advance":
      return `Anticipo ${error.index + 1}: ${
        error.problem === "SupplierNotFound"
          ? "elige el proveedor."
          : "el monto debe ser mayor que cero."
      }`;
  }
  return `${productName(error.productId)}: ${UNIT_COST_PROBLEMS[error.problem]}`;
}

const card =
  "flex flex-col gap-2 rounded-xl bg-surface p-3 shadow-[0_0_0_1px_var(--color-line)]";
const cardTitle = "text-[13px] font-semibold";
const inputClass =
  "min-h-11 w-full min-w-0 rounded-[10px] bg-sunk px-3 text-[15px] outline-0";
const ghostButton =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl text-[14px] font-semibold text-brand shadow-[inset_0_0_0_1.5px_var(--color-line)]";
const removeButton =
  "inline-flex size-9 flex-none items-center justify-center rounded-lg text-quiet";
const kv = "flex justify-between gap-3 text-[14px]";

/**
 * The Administrator's Opening State: the cash in the Register, the Layaways
 * active when the Store started, Opening Payables and Supplier Advances, and
 * an optional unit cost for each Product counted so far. Counting Stock is
 * not required: what is not counted stays uncounted. She confirms it once,
 * after a summary; then it shows what it brought.
 */
export function RecordOpeningState({
  onBack,
  onCount,
  onSuppliers,
  onConfirmed,
}: {
  onBack: () => void;
  /** Counts Stock; the draft waits on this phone meanwhile. */
  onCount: () => void;
  onSuppliers: () => void;
  onConfirmed: (openingState: OpeningState) => void;
}) {
  const { data: confirmed, isReady } = useLiveQuery((q) =>
    q.from({ opening: openingStateCollection }),
  );
  const userName = useUserName();
  const opening = confirmed[0];

  return (
    <div className="flex min-h-svh flex-col">
      {!isReady ? null : opening ? (
        <>
          <Header
            subtitle="Confirmado: solo correcciones ordinarias"
            onBack={onBack}
          />
          <div className="flex flex-col gap-4 px-4 pt-1 pb-8">
            <p className="flex items-start gap-2 rounded-xl bg-ok-soft px-3.5 py-2.5 text-[13px] font-medium text-ok">
              <Icon name="check" size={18} />
              <span className="flex flex-col">
                <span>
                  Arranque confirmado por {userName(opening.confirmedBy)} ·{" "}
                  {formatBogotaDateTime(opening.confirmedAt)}
                </span>
                <span>
                  Lo que no se contó quedó sin contar; sigue contando cuando
                  puedas.
                </span>
              </span>
            </p>
            <OpeningSummary opening={opening} />
          </div>
        </>
      ) : (
        <OpeningForm
          onBack={onBack}
          onCount={onCount}
          onSuppliers={onSuppliers}
          onConfirmed={onConfirmed}
        />
      )}
    </div>
  );
}

function Header({
  subtitle,
  onBack,
}: {
  subtitle: string;
  onBack: () => void;
}) {
  return (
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
        <h1 className="text-base font-bold">Arranque</h1>
        <p className="text-xs text-quiet">{subtitle}</p>
      </div>
    </header>
  );
}

/** What a confirmed Opening State brought. */
function OpeningSummary({ opening }: { opening: OpeningState }) {
  return (
    <section aria-label="Resumen del arranque" className={card}>
      <p className={kv}>
        <span className="text-quiet">Efectivo en caja</span>
        <strong>{formatPesos(opening.openingCash)}</strong>
      </p>
      <p className={kv}>
        <span className="text-quiet">Separados activos</span>
        <strong>{opening.layaways}</strong>
      </p>
      <p className={kv}>
        <span className="text-quiet">Cuentas por pagar / anticipos</span>
        <strong>
          {opening.payables} / {opening.advances}
        </strong>
      </p>
      <p className={kv}>
        <span className="text-quiet">Productos contados</span>
        <strong>
          {opening.counted}
          {opening.unitCosts > 0 ? ` (${opening.unitCosts} con costo)` : ""}
        </strong>
      </p>
      <p className={kv}>
        <span className="text-quiet">Quedaron sin contar</span>
        <strong>{opening.uncounted}</strong>
      </p>
    </section>
  );
}

function OpeningForm({
  onBack,
  onCount,
  onSuppliers,
  onConfirmed,
}: {
  onBack: () => void;
  onCount: () => void;
  onSuppliers: () => void;
  onConfirmed: (openingState: OpeningState) => void;
}) {
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const { data: stock } = useLiveQuery((q) =>
    q.from({ stock: stockCollection }),
  );
  const { data: customers } = useLiveQuery((q) =>
    q.from({ customer: customersCollection }),
  );
  const { data: suppliers, isReady: suppliersReady } = useLiveQuery((q) =>
    q.from({ supplier: suppliersCollection }),
  );
  const { draft, setDraft, clear } = useDraft();
  const [addingLayaway, setAddingLayaway] = useState(false);
  const [payable, setPayable] = useState({
    supplierId: "",
    balance: "",
    dueDate: "",
  });
  const [advance, setAdvance] = useState({ supplierId: "", amount: "" });
  const [reviewing, setReviewing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const productName = (id: string) =>
    products.find((product) => product.id === id)?.details.name ?? "Producto";
  const customerName = (id: string) =>
    customers.find((customer) => customer.id === id)?.details?.name ??
    "Cliente";
  const sortedSuppliers = suppliers.toSorted((a, b) =>
    a.details.name.localeCompare(b.details.name, "es"),
  );
  const supplierName = (id: string) =>
    suppliers.find((supplier) => supplier.id === id)?.details.name ??
    "Proveedor";
  const counted = stock
    .filter(({ quantity }) => quantity !== null)
    .map(({ productId, quantity }) => ({
      productId,
      quantity: quantity ?? 0,
      name: productName(productId),
    }))
    .toSorted((a, b) => a.name.localeCompare(b.name, "es"));
  const countedIds = new Set(counted.map(({ productId }) => productId));
  // Products the Layaways create on the fly stay uncounted too.
  const newProducts = new Set(
    draft.layaways.flatMap(({ lines }) =>
      lines.flatMap(({ product }) =>
        "name" in product ? [product.name.trim().toLocaleLowerCase("es")] : [],
      ),
    ),
  ).size;
  const uncounted = stock.length - counted.length + newProducts;

  function update(next: (current: Draft) => Draft) {
    setDraft(next);
    setError(null);
  }

  function addPayable() {
    if (!payable.supplierId)
      return setError("Elige el proveedor de la cuenta.");
    if (Number(payable.balance || 0) <= 0)
      return setError("Escribe el saldo de la cuenta por pagar.");
    update((current) => ({
      ...current,
      payables: [...current.payables, { key: crypto.randomUUID(), ...payable }],
    }));
    setPayable({ supplierId: "", balance: "", dueDate: "" });
  }

  function addAdvance() {
    if (!advance.supplierId)
      return setError("Elige el proveedor del anticipo.");
    if (Number(advance.amount || 0) <= 0)
      return setError("Escribe el monto del anticipo.");
    update((current) => ({
      ...current,
      advances: [...current.advances, { key: crypto.randomUUID(), ...advance }],
    }));
    setAdvance({ supplierId: "", amount: "" });
  }

  function review() {
    if (!draft.cash)
      return setError("Cuenta el efectivo en caja antes de confirmar.");
    setReviewing(true);
  }

  async function confirm() {
    setSaving(true);
    const result = await confirmOpeningState(
      devicePorts,
      currentActor(),
      openingStateInput(draft, countedIds),
    );
    setSaving(false);
    setReviewing(false);
    if (!result.ok) return setError(message(result.error, productName));
    clear();
    onConfirmed(result.openingState);
  }

  if (addingLayaway)
    return (
      <OpeningLayawayForm
        onBack={() => setAddingLayaway(false)}
        onAdd={(layaway) => {
          update((current) => ({
            ...current,
            layaways: [...current.layaways, layaway],
          }));
          setAddingLayaway(false);
        }}
      />
    );

  return (
    <>
      <Header subtitle="Se confirma una sola vez" onBack={onBack} />
      {reviewing ? (
        <ConfirmSheet
          draft={draft}
          counted={counted.length}
          uncounted={uncounted}
          saving={saving}
          onConfirm={() => void confirm()}
          onCancel={() => setReviewing(false)}
        />
      ) : null}
      <div className="flex flex-1 flex-col gap-4 px-4 pt-1 pb-5">
        <p className="text-[13px] leading-[1.45] text-quiet">
          Con qué arranca la tienda en Velkra. El Stock no es obligatorio: lo
          que no se cuente queda sin contar, se vende y se cuenta después.
        </p>

        <section aria-labelledby="opening-cash" className={card}>
          <h2 id="opening-cash" className={cardTitle}>
            1 · Efectivo en caja
          </h2>
          <span className="flex min-h-[60px] items-center gap-1 rounded-[10px] bg-sunk px-3">
            <span className="font-semibold text-faint">$</span>
            <input
              aria-label="Efectivo en caja"
              inputMode="numeric"
              autoComplete="off"
              placeholder="0"
              className="h-[58px] min-w-0 flex-1 bg-transparent text-[26px] font-semibold tracking-[-0.01em] outline-0"
              value={formatDigits(draft.cash)}
              onChange={(event) => {
                const cash = digits(event.target.value);
                update((current) => ({ ...current, cash }));
              }}
            />
          </span>
          <p className="text-xs leading-[1.45] text-quiet">
            Es el efectivo con que abre el primer cierre del día.
          </p>
        </section>

        <section aria-labelledby="opening-layaways" className={card}>
          <h2 id="opening-layaways" className={cardTitle}>
            2 · Separados activos
          </h2>
          {draft.layaways.length === 0 ? (
            <p className="text-[13px] text-quiet">Ninguno cargado.</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {draft.layaways.map((layaway) => {
                const total = draftLayawayTotal(layaway);
                const paid = Number(layaway.paid || 0);
                const name = customerName(layaway.customerId);
                return (
                  <li
                    key={layaway.key}
                    className="flex items-start gap-2 rounded-xl bg-sunk px-3 py-2"
                  >
                    <span className="min-w-0 flex-1">
                      <strong className="block text-sm">{name}</strong>
                      <span className="block text-xs text-quiet">
                        {layaway.lines
                          .map((line) =>
                            line.quantity > 1
                              ? `${line.quantity} x ${line.name}`
                              : line.name,
                          )
                          .join(", ")}
                      </span>
                      <span className="block text-xs text-quiet">
                        Total {formatPesos(total)} · Abonado {formatPesos(paid)}{" "}
                        · Saldo {formatPesos(total - paid)}
                      </span>
                      <span className="block text-xs text-quiet">
                        Precio guardado hasta{" "}
                        {formatCalendarDate(layaway.holdUntil)}
                      </span>
                    </span>
                    <button
                      type="button"
                      aria-label={`Quitar separado de ${name}`}
                      className={removeButton}
                      onClick={() =>
                        update((current) => ({
                          ...current,
                          layaways: current.layaways.filter(
                            ({ key }) => key !== layaway.key,
                          ),
                        }))
                      }
                    >
                      <Icon name="trash" size={18} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <button
            type="button"
            className={ghostButton}
            onClick={() => setAddingLayaway(true)}
          >
            <Icon name="plus" size={18} />
            Agregar separado
          </button>
          <p className="text-xs leading-[1.45] text-quiet">
            Un producto creado aquí no aparta Stock y queda sin contar.
          </p>
        </section>

        <section aria-labelledby="opening-payables" className={card}>
          <h2 id="opening-payables" className={cardTitle}>
            3 · Cuentas por pagar y anticipos
          </h2>
          {draft.payables.length + draft.advances.length === 0 ? (
            <p className="text-[13px] text-quiet">Ninguna cargada.</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {draft.payables.map((item) => (
                <li
                  key={item.key}
                  className="flex items-center gap-2 rounded-xl bg-sunk px-3 py-2"
                >
                  <span className="min-w-0 flex-1">
                    <strong className="block text-sm">
                      {supplierName(item.supplierId)}
                    </strong>
                    <span className="block text-xs text-quiet">
                      Cuenta por pagar ·{" "}
                      {item.dueDate
                        ? `vence ${formatCalendarDate(item.dueDate)}`
                        : "sin fecha"}
                    </span>
                  </span>
                  <strong className="text-sm">
                    {formatPesos(Number(item.balance))}
                  </strong>
                  <button
                    type="button"
                    aria-label={`Quitar cuenta de ${supplierName(item.supplierId)}`}
                    className={removeButton}
                    onClick={() =>
                      update((current) => ({
                        ...current,
                        payables: current.payables.filter(
                          ({ key }) => key !== item.key,
                        ),
                      }))
                    }
                  >
                    <Icon name="trash" size={18} />
                  </button>
                </li>
              ))}
              {draft.advances.map((item) => (
                <li
                  key={item.key}
                  className="flex items-center gap-2 rounded-xl bg-sunk px-3 py-2"
                >
                  <span className="min-w-0 flex-1">
                    <strong className="block text-sm">
                      {supplierName(item.supplierId)}
                    </strong>
                    <span className="block text-xs text-quiet">Anticipo</span>
                  </span>
                  <strong className="text-sm">
                    {formatPesos(Number(item.amount))}
                  </strong>
                  <button
                    type="button"
                    aria-label={`Quitar anticipo de ${supplierName(item.supplierId)}`}
                    className={removeButton}
                    onClick={() =>
                      update((current) => ({
                        ...current,
                        advances: current.advances.filter(
                          ({ key }) => key !== item.key,
                        ),
                      }))
                    }
                  >
                    <Icon name="trash" size={18} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {suppliersReady && suppliers.length === 0 ? (
            <p className="text-[13px] leading-[1.45] text-quiet">
              Aún no hay proveedores.{" "}
              <button
                type="button"
                className="font-semibold text-brand"
                onClick={onSuppliers}
              >
                Crear proveedor
              </button>
            </p>
          ) : null}
          <fieldset className="flex flex-col gap-2 border-t border-line pt-2">
            <legend className="sr-only">Nueva cuenta por pagar</legend>
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Proveedor de la cuenta"
                className={inputClass}
                value={payable.supplierId}
                onChange={(event) => {
                  setPayable({ ...payable, supplierId: event.target.value });
                  setError(null);
                }}
              >
                <option value="">Proveedor…</option>
                {sortedSuppliers.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.details.name}
                  </option>
                ))}
              </select>
              <input
                aria-label="Saldo de la cuenta"
                inputMode="numeric"
                autoComplete="off"
                placeholder="Saldo"
                className={inputClass}
                value={formatDigits(payable.balance)}
                onChange={(event) => {
                  setPayable({
                    ...payable,
                    balance: digits(event.target.value),
                  });
                  setError(null);
                }}
              />
            </div>
            <label className="flex items-center gap-2 text-[13px]">
              <span className="flex-none text-quiet">Vence (opcional)</span>
              <input
                type="date"
                aria-label="Vencimiento de la cuenta"
                className={inputClass}
                value={payable.dueDate}
                onChange={(event) =>
                  setPayable({ ...payable, dueDate: event.target.value })
                }
              />
            </label>
            <button type="button" className={ghostButton} onClick={addPayable}>
              Agregar cuenta por pagar
            </button>
          </fieldset>
          <fieldset className="flex flex-col gap-2 border-t border-line pt-2">
            <legend className="sr-only">Nuevo anticipo</legend>
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Proveedor del anticipo"
                className={inputClass}
                value={advance.supplierId}
                onChange={(event) => {
                  setAdvance({ ...advance, supplierId: event.target.value });
                  setError(null);
                }}
              >
                <option value="">Proveedor…</option>
                {sortedSuppliers.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.details.name}
                  </option>
                ))}
              </select>
              <input
                aria-label="Monto del anticipo"
                inputMode="numeric"
                autoComplete="off"
                placeholder="Monto"
                className={inputClass}
                value={formatDigits(advance.amount)}
                onChange={(event) => {
                  setAdvance({
                    ...advance,
                    amount: digits(event.target.value),
                  });
                  setError(null);
                }}
              />
            </div>
            <button type="button" className={ghostButton} onClick={addAdvance}>
              Agregar anticipo
            </button>
          </fieldset>
        </section>

        <section aria-labelledby="opening-stock" className={card}>
          <h2 id="opening-stock" className={cardTitle}>
            4 · Stock contado hasta ahora
          </h2>
          {counted.length === 0 ? (
            <p className="text-[13px] text-quiet">
              Aún no se ha contado nada. No es obligatorio.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {counted.map(({ productId, quantity, name }) => (
                <li
                  key={productId}
                  className="flex items-center gap-2 rounded-xl bg-sunk px-3 py-2"
                >
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate text-sm">{name}</strong>
                    <span className="block text-xs text-quiet">
                      {quantity} en Stock
                    </span>
                  </span>
                  <span className="flex min-h-10 w-[45%] flex-none items-center gap-1 rounded-[10px] bg-surface px-2.5">
                    <span className="font-semibold text-faint">$</span>
                    <input
                      aria-label={`Costo unitario de ${name}`}
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="Costo (opcional)"
                      className="h-10 min-w-0 flex-1 bg-transparent text-[14px] outline-0"
                      value={formatDigits(draft.unitCosts[productId] ?? "")}
                      onChange={(event) => {
                        const cost = digits(event.target.value);
                        update((current) => ({
                          ...current,
                          unitCosts: {
                            ...current.unitCosts,
                            [productId]: cost,
                          },
                        }));
                      }}
                    />
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs leading-[1.45] text-quiet">
            {uncounted === 1
              ? "1 producto quedará sin contar"
              : `${uncounted} productos quedarán sin contar`}
            : se pueden vender y se cuentan después. El costo es opcional; sin
            costo, el margen de sus ventas sale desconocido.
          </p>
          <button type="button" className={ghostButton} onClick={onCount}>
            <Icon name="clip" size={18} />
            Contar Stock
          </button>
        </section>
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
        <button
          type="button"
          disabled={saving}
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white disabled:opacity-45"
          onClick={review}
        >
          Confirmar arranque
        </button>
      </footer>
    </>
  );
}

/** The summary she reads before confirming, once and for good. */
function ConfirmSheet({
  draft,
  counted,
  uncounted,
  saving,
  onConfirm,
  onCancel,
}: {
  draft: Draft;
  counted: number;
  uncounted: number;
  saving: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  // Modal, so the screen behind it takes no taps until it closes.
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="confirm-opening-title"
      className="mx-auto mt-auto mb-0 max-h-svh w-full max-w-md overflow-y-auto rounded-t-2xl bg-surface px-4 pt-4 pb-6 text-ink backdrop:bg-ink/40"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <h2 id="confirm-opening-title" className="text-lg font-semibold">
        Confirmar arranque
      </h2>
      <p className="mt-1 text-[13px] leading-[1.45] text-quiet">
        Se confirma una sola vez. Después solo se corrige con correcciones
        ordinarias.
      </p>
      <div className="mt-3 flex flex-col gap-1.5">
        <p className={kv}>
          <span className="text-quiet">Efectivo en caja</span>
          <strong>{formatPesos(Number(draft.cash || 0))}</strong>
        </p>
        <p className={kv}>
          <span className="text-quiet">Separados activos</span>
          <strong>{draft.layaways.length}</strong>
        </p>
        <p className={kv}>
          <span className="text-quiet">Cuentas por pagar / anticipos</span>
          <strong>
            {draft.payables.length} / {draft.advances.length}
          </strong>
        </p>
        <p className={kv}>
          <span className="text-quiet">Productos contados</span>
          <strong>{counted}</strong>
        </p>
        <p className={`${kv} border-t border-line pt-1.5`}>
          <span className="text-quiet">Quedan sin contar</span>
          <strong>{uncounted}</strong>
        </p>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          className="inline-flex min-h-12 items-center justify-center rounded-xl text-[15px] font-semibold text-brand shadow-[inset_0_0_0_1.5px_var(--color-line)]"
          onClick={onCancel}
        >
          Revisar
        </button>
        <button
          type="button"
          disabled={saving}
          className="inline-flex min-h-12 items-center justify-center rounded-xl bg-brand text-[15px] font-semibold text-white disabled:opacity-45"
          onClick={onConfirm}
        >
          Confirmar
        </button>
      </div>
    </dialog>
  );
}

/**
 * Home's reminder of the Opening State, for the Administrator: pending until
 * she confirms it, then what it left counted and uncounted.
 */
export function OpeningStateCard({ onOpen }: { onOpen: () => void }) {
  const { data: confirmed, isReady } = useLiveQuery((q) =>
    q.from({ opening: openingStateCollection }),
  );
  if (!isReady) return null;
  const opening = confirmed[0];
  return (
    <button
      type="button"
      className="flex min-h-14 items-center gap-3 rounded-xl bg-surface px-3.5 py-3 text-left shadow-[0_0_0_1px_var(--color-line)]"
      onClick={onOpen}
    >
      <span
        className={`inline-flex size-9 flex-none items-center justify-center rounded-full ${opening ? "bg-ok-soft text-ok" : "bg-warn-soft text-warn"}`}
      >
        <Icon name={opening ? "check" : "wallet"} size={18} />
      </span>
      <span className="min-w-0 flex-1">
        <strong className="block text-[15px]">
          {opening ? "Arranque confirmado" : "Arranque pendiente"}
        </strong>
        <span className="block text-xs text-quiet">
          {opening
            ? `${opening.counted} contados · ${opening.uncounted} quedaron sin contar`
            : "Efectivo, separados y cuentas · el Stock no es obligatorio"}
        </span>
      </span>
      <Icon name="chev" size={18} />
    </button>
  );
}
