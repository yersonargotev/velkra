import { eq, useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import type { PaymentMethod } from "@velkra/core/cash";
import {
  payablesOverview,
  recordSupplierPayment,
  type RecordSupplierPaymentError,
} from "@velkra/core/purchasing";
import { Icon } from "@velkra/ui/components/icon";
import {
  formatBogotaDateTime,
  formatDigits,
  formatPesos,
} from "@velkra/ui/lib/format";

import { devicePorts } from "../../../adapters/device-ports";
import {
  payablesCollection,
  suppliersCollection,
} from "../../../adapters/purchasing-collection";
import { currentActor } from "../../../adapters/session";
import { transferAccountsCollection } from "../../../adapters/transfer-accounts-collection";

const MESSAGES: Record<RecordSupplierPaymentError["kind"], string> = {
  AdministratorOnly: "Solo un Administrador paga a proveedores.",
  SupplierNotFound: "Elige el proveedor.",
  PayableNotFound: "Esa cuenta no es de este proveedor.",
  PayableSettled: "Esa cuenta ya está pagada. Registra un anticipo.",
  PurchaseVoided: "Esa compra está anulada. Paga la que la reemplaza.",
  AmountNotPositivePesos: "Falta el monto.",
  TransferAccountUnavailable: "Esa cuenta ya no está disponible.",
  PaidByMissing: "Falta quién pagó.",
};

/** The Payable picked, or the advance for products that have not arrived. */
const ADVANCE = "advance";
const CASH = "cash";

const fieldLabel = "mt-[18px] mb-1.5 block text-[13px] font-semibold";
// A legend ignores margins, so it takes the same spacing as padding.
const legendLabel = "block pt-[18px] pb-1.5 text-[13px] font-semibold";
const inputClass =
  "min-h-[46px] w-full rounded-[10px] bg-surface px-3 text-[15px] shadow-[0_0_0_1px_var(--color-line)] outline-0";
const choice =
  "flex min-h-12 w-full flex-col items-start justify-center rounded-xl bg-surface px-3 py-2 text-left shadow-[0_0_0_1px_var(--color-line)] aria-pressed:shadow-[0_0_0_2px_var(--color-brand)]";
const segment =
  "min-h-10 truncate rounded-lg px-1.5 text-[13px] font-semibold aria-pressed:bg-surface aria-pressed:text-brand aria-pressed:shadow-[0_1px_3px_rgba(0,0,0,0.1)]";

/**
 * The Administrator pays a Supplier: toward one of its open Payables, or as
 * a Supplier Advance before the products arrive, from the Register (cash or
 * a Transfer Account, counted in the Daily Close) or outside it, saying who
 * paid. What she pays beyond a Payable's balance is held as an advance.
 */
export function RecordSupplierPayment({
  supplierId: initialSupplier,
  payableId: initialPayable,
  onBack,
  onRecorded,
}: {
  supplierId: string | undefined;
  payableId: string | undefined;
  onBack: () => void;
  /** Receives the confirmation to show, as "Pago registrado · $ 500.000". */
  onRecorded: (notice: string) => void;
}) {
  const { data: suppliers } = useLiveQuery((q) =>
    q.from({ supplier: suppliersCollection }),
  );
  const { data: payables } = useLiveQuery((q) =>
    q.from({ payable: payablesCollection }),
  );
  const { data: accounts } = useLiveQuery((q) =>
    q
      .from({ account: transferAccountsCollection })
      .where(({ account }) => eq(account.active, true))
      .orderBy(({ account }) => account.position, "asc"),
  );
  const [supplierId, setSupplierId] = useState(initialSupplier ?? "");
  const [toward, setToward] = useState(initialPayable ?? "");
  const [amount, setAmount] = useState("");
  const [fromRegister, setFromRegister] = useState(true);
  const [method, setMethod] = useState(CASH);
  const [paidBy, setPaidBy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const sortedSuppliers = suppliers.toSorted((a, b) =>
    a.details.name.localeCompare(b.details.name, "es"),
  );
  const supplierName =
    suppliers.find((s) => s.id === supplierId)?.details.name ?? "";
  // The Supplier's open Payables, soonest due first, as Por pagar lists them.
  const [now] = useState(() => new Date());
  const open = payablesOverview(payables, [], now).payables.filter(
    (p) => p.supplierId === supplierId,
  );
  const payable = open.find((p) => p.id === toward);
  const typed = Number(amount || 0);
  const excess = payable ? Math.max(0, typed - payable.balance) : 0;
  const methods = [{ id: CASH, name: "Efectivo" }, ...accounts];

  function clearError() {
    setError(null);
  }

  async function submit() {
    if (!supplierId) return setError("Elige el proveedor.");
    if (!toward) return setError("Elige qué pagas.");
    setSaving(true);
    const paidWith: PaymentMethod =
      method === CASH ? "cash" : { transferAccountId: method };
    const result = await recordSupplierPayment(devicePorts, currentActor(), {
      supplierId,
      payableId: toward === ADVANCE ? null : toward,
      amount: typed,
      source: fromRegister
        ? { kind: "register", method: paidWith }
        : { kind: "outside", paidBy },
    });
    setSaving(false);
    if (!result.ok) return setError(MESSAGES[result.error.kind]);
    const { payment } = result;
    onRecorded(
      payment.payableId === null
        ? `Anticipo registrado · ${formatPesos(payment.amount)}`
        : payment.advance > 0
          ? `Pago registrado · ${formatPesos(payment.applied)} y anticipo de ${formatPesos(payment.advance)}`
          : `Pago registrado · ${formatPesos(payment.amount)}`,
    );
  }

  return (
    <form
      className="flex min-h-svh flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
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
          <h1 className="text-base font-bold">Pago a proveedor</h1>
          <p className="text-xs text-quiet">
            Una cuenta por pagar o un anticipo
          </p>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 pt-1 pb-5">
        <label className="block">
          <span className={`${fieldLabel} mt-1`}>Proveedor</span>
          <select
            className={inputClass}
            value={supplierId}
            onChange={(event) => {
              setSupplierId(event.target.value);
              setToward("");
              clearError();
            }}
          >
            <option value="">Elige el proveedor</option>
            {sortedSuppliers.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.details.name}
              </option>
            ))}
          </select>
        </label>

        {supplierId ? (
          <fieldset>
            <legend className={legendLabel}>Paga</legend>
            <div className="flex flex-col gap-1.5">
              {open.map((candidate) => (
                <button
                  key={candidate.id}
                  type="button"
                  aria-pressed={toward === candidate.id}
                  className={choice}
                  onClick={() => {
                    setToward(candidate.id);
                    clearError();
                  }}
                >
                  <strong className="text-sm">
                    {candidate.purchaseId === null
                      ? "Saldo inicial del arranque"
                      : `Compra del ${formatBogotaDateTime(candidate.recordedAt)}`}
                  </strong>
                  <span className="text-xs text-quiet">
                    Saldo {formatPesos(candidate.balance)}
                  </span>
                </button>
              ))}
              {open.length === 0 ? (
                <p className="text-[13px] text-quiet">
                  No hay cuentas abiertas con este proveedor.
                </p>
              ) : null}
              <button
                type="button"
                aria-pressed={toward === ADVANCE}
                className={choice}
                onClick={() => {
                  setToward(ADVANCE);
                  clearError();
                }}
              >
                <strong className="text-sm">Anticipo</strong>
                <span className="text-xs text-quiet">
                  La mercancía aún no llega
                </span>
              </button>
            </div>
          </fieldset>
        ) : null}

        <label className="block">
          <span className={fieldLabel}>Monto</span>
          <span className="flex min-h-[60px] items-center gap-1 rounded-[10px] bg-sunk px-3">
            <span className="font-semibold text-faint">$</span>
            <input
              aria-label="Monto del pago"
              inputMode="numeric"
              autoComplete="off"
              placeholder="0"
              className="h-[58px] min-w-0 flex-1 bg-transparent text-[26px] font-semibold tracking-[-0.01em] outline-0"
              value={formatDigits(amount)}
              onChange={(event) => {
                // Twelve digits, up to $ 999.999.999.999, stay exact as integer pesos.
                setAmount(event.target.value.replace(/\D/g, "").slice(0, 12));
                clearError();
              }}
            />
          </span>
        </label>
        {payable ? (
          <p className="mt-1.5 text-xs leading-[1.45] text-quiet">
            {excess > 0
              ? `Se pagan ${formatPesos(payable.balance)} de la cuenta y ${formatPesos(excess)} quedan como anticipo de ${supplierName}.`
              : `Saldo de la cuenta: ${formatPesos(payable.balance)}.`}
          </p>
        ) : toward === ADVANCE ? (
          <p className="mt-1.5 text-xs leading-[1.45] text-quiet">
            Queda como anticipo de {supplierName} hasta que llegue la mercancía.
          </p>
        ) : null}

        <fieldset>
          <legend className={legendLabel}>Pagado desde</legend>
          <div className="grid grid-cols-2 gap-1 rounded-[11px] bg-sunk p-[3px]">
            <button
              type="button"
              aria-pressed={fromRegister}
              className={segment}
              onClick={() => {
                setFromRegister(true);
                clearError();
              }}
            >
              Caja
            </button>
            <button
              type="button"
              aria-pressed={!fromRegister}
              className={segment}
              onClick={() => {
                setFromRegister(false);
                clearError();
              }}
            >
              Fuera de caja
            </button>
          </div>
        </fieldset>
        {fromRegister ? (
          <fieldset>
            <legend className={legendLabel}>Sale de</legend>
            <div className="grid grid-cols-3 gap-1 rounded-[11px] bg-sunk p-[3px]">
              {methods.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={method === option.id}
                  className={segment}
                  onClick={() => {
                    setMethod(option.id);
                    clearError();
                  }}
                >
                  {option.name}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs leading-[1.45] text-quiet">
              Sale de la caja: entra en el cierre del día.
            </p>
          </fieldset>
        ) : (
          <label className="block">
            <span className={fieldLabel}>Quién pagó</span>
            <input
              className={inputClass}
              placeholder="Ej.: Marta, desde su cuenta personal"
              value={paidBy}
              onChange={(event) => {
                setPaidBy(event.target.value);
                clearError();
              }}
            />
            <span className="mt-1.5 block text-xs leading-[1.45] text-quiet">
              No sale de la caja: queda fuera del cierre del día.
            </span>
          </label>
        )}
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
          type="submit"
          disabled={saving}
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white disabled:opacity-45"
        >
          Registrar pago{typed ? ` · ${formatPesos(typed)}` : ""}
        </button>
      </footer>
    </form>
  );
}
