import { eq, useLiveQuery } from "@tanstack/react-db";
import { useForm } from "@tanstack/react-form";
import { useState } from "react";

import {
  CASH_MOVEMENT_KINDS,
  type CashMovementInput,
  type CashMovementKind,
  type PaymentMethod,
  recordCashMovement,
  type RecordCashMovementError,
} from "@velkra/core/cash";
import { Icon } from "@velkra/ui/components/icon";
import { formatDigits, formatPesos } from "@velkra/ui/lib/format";
import { cn } from "@velkra/ui/lib/utils";

import { devicePorts } from "../../../adapters/device-ports";
import { compressPhoto } from "../../../adapters/photo";
import { currentActor } from "../../../adapters/session";
import { transferAccountsCollection } from "../../../adapters/transfer-accounts-collection";
import { KIND_LABELS } from "../cash-movement-labels";

const MESSAGES: Record<RecordCashMovementError["kind"], string> = {
  AdministratorOnly: "Solo un Administrador registra estos movimientos.",
  AmountNotPositivePesos: "Falta el monto.",
  TransferAccountUnavailable: "Esa cuenta ya no está disponible.",
  SameSourceAndDestination: "El traslado debe ir a otra cuenta.",
  WorkerMissing: "Falta a quién se le pagó.",
  DescriptionMissing: "Falta la descripción.",
  PhotoInvalid: "La foto no se pudo guardar. Tómala de nuevo.",
};

/** A payment method field: cash, or a Transfer Account's id. */
const CASH = "cash";

const fieldLabel = "mt-[18px] mb-1.5 block text-[13px] font-semibold";
// A legend ignores margins, so it takes the same spacing as padding.
const legendLabel = "block pt-[18px] pb-1.5 text-[13px] font-semibold";
const textInput =
  "min-h-[46px] w-full rounded-[10px] bg-surface px-3 text-[15px] shadow-[0_0_0_1px_var(--color-line)] outline-0";

type Values = {
  kind: CashMovementKind;
  amount: string;
  worker: string;
  from: string;
  to: string;
  description: string;
  evidencePhoto: string | null;
};

function method(id: string): PaymentMethod {
  return id === CASH ? "cash" : { transferAccountId: id };
}

/** The command's input for what the form holds. */
function toInput(values: Values): CashMovementInput {
  const common = {
    amount: Number(values.amount || 0),
    description: values.description,
    evidencePhoto: values.evidencePhoto,
  };
  const { kind } = values;
  if (kind === "internalTransfer")
    return {
      ...common,
      kind,
      from: method(values.from),
      to: method(values.to),
    };
  if (kind === "ownerContribution" || kind === "otherIncome")
    return { ...common, kind, receivedIn: method(values.to) };
  if (kind === "workerPayment")
    return {
      ...common,
      kind,
      worker: values.worker,
      paidWith: method(values.from),
    };
  return { ...common, kind, paidWith: method(values.from) };
}

const PAID = [{ name: "from", legend: "Pagado con" }] as const;
const RECEIVED = [{ name: "to", legend: "Recibido en" }] as const;

/** The payment method fields each kind asks for, by the field each one fills. */
const METHOD_FIELDS: Record<
  CashMovementKind,
  readonly { name: "from" | "to"; legend: string }[]
> = {
  workerPayment: PAID,
  ownerWithdrawal: PAID,
  ownerContribution: RECEIVED,
  otherIncome: RECEIVED,
  internalTransfer: [
    { name: "from", legend: "Sale de" },
    { name: "to", legend: "Entra a" },
  ],
};

const DEFAULTS: Values = {
  kind: "workerPayment",
  amount: "",
  worker: "",
  from: CASH,
  to: CASH,
  description: "",
  evidencePhoto: null,
};

/**
 * The Administrator's Cash Movement screen: the kind, the amount, its one
 * payment method (or, for an Internal Transfer, where the money leaves and
 * where it enters), what the kind requires, and an optional evidence photo.
 */
export function RecordCashMovement({
  initial,
  onBack,
  onRecorded,
}: {
  /** What the form starts with, such as Other Income a Supplier handed back. */
  initial?: Partial<Pick<Values, "kind" | "amount" | "description">>;
  onBack: () => void;
  /** Receives the confirmation to show, as "Traslado registrado · $ 50.000". */
  onRecorded: (notice: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const { data: accounts } = useLiveQuery((q) =>
    q
      .from({ account: transferAccountsCollection })
      .where(({ account }) => eq(account.active, true))
      .orderBy(({ account }) => account.position, "asc"),
  );
  const form = useForm({
    defaultValues: { ...DEFAULTS, ...initial },
    onSubmit: async ({ value }) => {
      const result = await recordCashMovement(
        devicePorts,
        currentActor(),
        toInput(value),
      );
      if (result.ok)
        onRecorded(
          `${KIND_LABELS[result.cashMovement.kind]} registrado · ${formatPesos(result.cashMovement.amount)}`,
        );
      else setError(MESSAGES[result.error.kind]);
    },
  });
  const methods = [{ id: CASH, name: "Efectivo" }, ...accounts];

  function chooseKind(kind: CashMovementKind) {
    form.setFieldValue("kind", kind);
    // A transfer starts from cash into the first account, so it is not to itself.
    const firstAccount = accounts[0]?.id;
    if (
      kind === "internalTransfer" &&
      firstAccount &&
      form.getFieldValue("from") === form.getFieldValue("to")
    ) {
      form.setFieldValue("from", CASH);
      form.setFieldValue("to", firstAccount);
    }
    setError(null);
  }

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
          <h1 className="text-base font-bold">Movimiento de caja</h1>
          <p className="text-xs text-quiet">Una sola forma de pago</p>
        </div>
      </header>

      <form.Subscribe selector={(state) => state.values.kind}>
        {(kind) => (
          <div className="flex-1 overflow-y-auto px-4 pt-1 pb-5">
            <fieldset>
              <legend className={cn(legendLabel, "pt-1")}>Tipo</legend>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {CASH_MOVEMENT_KINDS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={kind === option}
                    className="min-h-9 rounded-full bg-surface px-[13px] text-[13px] font-semibold shadow-[0_0_0_1px_var(--color-line)] aria-pressed:bg-brand aria-pressed:text-white aria-pressed:shadow-none"
                    onClick={() => chooseKind(option)}
                  >
                    {KIND_LABELS[option]}
                  </button>
                ))}
              </div>
            </fieldset>

            <form.Field name="amount">
              {(field) => (
                <label className="block">
                  <span className={fieldLabel}>Monto</span>
                  <span className="flex min-h-[60px] items-center gap-1 rounded-[10px] bg-sunk px-3">
                    <span className="font-semibold text-faint">$</span>
                    <input
                      aria-label="Monto del movimiento"
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="0"
                      className="h-[58px] min-w-0 flex-1 bg-transparent text-[26px] font-semibold tracking-[-0.01em] outline-0"
                      value={formatDigits(field.state.value)}
                      onChange={(event) => {
                        // Twelve digits, up to $ 999.999.999.999, stay exact as integer pesos.
                        field.handleChange(
                          event.target.value.replace(/\D/g, "").slice(0, 12),
                        );
                        setError(null);
                      }}
                    />
                  </span>
                </label>
              )}
            </form.Field>

            {kind === "workerPayment" ? (
              <form.Field name="worker">
                {(field) => (
                  <label className="block">
                    <span className={fieldLabel}>Pagado a</span>
                    <input
                      className={textInput}
                      placeholder="Nombre de quien recibe el pago"
                      value={field.state.value}
                      onChange={(event) => {
                        field.handleChange(event.target.value);
                        setError(null);
                      }}
                    />
                  </label>
                )}
              </form.Field>
            ) : null}

            {METHOD_FIELDS[kind].map(({ name, legend }) => (
              <form.Field key={name} name={name}>
                {(field) => (
                  <fieldset>
                    <legend className={legendLabel}>{legend}</legend>
                    <div className="grid grid-cols-3 gap-1 rounded-[11px] bg-sunk p-[3px]">
                      {methods.map((option) => (
                        <button
                          key={option.id}
                          type="button"
                          aria-pressed={field.state.value === option.id}
                          className="min-h-10 truncate rounded-lg px-1.5 text-[13px] font-semibold aria-pressed:bg-surface aria-pressed:text-brand aria-pressed:shadow-[0_1px_3px_rgba(0,0,0,0.1)]"
                          onClick={() => {
                            field.handleChange(option.id);
                            setError(null);
                          }}
                        >
                          {option.name}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                )}
              </form.Field>
            ))}

            <form.Field name="description">
              {(field) => (
                <label className="block">
                  <span className={fieldLabel}>
                    Descripción
                    {kind === "otherIncome" ? null : (
                      <span className="font-normal text-quiet">
                        {" "}
                        (opcional)
                      </span>
                    )}
                  </span>
                  <input
                    className={textInput}
                    placeholder={
                      kind === "otherIncome"
                        ? "Ej.: venta de cartón"
                        : "Ej.: quincena"
                    }
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      setError(null);
                    }}
                  />
                </label>
              )}
            </form.Field>

            <form.Field name="evidencePhoto">
              {(field) => (
                <EvidencePhoto
                  photo={field.state.value}
                  onChange={(photo) => {
                    field.handleChange(photo);
                    setError(null);
                  }}
                  onError={setError}
                />
              )}
            </form.Field>
          </div>
        )}
      </form.Subscribe>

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
          {([values, isSubmitting]) => {
            const amount = Number(values.amount || 0);
            const ready =
              amount > 0 &&
              (values.kind !== "workerPayment" ||
                values.worker.trim() !== "") &&
              (values.kind !== "otherIncome" ||
                values.description.trim() !== "");
            return (
              <button
                type="submit"
                disabled={isSubmitting}
                // Stays tappable while incomplete, so the tap says what is missing.
                data-ready={ready}
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white data-[ready=false]:opacity-45"
              >
                Registrar movimiento{amount ? ` · ${formatPesos(amount)}` : ""}
              </button>
            );
          }}
        </form.Subscribe>
      </footer>
    </form>
  );
}

const photoButton =
  "mt-4 flex w-full items-center gap-2.5 rounded-xl p-3 text-left text-sm";

/**
 * Takes or picks the photo of the receipt or transfer, compressed; tapping
 * again removes it. `subject` names what the photo shows, as "del soporte".
 */
export function EvidencePhoto({
  photo,
  subject = "del soporte",
  onChange,
  onError,
}: {
  photo: string | null;
  subject?: string;
  onChange: (photo: string | null) => void;
  onError: (message: string) => void;
}) {
  if (photo)
    return (
      <button
        type="button"
        className={cn(photoButton, "bg-ok-soft text-ok")}
        onClick={() => onChange(null)}
      >
        <Icon name="check" />
        <span className="flex-1">
          Foto {subject} adjunta · tocar para quitar
        </span>
        <img src={photo} alt="" className="size-10 rounded-md object-cover" />
      </button>
    );
  return (
    <label
      className={cn(
        photoButton,
        "cursor-pointer text-quiet shadow-[inset_0_0_0_1.5px_var(--color-line)] has-focus-visible:outline-2",
      )}
    >
      <Icon name="camera" />
      <span>Adjuntar foto {subject} (opcional)</span>
      <input
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          compressPhoto(file).then(onChange, () =>
            onError("No se pudo leer la foto. Intenta de nuevo."),
          );
        }}
      />
    </label>
  );
}
