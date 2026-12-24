import { Icon } from "@velkra/ui/components/icon";
import { formatDigits, formatPesos } from "@velkra/ui/lib/format";

import { EvidencePhoto } from "../../cash/record-cash-movement";
import {
  CASH,
  cashPayment,
  digits,
  type Draft,
  type DraftPayment,
  pendingLines,
  quickCash,
  withAmount,
} from "./draft";

const amountBox = "field flex min-h-11 min-w-0 flex-1 items-center gap-1 px-3";
const amountInput =
  "h-11 min-w-0 flex-1 bg-transparent text-[16px] font-semibold outline-0";

/**
 * Step 2 of a Sale: the Customer pays the total in one method, or split
 * across cash and Transfer Accounts with the amounts kept balanced. Cash
 * received shows the change, which is not recorded; a transfer may carry a
 * photo of its evidence. A line delivered later names the Customer who
 * receives it.
 */
export function PaymentStep({
  draft,
  total,
  summary,
  methods,
  customers,
  onNewCustomer,
  error,
  saving,
  onDraft,
  onError,
  onConfirm,
}: {
  draft: Draft;
  total: number;
  /** The products and discounts, as one line. */
  summary: string;
  /** Cash, then each active Transfer Account. */
  methods: { id: string; name: string }[];
  /** Customers who can receive a Pending Delivery, by name. */
  customers: { id: string; name: string; phone: string }[];
  /** Records a new Customer, keeping the draft. */
  onNewCustomer: () => void;
  error: string | null;
  saving: boolean;
  onDraft: (draft: Draft) => void;
  onError: (message: string) => void;
  onConfirm: () => void;
}) {
  const { payments } = draft;
  const multi = payments.length > 1;
  const paid = payments.reduce((sum, payment) => sum + payment.amount, 0);
  const left = total - paid;
  const cash = cashPayment(draft);
  const received = Number(draft.received || 0);
  const nameOf = (id: string) =>
    methods.find((method) => method.id === id)?.name ?? "Cuenta";

  function setPayments(next: DraftPayment[]) {
    onDraft({
      ...draft,
      payments: next,
      // Change is counted only on cash.
      received: next.some((p) => p.method === CASH) ? draft.received : "",
    });
  }

  function change(index: number, next: Partial<DraftPayment>) {
    setPayments(
      payments.map((payment, i) =>
        i === index ? { ...payment, ...next } : payment,
      ),
    );
  }

  const later = pendingLines(draft);

  const unused = methods.find(
    (method) => !payments.some((payment) => payment.method === method.id),
  );

  return (
    <>
      <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 pt-1 pb-5">
        <p className="flex flex-col items-center rounded-2xl bg-tag px-4 pt-3 pb-4 text-center">
          <span
            aria-hidden="true"
            className="mb-2 size-3 rounded-full bg-paper"
          />
          <span className="text-[13px] font-medium">Total a cobrar</span>
          <strong className="text-[44px] leading-[1.1] font-price">
            {formatPesos(total)}
          </strong>
          <small className="text-xs">{summary}</small>
        </p>

        {draft.authorization ? (
          <p className="flex items-center gap-2 rounded-xl bg-ok-soft px-3.5 py-2.5 text-[13px] font-medium text-ok">
            <Icon name="shield" size={18} />
            Descuento autorizado por {
              draft.authorization.administratorName
            } · {draft.authorization.authorization.reason}
          </p>
        ) : null}

        {payments.map((payment, index) => {
          const name = nameOf(payment.method);
          return (
            <fieldset
              key={payment.method}
              className="flex flex-col gap-2 rounded-xl bg-surface p-3 shadow-[0_0_0_1px_var(--color-line)]"
            >
              <legend className="sr-only">Forma de pago {index + 1}</legend>
              <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-lg bg-sunk p-[3px]">
                {methods.map((method) => (
                  <button
                    key={method.id}
                    type="button"
                    aria-pressed={payment.method === method.id}
                    disabled={payments.some(
                      (other, k) => k !== index && other.method === method.id,
                    )}
                    className="min-h-10 truncate rounded-lg px-1.5 text-[13px] font-semibold disabled:opacity-35 aria-pressed:bg-surface aria-pressed:text-brand aria-pressed:shadow-[0_1px_3px_rgba(0,0,0,0.1)]"
                    onClick={() =>
                      change(index, {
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
                      onChange={(event) =>
                        setPayments(
                          withAmount(
                            payments,
                            index,
                            Number(digits(event.target.value) || 0),
                            total,
                          ),
                        )
                      }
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
                          ? rest.map((p) => ({ ...p, amount: total }))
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
                  onChange={(photo) => change(index, { evidencePhoto: photo })}
                  onError={onError}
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

        {cash && cash.amount > 0 ? (
          <section
            aria-label="Efectivo"
            className="rounded-xl bg-surface p-3 shadow-[0_0_0_1px_var(--color-line)]"
          >
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-semibold">
                ¿Con cuánto paga en efectivo?
              </span>
              <span className={amountBox}>
                <span className="font-semibold text-faint">$</span>
                <input
                  aria-label="Efectivo recibido"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder={formatDigits(String(cash.amount))}
                  className={amountInput}
                  value={formatDigits(draft.received)}
                  onChange={(event) =>
                    onDraft({ ...draft, received: digits(event.target.value) })
                  }
                />
              </span>
            </label>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {quickCash(cash.amount).map((amount) => (
                <button
                  key={amount}
                  type="button"
                  aria-pressed={draft.received !== "" && received === amount}
                  className="min-h-9 rounded-full bg-surface px-[13px] text-[13px] font-semibold shadow-[0_0_0_1px_var(--color-line)] aria-pressed:bg-brand aria-pressed:text-white aria-pressed:shadow-none"
                  onClick={() =>
                    onDraft({ ...draft, received: String(amount) })
                  }
                >
                  {amount === cash.amount ? "Exacto" : formatPesos(amount)}
                </button>
              ))}
            </div>
            {draft.received === "" ? null : received >= cash.amount ? (
              <p className="mt-3 flex items-center justify-between rounded-xl bg-ok-soft px-3.5 py-2.5 text-ok">
                <span className="text-[13px] font-semibold">Vuelto</span>
                <strong className="text-lg">
                  {formatPesos(received - cash.amount)}
                </strong>
              </p>
            ) : (
              <p className="mt-3 rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad">
                Faltan {formatPesos(cash.amount - received)} en efectivo.
              </p>
            )}
            <p className="mt-2 text-xs leading-[1.45] text-quiet">
              El vuelto se muestra para entregarlo; no queda registrado.
            </p>
          </section>
        ) : null}

        {later.length > 0 ? (
          <section
            aria-labelledby="delivery-title"
            className="flex flex-col gap-2 rounded-xl bg-surface p-3 shadow-[0_0_0_1px_var(--color-line)]"
          >
            <h2
              id="delivery-title"
              className="flex items-center gap-2 text-[13px] font-semibold"
            >
              <Icon name="truck" size={18} />
              Se entrega después: {later.map((line) => line.name).join(", ")}.
            </h2>
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] text-quiet">
                Cliente que recibe la entrega
              </span>
              <select
                aria-label="Cliente"
                className="min-h-11 field px-3 text-[15px] font-semibold"
                value={draft.customerId ?? ""}
                onChange={(event) =>
                  onDraft({ ...draft, customerId: event.target.value || null })
                }
              >
                <option value="">Elige el cliente</option>
                {customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name} · {customer.phone}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl text-[14px] font-semibold text-brand shadow-[inset_0_0_0_1.5px_var(--color-line)]"
              onClick={onNewCustomer}
            >
              <Icon name="plus" size={18} />
              Nuevo cliente
            </button>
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
        <button
          type="button"
          disabled={saving}
          // Stays tappable while unbalanced, so the tap says what is missing.
          data-ready={left === 0}
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white data-[ready=false]:opacity-45"
          onClick={onConfirm}
        >
          Confirmar venta · {formatPesos(total)}
        </button>
      </footer>
    </>
  );
}
