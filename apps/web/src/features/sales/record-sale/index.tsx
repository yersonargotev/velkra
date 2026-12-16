import { eq, useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import { byName } from "@velkra/core/customers";
import {
  discountPercent,
  recordSale,
  type RecordSaleError,
  type Sale,
} from "@velkra/core/sales";
import { Icon } from "@velkra/ui/components/icon";
import { formatPesos } from "@velkra/ui/lib/format";

import { customersCollection } from "../../../adapters/customers-collection";
import { devicePorts } from "../../../adapters/device-ports";
import { discountLimitCollection } from "../../../adapters/discount-limit-collection";
import { productsCollection } from "../../../adapters/products-collection";
import { currentActor, useSession } from "../../../adapters/session";
import { transferAccountsCollection } from "../../../adapters/transfer-accounts-collection";
import {
  AuthorizationSheet,
  type GrantedAuthorization,
} from "../../access/authorize";
import { RecordCustomer } from "../../customers/record-customer";
import { FiscalDocumentReference } from "../fiscal-document-reference";
import { SalesReceipt } from "../sales-receipt";
import { methodName, salesReceiptNumber } from "../sales-receipt/receipt";
import {
  balanceProblem,
  CASH,
  cashPayment,
  type Draft,
  draftDiscounts,
  type DraftLine,
  draftTotal,
  emptyDraft,
  formatPercent,
  linePrice,
  linesBeyondLimit,
  missingSerial,
  paymentProblem,
  pendingLines,
  saleInput,
  startingPayments,
  unitCount,
  unitsLabel,
} from "./draft";
import { PaymentStep } from "./payment-step";
import { ProductsStep } from "./products-step";

const MESSAGES: Record<
  Exclude<
    RecordSaleError["kind"],
    "PaymentsDoNotMatchTotal" | "SerialRepeated" | "SerialAlreadySold"
  >,
  string
> = {
  NoLines: "Añade al menos un producto.",
  QuantityNotWholeNumber: "Cada cantidad es un número entero.",
  PriceNotPositivePesos: "Hay un precio en cero.",
  ProductNotFound: "Un producto de la venta no existe en este teléfono.",
  ReferencePriceMissing:
    "Un producto no tiene precio de referencia: el Administrador debe fijarlo.",
  DiscountBeyondLimit:
    "Un descuento supera el tope: vuelve a productos y pide Autorización.",
  SerialRequired: "Cada unidad serializada necesita su serial.",
  MoreSerialsThanUnits: "Hay más seriales que unidades.",
  ProductNotSerialized: "Un producto de la venta no lleva serial.",
  NoPayments: "Falta la forma de pago.",
  PaymentNotPositivePesos: "Cada forma de pago necesita un monto.",
  PaymentMethodRepeated: "Cada forma de pago va una sola vez.",
  TransferAccountUnavailable: "Esa cuenta ya no está disponible.",
  EvidenceOnCash: "El comprobante va solo con transferencias.",
  PhotoInvalid: "La foto no se pudo guardar. Tómala de nuevo.",
  CustomerRequired: "Elige el cliente que recibe la entrega.",
  CustomerNotFound: "Ese cliente no existe en este teléfono.",
  CustomerAnonymized: "Ese cliente fue anonimizado: elige otro.",
};

function message(error: RecordSaleError) {
  if (error.kind === "PaymentsDoNotMatchTotal")
    return balanceProblem(error.total, error.paid);
  if (error.kind === "SerialRepeated")
    return `El serial ${error.serial} está dos veces en la venta.`;
  if (error.kind === "SerialAlreadySold")
    return `El serial ${error.serial} ya se vendió en otra venta.`;
  return MESSAGES[error.kind];
}

type Step =
  | { name: "products" }
  | { name: "payment" }
  | { name: "confirmed"; sale: Sale; change: number };

const STEPS = {
  products: "Paso 1 de 3 · Productos",
  payment: "Paso 2 de 3 · Forma de pago",
  confirmed: "Paso 3 de 3 · Recibo",
};

/** Usual reasons for a Discount beyond the Discount Limit. */
const DISCOUNT_REASONS = [
  "Cliente frecuente",
  "Producto con detalle",
  "Pago de contado",
  "Igualar precio",
];

const headerButton =
  "inline-flex size-11 items-center justify-center rounded-xl text-ink";

/**
 * A Sale with the Variant A assistant: Sale Lines by search at agreed unit
 * prices, then payment in cash and any Transfer Accounts, confirmed only
 * when the payments exactly equal the total. A Seller's lines beyond the
 * Discount Limit go to payment only once an Administrator authorizes them in
 * person. Until then it is a draft that records nothing; once confirmed, the
 * next Sale is one tap away.
 */
export function RecordSale({
  onHome,
  onOpenSale,
}: {
  /** Leaves for Home, with a notice when there is one. */
  onHome: (notice?: string) => void;
  /** Opens the recorded Sale, where the Administrator sees its margin. */
  onOpenSale: (saleId: string) => void;
}) {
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
  const { data: knownCustomers } = useLiveQuery((q) =>
    q.from({ customer: customersCollection }),
  );
  const customers = knownCustomers
    .toSorted(byName)
    .flatMap(({ id, details }) =>
      details ? [{ id, name: details.name, phone: details.phone }] : [],
    );
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [step, setStep] = useState<Step>({ name: "products" });
  const [error, setError] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [authorizing, setAuthorizing] = useState(false);
  const { data: limits } = useLiveQuery((q) =>
    q.from({ limit: discountLimitCollection }),
  );
  const limit = limits[0]?.percent ?? 0;
  // The Administrator's own Discounts need no Authorization.
  const role = useSession()?.actor.role;
  const isSeller = role === "seller";
  const isAdministrator = role === "administrator";
  const beyondLimit = isSeller ? linesBeyondLimit(draft.lines, limit) : [];
  const total = draftTotal(draft.lines);
  const discounts = draftDiscounts(draft.lines);
  const summary = `${unitsLabel(unitCount(draft.lines))}${discounts ? ` · descuentos ${formatPesos(discounts)}` : ""}`;

  function update(next: Draft) {
    setDraft(next);
    setError(null);
  }

  function charge() {
    if (draft.lines.length === 0) {
      setError(MESSAGES.NoLines);
      return;
    }
    if (draft.lines.some((line) => linePrice(line) <= 0)) {
      setError(MESSAGES.PriceNotPositivePesos);
      return;
    }
    const lacking = missingSerial(draft.lines);
    if (lacking) {
      setError(`Falta el serial de ${lacking}.`);
      return;
    }
    if (beyondLimit.length > 0 && !draft.authorization) {
      setAuthorizing(true);
      return;
    }
    toPayment(draft);
  }

  function toPayment(next: Draft) {
    update({ ...next, payments: startingPayments(next.payments, total) });
    setStep({ name: "payment" });
  }

  function authorized(authorization: GrantedAuthorization) {
    setAuthorizing(false);
    toPayment({ ...draft, authorization });
  }

  async function confirm() {
    const problem = paymentProblem(draft, total);
    if (problem) {
      setError(problem);
      return;
    }
    if (pendingLines(draft).length > 0 && draft.customerId === null) {
      setError(MESSAGES.CustomerRequired);
      return;
    }
    setSaving(true);
    const actor = currentActor();
    const result = await recordSale(
      devicePorts,
      draft.authorization
        ? { ...actor, authorization: draft.authorization.authorization }
        : actor,
      saleInput(draft),
    );
    setSaving(false);
    if (!result.ok) {
      setError(message(result.error));
      return;
    }
    const cash = cashPayment(draft);
    setStep({
      name: "confirmed",
      sale: result.sale,
      change:
        cash && draft.received !== ""
          ? Number(draft.received) - cash.amount
          : 0,
    });
    setDraft(emptyDraft);
  }

  function startOver() {
    setDraft(emptyDraft);
    setError(null);
    setDiscarding(false);
    setStep({ name: "products" });
  }

  function discard() {
    if (draft.lines.length === 0) onHome();
    else setDiscarding(true);
  }

  if (addingCustomer)
    return (
      <RecordCustomer
        onBack={() => setAddingCustomer(false)}
        onRecorded={(customer) => {
          update({ ...draft, customerId: customer.id });
          setAddingCustomer(false);
        }}
      />
    );

  return (
    <div className="flex min-h-svh flex-col">
      <header className="grid grid-cols-[44px_1fr_44px] items-center px-2 pt-0.5 pb-2">
        {step.name === "products" ? (
          <button
            type="button"
            aria-label="Descartar venta"
            className={headerButton}
            onClick={discard}
          >
            <Icon name="x" />
          </button>
        ) : step.name === "payment" ? (
          <button
            type="button"
            aria-label="Volver a productos"
            className={headerButton}
            onClick={() => {
              setError(null);
              setStep({ name: "products" });
            }}
          >
            <Icon name="back" />
          </button>
        ) : (
          <span />
        )}
        <div className="text-center">
          <h1 className="text-base font-bold">
            {step.name === "confirmed"
              ? "Venta confirmada"
              : step.name === "payment"
                ? "Cobro"
                : "Nueva venta"}
          </h1>
          <p className="text-xs text-quiet">{STEPS[step.name]}</p>
        </div>
      </header>

      {discarding ? (
        <section
          role="alertdialog"
          aria-labelledby="discard-title"
          aria-describedby="discard-detail"
          className="mx-4 mb-3 rounded-xl bg-surface p-4 shadow-[0_0_0_1px_var(--color-line)]"
        >
          <h2 id="discard-title" className="text-[15px] font-semibold">
            ¿Descartar la venta?
          </h2>
          <p id="discard-detail" className="mt-1 text-[13px] text-quiet">
            Se quitan sus productos y no se registra nada.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              className="min-h-11 flex-1 rounded-xl bg-sunk px-3 text-[14px] font-semibold"
              onClick={() => setDiscarding(false)}
            >
              Seguir vendiendo
            </button>
            <button
              type="button"
              className="min-h-11 flex-1 rounded-xl bg-bad px-3 text-[14px] font-semibold text-white"
              onClick={() => onHome("Venta descartada. No se registró nada.")}
            >
              Descartar
            </button>
          </div>
        </section>
      ) : null}

      {authorizing ? (
        <AuthorizationSheet
          title={
            limit === 0
              ? "Este descuento pide Autorización"
              : `Este descuento supera el tope del ${limit} %`
          }
          reasons={DISCOUNT_REASONS}
          cancelLabel="Volver a la venta"
          onAuthorized={authorized}
          onCancel={() => setAuthorizing(false)}
        >
          <ul className="flex flex-col gap-1.5">
            {beyondLimit.map((line) => (
              <BeyondLimit key={line.productId} line={line} />
            ))}
          </ul>
        </AuthorizationSheet>
      ) : null}

      {step.name === "products" ? (
        <ProductsStep
          lines={draft.lines}
          beyondLimit={new Set(beyondLimit.map((line) => line.productId))}
          authorized={draft.authorization !== null}
          error={error}
          // Changed lines need a new Authorization.
          onLines={(lines) => update({ ...draft, lines, authorization: null })}
          onCharge={charge}
        />
      ) : step.name === "payment" ? (
        <PaymentStep
          draft={draft}
          total={total}
          summary={summary}
          methods={methods}
          customers={customers}
          onNewCustomer={() => setAddingCustomer(true)}
          error={error}
          saving={saving}
          onDraft={update}
          onError={setError}
          onConfirm={() => void confirm()}
        />
      ) : (
        <Confirmed
          sale={step.sale}
          change={step.change}
          onSale={(sale) => setStep({ ...step, sale })}
          onNewSale={startOver}
          onHome={() => onHome()}
          onOpenSale={
            isAdministrator ? () => onOpenSale(step.sale.id) : undefined
          }
        />
      )}
    </div>
  );
}

/** A line beyond the Discount Limit: its Reference Price, agreed price, and Discount. */
function BeyondLimit({ line }: { line: DraftLine }) {
  const price = linePrice(line);
  return (
    <li className="flex items-center gap-3 rounded-xl bg-sunk px-3 py-2">
      <span className="min-w-0 flex-1">
        <strong className="block truncate text-sm">{line.name}</strong>
        <span className="block text-xs text-quiet">
          <s>{formatPesos(line.referencePrice)}</s> → {formatPesos(price)}
        </span>
      </span>
      <span className="rounded-full bg-warn-soft px-2 text-[12px] leading-5 font-semibold text-warn">
        −{formatPercent(discountPercent(line.referencePrice, price))} %
      </span>
    </li>
  );
}

/**
 * Step 3: the Sale is recorded with its Sales Receipt to print or share, and
 * its optional Fiscal Document Reference; the next Customer is one tap away.
 */
function Confirmed({
  sale,
  change,
  onSale,
  onNewSale,
  onHome,
  onOpenSale,
}: {
  sale: Sale;
  change: number;
  /** The Sale changed, as when its Fiscal Document Reference is added. */
  onSale: (sale: Sale) => void;
  onNewSale: () => void;
  onHome: () => void;
  /** Opens the Sale with its costs and margin; the Administrator's only. */
  onOpenSale: (() => void) | undefined;
}) {
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const paidWith = sale.payments
    .map(({ method }) => methodName(method))
    .join(" + ");
  const later = sale.lines
    .filter((line) => line.pendingDelivery)
    .map(
      (line) =>
        products.find((product) => product.id === line.productId)?.details
          .name ?? "Producto",
    );
  return (
    <>
      <div className="flex flex-1 flex-col gap-3 px-4 pt-4 pb-5">
        <output className="flex flex-col items-center gap-2 text-center">
          <span className="grid size-16 place-items-center rounded-full bg-ok-soft text-ok">
            <Icon name="check" size={32} />
          </span>
          <strong className="text-[22px]">
            Venta registrada · {formatPesos(sale.total)}
          </strong>
          <span className="text-[13px] text-quiet">
            Recibo {salesReceiptNumber(sale)} · {paidWith}
          </span>
        </output>
        {change > 0 ? (
          <p className="flex items-center justify-between rounded-xl bg-ok-soft px-3.5 py-2.5 text-ok">
            <span className="text-[13px] font-semibold">Entregar vuelto</span>
            <strong className="text-lg">{formatPesos(change)}</strong>
          </p>
        ) : null}
        {later.length > 0 ? (
          <p className="flex items-center gap-2 rounded-xl bg-sunk px-3.5 py-2.5 text-[13px] font-semibold">
            <Icon name="truck" size={18} />
            Pendiente de entrega: {later.join(", ")}.
          </p>
        ) : null}
        <SalesReceipt sale={sale} />
        <FiscalDocumentReference sale={sale} onAdded={onSale} />
        {onOpenSale ? (
          <button
            type="button"
            className="inline-flex min-h-11 items-center justify-center rounded-xl px-3 text-[14px] font-semibold text-brand"
            onClick={onOpenSale}
          >
            Ver costo y margen
          </button>
        ) : null}
      </div>
      <footer className="sticky bottom-0 flex flex-col gap-2 border-t border-line bg-surface px-4 pt-3 pb-4">
        <button
          type="button"
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white"
          onClick={onNewSale}
        >
          <Icon name="plus" size={18} />
          Nueva venta
        </button>
        <button
          type="button"
          className="inline-flex min-h-12 w-full items-center justify-center rounded-xl px-[18px] text-[15px] font-semibold text-brand"
          onClick={onHome}
        >
          Ir al inicio
        </button>
      </footer>
    </>
  );
}
