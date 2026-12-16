import { eq, useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import {
  type Installment,
  type Layaway,
  layawayState,
  recordInstallment,
  type RecordInstallmentError,
} from "@velkra/core/layaways";
import { Icon } from "@velkra/ui/components/icon";
import { formatDigits, formatPesos } from "@velkra/ui/lib/format";

import { customersCollection } from "../../../adapters/customers-collection";
import { devicePorts } from "../../../adapters/device-ports";
import { layawaysCollection } from "../../../adapters/layaways-collection";
import { productsCollection } from "../../../adapters/products-collection";
import { currentActor } from "../../../adapters/session";
import { transferAccountsCollection } from "../../../adapters/transfer-accounts-collection";
import { EvidencePhoto } from "../../cash/record-cash-movement";
import { InstallmentReceipt } from "../installment-receipt";
import { LayawaySummary } from "../layaway-summary";
import {
  methodName,
  productsLine,
  receiptNumberOf,
} from "../layaway-summary/labels";

const MESSAGES: Record<
  Exclude<RecordInstallmentError["kind"], "InstallmentExceedsBalance">,
  string
> = {
  LayawayNotFound: "Ese separado no existe en este teléfono.",
  LayawayPaidInFull: "El separado ya está pagado por completo.",
  LayawayCancelled: "El separado está cancelado: no recibe abonos.",
  NoPayments: "Falta el valor del abono.",
  PaymentNotPositivePesos: "Cada forma de pago necesita un monto.",
  PaymentMethodRepeated: "Cada forma de pago va una sola vez.",
  TransferAccountUnavailable: "Esa cuenta ya no está disponible.",
  EvidenceOnCash: "El comprobante va solo con transferencias.",
  PhotoInvalid: "La foto no se pudo guardar. Tómala de nuevo.",
};

function message(error: RecordInstallmentError) {
  if (error.kind === "InstallmentExceedsBalance")
    return `El abono supera el saldo (${formatPesos(error.balance)}).`;
  return MESSAGES[error.kind];
}

/** A payment method in the draft: cash, or a Transfer Account's id. */
const CASH = "cash";

type DraftPayment = {
  method: string;
  amount: number;
  evidencePhoto: string | null;
};

/** Typed money as digits only, twelve at most, which stay exact as integer pesos. */
function digits(value: string) {
  return value.replace(/\D/g, "").slice(0, 12);
}

/**
 * The payments after one amount is typed. With several, another one takes
 * what is left so they keep adding up to the Installment: the last, or the
 * first when the last is the one typed.
 */
function withAmount(
  payments: DraftPayment[],
  index: number,
  amount: number,
  total: number,
): DraftPayment[] {
  const balancing =
    payments.length < 2
      ? -1
      : index === payments.length - 1
        ? 0
        : payments.length - 1;
  const others = payments.reduce(
    (sum, payment, i) =>
      i === balancing ? sum : sum + (i === index ? amount : payment.amount),
    0,
  );
  return payments.map((payment, i) => {
    if (i === index) return { ...payment, amount };
    if (i === balancing)
      return { ...payment, amount: Math.max(0, total - others) };
    return payment;
  });
}

/** Quick amounts: round sums within the balance, then the whole balance. */
function quickAmounts(balance: number) {
  return [
    ...new Set([50_000, 100_000, 200_000, balance].filter((v) => v <= balance)),
  ];
}

const amountBox =
  "flex min-h-11 min-w-0 flex-1 items-center gap-1 rounded-[10px] bg-sunk px-3";
const amountInput =
  "h-11 min-w-0 flex-1 bg-transparent text-[16px] font-semibold outline-0";
const headerButton =
  "inline-flex size-11 items-center justify-center rounded-xl text-ink";

/**
 * An Installment on a Layaway: any amount up to its balance, paid in one
 * method or split across cash and Transfer Accounts, with transfer evidence.
 * Once recorded, its numbered Installment Receipt prints or shares as a PDF.
 * An Expired Layaway still takes it, keeping its hold date.
 */
export function RecordInstallment({
  layawayId,
  onBack,
  onHome,
}: {
  layawayId: string;
  onBack: () => void;
  onHome: () => void;
}) {
  const { data: layaways, isReady } = useLiveQuery((q) =>
    q.from({ layaway: layawaysCollection }),
  );
  const { data: customers } = useLiveQuery((q) =>
    q.from({ customer: customersCollection }),
  );
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const { data: accounts } = useLiveQuery((q) =>
    q
      .from({ account: transferAccountsCollection })
      .where(({ account }) => eq(account.active, true))
      .orderBy(({ account }) => account.position, "asc"),
  );
  const methods = [
    { id: CASH, name: "Efectivo" },
    ...accounts.map(({ id, name }) => ({ id, name })),
  ];
  const [now] = useState(() => new Date());
  const [amount, setAmount] = useState("");
  const [payments, setPayments] = useState<DraftPayment[]>([
    { method: CASH, amount: 0, evidencePhoto: null },
  ]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [recorded, setRecorded] = useState<{
    layaway: Layaway;
    installment: Installment;
  } | null>(null);
  const layaway = layaways.find(({ id }) => id === layawayId);
  const customer = customers.find(({ id }) => id === layaway?.customerId);
  const customerName = customer?.details?.name ?? "Cliente";
  const names = new Map(
    products.map((product) => [product.id, product.details.name]),
  );

  const header = (title: string, back: boolean) => (
    <header className="grid grid-cols-[44px_1fr_44px] items-center px-2 pt-0.5 pb-2">
      {back ? (
        <button
          type="button"
          aria-label="Volver"
          className={headerButton}
          onClick={onBack}
        >
          <Icon name="back" />
        </button>
      ) : (
        <span />
      )}
      <div className="text-center">
        <h1 className="text-base font-bold">{title}</h1>
        <p className="text-xs text-quiet">{customerName}</p>
      </div>
    </header>
  );

  if (recorded)
    return (
      <div className="flex min-h-svh flex-col">
        {header("Abono registrado", false)}
        <div className="flex flex-1 flex-col gap-3 px-4 pt-4 pb-5">
          <output className="flex flex-col items-center gap-2 text-center">
            <span className="grid size-16 place-items-center rounded-full bg-ok-soft text-ok">
              <Icon name="check" size={32} />
            </span>
            <strong className="text-[22px]">
              Abono registrado · {formatPesos(recorded.installment.amount)}
            </strong>
            <span className="text-[13px] text-quiet">
              Recibo {receiptNumberOf(recorded.installment)} ·{" "}
              {recorded.installment.payments
                .map(({ method }) => methodName(method))
                .join(" + ")}
            </span>
            <span className="text-[13px] font-semibold">
              {recorded.installment.balance > 0
                ? `Saldo ${formatPesos(recorded.installment.balance)}`
                : "Separado pagado por completo"}
            </span>
          </output>
          <InstallmentReceipt
            layaway={recorded.layaway}
            installment={recorded.installment}
          />
        </div>
        <footer className="sticky bottom-0 flex flex-col gap-2 border-t border-line bg-surface px-4 pt-3 pb-4">
          <button
            type="button"
            className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white"
            onClick={onBack}
          >
            Ver separado
          </button>
          <button
            type="button"
            className="inline-flex min-h-12 w-full items-center justify-center rounded-xl px-[18px] text-[15px] font-semibold text-brand"
            onClick={onHome}
          >
            Ir al inicio
          </button>
        </footer>
      </div>
    );

  if (!layaway)
    return (
      <div className="flex min-h-svh flex-col">
        {header("Abono a separado", true)}
        {isReady ? (
          <p className="px-4 py-5 text-center text-[13px] text-quiet">
            Ese separado no existe en este teléfono.
          </p>
        ) : null}
      </div>
    );

  const typed = Number(amount || 0);
  const balance = layaway.balance;
  const multi = payments.length > 1;
  const paid = payments.reduce((sum, p) => sum + p.amount, 0);
  const left = typed - paid;
  const nameOf = (id: string) =>
    methods.find((method) => method.id === id)?.name ?? "Cuenta";
  const unused = methods.find(
    (method) => !payments.some((payment) => payment.method === method.id),
  );

  function setTyped(next: string) {
    setAmount(next);
    setError(null);
    const value = Number(next || 0);
    setPayments(
      payments.length === 1
        ? payments.map((p) => ({ ...p, amount: value }))
        : withAmount(payments, 0, payments[0]?.amount ?? 0, value),
    );
  }

  function changePayment(index: number, next: Partial<DraftPayment>) {
    setError(null);
    setPayments(
      payments.map((payment, i) =>
        i === index ? { ...payment, ...next } : payment,
      ),
    );
  }

  async function confirm() {
    if (typed <= 0) {
      setError("Falta el valor del abono.");
      return;
    }
    if (typed > balance) {
      setError(`El abono supera el saldo (${formatPesos(balance)}).`);
      return;
    }
    if (left !== 0) {
      setError(
        left > 0
          ? `Faltan ${formatPesos(left)} por asignar.`
          : `Sobran ${formatPesos(-left)}.`,
      );
      return;
    }
    setSaving(true);
    const result = await recordInstallment(devicePorts, currentActor(), {
      layawayId,
      payments: payments.map((payment) => ({
        method:
          payment.method === CASH
            ? "cash"
            : { transferAccountId: payment.method },
        amount: payment.amount,
        evidencePhoto: payment.method === CASH ? null : payment.evidencePhoto,
      })),
    });
    setSaving(false);
    if (result.ok)
      setRecorded({ layaway: result.layaway, installment: result.installment });
    else setError(message(result.error));
  }

  return (
    <div className="flex min-h-svh flex-col">
      {header("Abono a separado", true)}
      <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 pt-1 pb-5">
        <LayawaySummary
          layaway={layaway}
          state={layawayState(layaway, now)}
          customerName={customerName}
          products={productsLine(layaway, (id) => names.get(id) ?? "Producto")}
        />
        {balance > 0 ? (
          <>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-semibold">
                Valor del abono
              </span>
              <span className={amountBox}>
                <span className="font-semibold text-faint">$</span>
                <input
                  aria-label="Valor del abono"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="0"
                  className={amountInput}
                  value={formatDigits(amount)}
                  onChange={(event) => setTyped(digits(event.target.value))}
                />
              </span>
            </label>
            <div className="flex flex-wrap gap-1.5">
              {quickAmounts(balance).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={typed === value}
                  className="min-h-9 rounded-full bg-surface px-[13px] text-[13px] font-semibold shadow-[0_0_0_1px_var(--color-line)] aria-pressed:bg-brand aria-pressed:text-white aria-pressed:shadow-none"
                  onClick={() => setTyped(String(value))}
                >
                  {value === balance ? "Todo el saldo" : formatPesos(value)}
                </button>
              ))}
            </div>
            {typed > balance ? (
              <p className="rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad">
                El abono supera el saldo.
              </p>
            ) : typed > 0 && typed === balance ? (
              <p className="flex items-center gap-2 rounded-xl bg-ok-soft px-3.5 py-2.5 text-[13px] font-medium text-ok">
                <Icon name="check" size={18} />
                Con este abono queda pagado por completo.
              </p>
            ) : null}

            <h2 className="text-[13px] font-semibold">Forma de pago</h2>
            {payments.map((payment, index) => {
              const name = nameOf(payment.method);
              return (
                <fieldset
                  key={payment.method}
                  className="flex flex-col gap-2 rounded-xl bg-surface p-3 shadow-[0_0_0_1px_var(--color-line)]"
                >
                  <legend className="sr-only">Forma de pago {index + 1}</legend>
                  <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-[11px] bg-sunk p-[3px]">
                    {methods.map((method) => (
                      <button
                        key={method.id}
                        type="button"
                        aria-pressed={payment.method === method.id}
                        disabled={payments.some(
                          (other, k) =>
                            k !== index && other.method === method.id,
                        )}
                        className="min-h-10 truncate rounded-lg px-1.5 text-[13px] font-semibold disabled:opacity-35 aria-pressed:bg-surface aria-pressed:text-brand aria-pressed:shadow-[0_1px_3px_rgba(0,0,0,0.1)]"
                        onClick={() =>
                          changePayment(index, {
                            method: method.id,
                            evidencePhoto: null,
                          })
                        }
                      >
                        {method.name}
                      </button>
                    ))}
                  </div>
                  {multi ? (
                    <div className="flex items-center gap-2">
                      <span className={amountBox}>
                        <span className="font-semibold text-faint">$</span>
                        <input
                          aria-label={`Monto en ${name}`}
                          inputMode="numeric"
                          autoComplete="off"
                          placeholder="0"
                          className={amountInput}
                          value={formatDigits(String(payment.amount || ""))}
                          onChange={(event) => {
                            setError(null);
                            setPayments(
                              withAmount(
                                payments,
                                index,
                                Number(digits(event.target.value) || 0),
                                typed,
                              ),
                            );
                          }}
                        />
                      </span>
                      <button
                        type="button"
                        aria-label={`Quitar ${name}`}
                        className="inline-flex size-10 flex-none items-center justify-center rounded-lg text-quiet"
                        onClick={() => {
                          const rest = payments.filter((_, i) => i !== index);
                          setPayments(
                            rest.length === 1
                              ? rest.map((p) => ({ ...p, amount: typed }))
                              : rest,
                          );
                        }}
                      >
                        <Icon name="x" size={16} />
                      </button>
                    </div>
                  ) : null}
                  {payment.method === CASH ? null : (
                    <EvidencePhoto
                      photo={payment.evidencePhoto}
                      subject={`del comprobante de ${name}`}
                      onChange={(photo) =>
                        changePayment(index, { evidencePhoto: photo })
                      }
                      onError={setError}
                    />
                  )}
                </fieldset>
              );
            })}
            {multi ? (
              <p className="flex items-center justify-between text-[13px]">
                <span className="text-quiet">Asignado {formatPesos(paid)}</span>
                {left === 0 ? (
                  <span className="rounded-full bg-ok-soft px-2 text-[12px] leading-5 font-semibold text-ok">
                    Completo
                  </span>
                ) : (
                  <span className="rounded-full bg-bad-soft px-2 text-[12px] leading-5 font-semibold text-bad">
                    {left > 0
                      ? `Faltan ${formatPesos(left)}`
                      : `Sobran ${formatPesos(-left)}`}
                  </span>
                )}
              </p>
            ) : null}
            {unused ? (
              <button
                type="button"
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl text-[14px] font-semibold text-brand shadow-[inset_0_0_0_1.5px_var(--color-line)]"
                onClick={() =>
                  setPayments([
                    ...payments,
                    { method: unused.id, amount: 0, evidencePhoto: null },
                  ])
                }
              >
                <Icon name="plus" size={18} />
                Dividir el pago
              </button>
            ) : null}
          </>
        ) : null}
      </div>

      {balance > 0 ? (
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
            // Stays tappable while incomplete, so the tap says what is missing.
            data-ready={typed > 0 && typed <= balance && left === 0}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white data-[ready=false]:opacity-45"
            onClick={() => void confirm()}
          >
            Registrar abono{typed > 0 ? ` · ${formatPesos(typed)}` : ""}
          </button>
        </footer>
      ) : null}
    </div>
  );
}
