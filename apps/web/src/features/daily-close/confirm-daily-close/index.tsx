import { useLiveQuery } from "@tanstack/react-db";
import { useForm } from "@tanstack/react-form";
import { useRef, useState, useSyncExternalStore } from "react";

import {
  type CloseDate,
  type ClosePeriod,
  confirmDailyClose,
  type ConfirmDailyCloseError,
  type DailyClose,
  type MethodTotals,
  type OpenClose,
} from "@velkra/core/daily-close";
import { Icon } from "@velkra/ui/components/icon";
import {
  formatBogotaDate,
  formatBogotaDateTime,
  formatBogotaTime,
  formatDigits,
  formatPesos,
} from "@velkra/ui/lib/format";
import { cn } from "@velkra/ui/lib/utils";

import {
  deviceLastRecordsCollection,
  openDailyCloseCollection,
} from "../../../adapters/daily-close-collection";
import { devicePorts, deviceStatus } from "../../../adapters/device-ports";
import { devicePrefixes, thisDeviceId } from "../../../adapters/enrollment";
import { registerDeviceCollection } from "../../../adapters/register-device-collection";
import { currentActor } from "../../../adapters/session";
import { methodName } from "../../cash/cash-movement-labels";
import { CloseReminder } from "../close-reminder";
import { signed, SOURCE_LABELS } from "./labels";

const MESSAGES: Record<
  Exclude<ConfirmDailyCloseError["kind"], "NotRegisterDevice">,
  string
> = {
  NoRegisterDevice:
    "Aún no hay teléfono de caja. El Administrador lo elige en Teléfonos.",
  CloseChanged:
    "Otro cierre cubrió parte de esto. Revisa los valores y confirma de nuevo.",
  CountMissing: "Falta contar el efectivo o confirmar una cuenta.",
  CountNotPesos: "Revisa los montos contados.",
  ExplanationMissing: "Explica la diferencia.",
};

function message(error: ConfirmDailyCloseError) {
  return error.kind === "NotRegisterDevice"
    ? `Solo el teléfono de caja (Teléfono ${error.registerPrefix}) confirma el cierre.`
    : MESSAGES[error.kind];
}

/** How long the confirm button must be held. */
const HOLD_MS = 1200;

const card =
  "flex flex-col gap-2 rounded-2xl bg-surface p-4 shadow-[0_0_0_1px_var(--color-line)]";
const cardTitle = "text-[13px] font-semibold text-quiet";
const banner = "flex gap-2 rounded-xl px-3.5 py-2.5 text-[13px] leading-[1.45]";
const kv = "flex items-baseline justify-between gap-3 text-[13px]";
const amountBox =
  "flex min-h-[52px] items-center gap-1 rounded-[10px] bg-sunk px-3";

/** "Cuadra exacto", "Faltan $ X", or "Sobran $ X". */
function Difference({ amount }: { amount: number }) {
  if (amount === 0)
    return (
      <p className="flex items-center justify-between rounded-[10px] bg-ok-soft px-3 py-2 text-[13px] font-semibold text-ok">
        <span>Cuadra exacto</span>
        <Icon name="check" size={18} />
      </p>
    );
  return (
    <p
      className={cn(
        "flex items-center justify-between rounded-[10px] px-3 py-2 text-[13px] font-semibold",
        amount < 0 ? "bg-bad-soft text-bad" : "bg-warn-soft text-warn",
      )}
    >
      <span>{amount < 0 ? "Faltan" : "Sobran"}</span>
      <span>{formatPesos(Math.abs(amount))}</span>
    </p>
  );
}

type AccountCheck = { matches: boolean; amount: string };

/** No Transfer Account confirmed yet. */
const NO_CHECKS: Record<string, AccountCheck> = {};

/**
 * The Daily Close: everything the Register received since the previous close,
 * per payment method. On the Register Device, the User counts the cash,
 * confirms each Transfer Account, explains any Cash Discrepancy, and holds to
 * confirm. Elsewhere it only shows what is expected.
 */
export function ConfirmDailyClose({ onBack }: { onBack: () => void }) {
  const { data: opened } = useLiveQuery((q) =>
    q.from({ open: openDailyCloseCollection }),
  );
  const { data: registers } = useLiveQuery((q) =>
    q.from({ register: registerDeviceCollection }),
  );
  const [confirmed, setConfirmed] = useState<DailyClose | null>(null);
  const open = opened[0];
  const register = registers[0] ?? null;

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
          <h1 className="text-base font-bold">Cierre del día</h1>
          <p className="text-xs text-quiet">
            {confirmed
              ? "Confirmado"
              : open?.since
                ? `Desde el cierre del ${formatBogotaDateTime(open.since)}`
                : "Primer cierre"}
          </p>
        </div>
      </header>
      {confirmed ? (
        <Confirmed close={confirmed} onBack={onBack} />
      ) : open ? (
        register?.deviceId === thisDeviceId() ? (
          <CloseForm open={open} onConfirmed={setConfirmed} />
        ) : (
          <div className="flex flex-1 flex-col gap-3 px-4 pt-1 pb-8">
            <p role="note" className={cn(banner, "bg-sunk text-ink")}>
              <span className="flex-none pt-px">
                <Icon name="lock" size={18} />
              </span>
              <span>
                {register
                  ? `Solo el teléfono de caja (Teléfono ${register.receiptPrefix}) confirma el cierre. Aquí solo ves lo esperado.`
                  : "Aún no hay teléfono de caja. El Administrador lo elige en Teléfonos; solo ese teléfono confirma el cierre."}
              </span>
            </p>
            <Period open={open} />
            {open.methods.map((totals) => (
              <section
                key={totals.method === "cash" ? "cash" : totals.method.id}
                aria-label={methodName(totals.method)}
                className={card}
              >
                <h2 className={cardTitle}>{methodName(totals.method)}</h2>
                <Breakdown totals={totals} />
              </section>
            ))}
            <Informative period={open} pendingRefunds={open.pendingRefunds} />
          </div>
        )
      ) : null}
    </div>
  );
}

/** The period covered, by Bogota date, with its warnings. */
function Period({ open }: { open: OpenClose }) {
  const status = useSyncExternalStore(
    deviceStatus.subscribe,
    deviceStatus.current,
  );
  const { data: registers } = useLiveQuery((q) =>
    q.from({ register: registerDeviceCollection }),
  );
  const { data: lastRecords } = useLiveQuery((q) =>
    q.from({ last: deviceLastRecordsCollection }),
  );
  // The Register Device is named by its designation, even on a phone that
  // never fetched the Store's list of Devices.
  const prefixes = {
    ...Object.fromEntries(
      registers.map(({ deviceId, receiptPrefix }) => [deviceId, receiptPrefix]),
    ),
    ...devicePrefixes(null),
  };
  const self = thisDeviceId();
  const unsynced =
    (status.pending ?? 0) > 0 ||
    status.state === "offline" ||
    status.state === "failed";
  const others = lastRecords.filter(({ deviceId }) => deviceId !== self);
  return (
    <>
      <CloseReminder />
      {unsynced ? (
        <p role="note" className={cn(banner, "bg-warn-soft text-warn")}>
          <span className="flex-none pt-px">
            <Icon name="history" size={18} />
          </span>
          <span>
            Este teléfono no está sincronizado. Lo que llegue tarde entra en el
            próximo cierre con su fecha original.
          </span>
        </p>
      ) : null}
      {open.lateEntries.length > 0 ? (
        <section
          aria-label="Llegaron tarde"
          className={cn(banner, "flex-col bg-warn-soft text-warn")}
        >
          <strong>
            {open.lateEntries.length === 1
              ? "1 registro llegó después del cierre anterior"
              : `${open.lateEntries.length} registros llegaron después del cierre anterior`}
          </strong>
          <span>Entran en este cierre con su fecha original:</span>
          <ul className="flex flex-col">
            {open.lateEntries.map((entry) => (
              <li key={entry.id}>
                {SOURCE_LABELS[entry.source]} ·{" "}
                {formatBogotaDateTime(entry.recordedAt)} ·{" "}
                {signed(entry.amounts.reduce((sum, a) => sum + a.amount, 0))}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section aria-label="Período" className={card}>
        <h2 className={cardTitle}>Período</h2>
        <PeriodDates
          dates={open.dates}
          empty="Nada registrado desde el último cierre."
        />
        {others.length > 0 ? (
          <div className="mt-1 flex flex-col gap-0.5 text-xs text-quiet">
            <span className="font-semibold">Último registro recibido</span>
            {others.map(({ deviceId, lastRecordAt }) => (
              <span key={deviceId}>
                {prefixes[deviceId]
                  ? `Teléfono ${prefixes[deviceId]}`
                  : "Otro teléfono"}{" "}
                · {formatBogotaDateTime(lastRecordAt)}
              </span>
            ))}
            <span>
              Lo que otros teléfonos no hayan sincronizado entra en el próximo
              cierre con su fecha original.
            </span>
          </div>
        ) : null}
      </section>
    </>
  );
}

/** A close period's Bogota dates, each with its Sales, Installments, and other movements. */
export function PeriodDates({
  dates,
  empty,
}: {
  dates: readonly CloseDate[];
  empty: string;
}) {
  if (dates.length === 0)
    return <p className="text-[13px] text-quiet">{empty}</p>;
  return (
    <ul className="flex flex-col gap-1">
      {dates.map((day) => (
        <li key={day.date} className={kv}>
          <span className="font-semibold">
            {formatBogotaDate(new Date(`${day.date}T12:00:00-05:00`))}
          </span>
          <span className="text-right text-quiet">
            {day.saleCount === 1 ? "1 venta" : `${day.saleCount} ventas`}{" "}
            {formatPesos(day.sales)}
            {day.installments
              ? ` · Abonos ${formatPesos(day.installments)}`
              : ""}
            {day.movements ? ` · Movimientos ${signed(day.movements)}` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** How a payment method's expected total adds up. */
export function Breakdown({ totals }: { totals: MethodTotals }) {
  return (
    <>
      <p className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] text-quiet">Esperado</span>
        <strong className="text-[22px] tracking-[-0.01em]">
          {formatPesos(totals.expected)}
        </strong>
      </p>
      <div className="flex flex-col gap-0.5">
        {totals.method === "cash" ? (
          <p className={kv}>
            <span className="text-quiet">Apertura</span>
            <span>{formatPesos(totals.opening)}</span>
          </p>
        ) : null}
        {totals.sources.map(({ source, amount }) => (
          <p key={source} className={kv}>
            <span className="text-quiet">{SOURCE_LABELS[source]}</span>
            <span>{signed(amount)}</span>
          </p>
        ))}
        {totals.method !== "cash" && totals.sources.length === 0 ? (
          <p className="text-[13px] text-quiet">Sin movimientos</p>
        ) : null}
      </div>
    </>
  );
}

/**
 * What is only informative: how many Sales, the Discounts given, the
 * Layaways converted into Sales, which bring no money, and, while a close is
 * open, the Refunds still owed, which leave the Register only once paid.
 */
export function Informative({
  period,
  pendingRefunds,
}: {
  period: ClosePeriod;
  pendingRefunds?: OpenClose["pendingRefunds"];
}) {
  return (
    <section aria-label="Para tener en cuenta" className={card}>
      <h2 className={cardTitle}>Para tener en cuenta</h2>
      <p className={kv}>
        <span className="text-quiet">Ventas</span>
        <span>{period.saleCount}</span>
      </p>
      <p className={kv}>
        <span className="text-quiet">Descuentos dados</span>
        <span>{formatPesos(period.discountTotal)}</span>
      </p>
      <p className={kv}>
        <span className="text-quiet">Separados convertidos en venta</span>
        <span>
          {period.conversions.count}
          {period.conversions.count > 0
            ? ` · ${formatPesos(period.conversions.total)}`
            : ""}
        </span>
      </p>
      {period.conversions.count > 0 ? (
        <p className="text-xs leading-[1.45] text-quiet">
          Los pagaron sus abonos: no suman dinero a este cierre.
        </p>
      ) : null}
      {pendingRefunds ? (
        <>
          <p className={kv}>
            <span className="text-quiet">Reembolsos pendientes</span>
            <span>
              {pendingRefunds.count}
              {pendingRefunds.count > 0
                ? ` · ${formatPesos(pendingRefunds.total)}`
                : ""}
            </span>
          </p>
          {pendingRefunds.count > 0 ? (
            <p className="text-xs leading-[1.45] text-quiet">
              Aún no salen de la caja: entran al cierre cuando se pagan.
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

function digitsOf(value: string) {
  // Twelve digits, up to $ 999.999.999.999, stay exact as integer pesos.
  return value.replace(/\D/g, "").slice(0, 12);
}

function CloseForm({
  open,
  onConfirmed,
}: {
  open: OpenClose;
  onConfirmed: (close: DailyClose) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [cash, ...accounts] = open.methods;
  const form = useForm({
    defaultValues: {
      counted: "",
      accounts: NO_CHECKS,
      explanation: "",
    },
    onSubmit: async ({ value }) => {
      const result = await confirmDailyClose(devicePorts, currentActor(), {
        entryIds: open.entries.map(({ id }) => id),
        counted: open.methods.map((totals) =>
          totals.method === "cash"
            ? { method: "cash", amount: Number(value.counted || 0) }
            : {
                method: { transferAccountId: totals.method.id },
                amount:
                  confirmedAmount(totals, value.accounts[totals.method.id]) ??
                  0,
              },
        ),
        explanation: value.explanation,
      });
      if (result.ok) onConfirmed(result.dailyClose);
      else setError(message(result.error));
    },
  });
  if (!cash) return null;

  return (
    <form
      className="flex flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
      }}
    >
      <form.Subscribe selector={(state) => state.values}>
        {(values) => {
          const counted = values.counted === "" ? null : Number(values.counted);
          const cashDifference =
            counted === null ? null : counted - cash.expected;
          const checks = accounts.map((totals) => {
            const amount = confirmedAmount(
              totals,
              values.accounts[totals.method === "cash" ? "" : totals.method.id],
            );
            return {
              totals,
              difference: amount === null ? null : amount - totals.expected,
            };
          });
          const differs =
            (cashDifference !== null && cashDifference !== 0) ||
            checks.some(
              ({ difference }) => difference !== null && difference !== 0,
            );
          const unconfirmed = checks
            .filter(({ difference }) => difference === null)
            .map(({ totals }) => methodName(totals.method));
          const missing =
            counted === null
              ? "Primero cuenta el efectivo."
              : unconfirmed.length > 0
                ? `Confirma ${unconfirmed.join(" y ")}.`
                : differs && !values.explanation.trim()
                  ? "Explica la diferencia."
                  : null;
          return (
            <>
              <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 pt-1 pb-5">
                <Period open={open} />

                <section aria-label="Efectivo en caja" className={card}>
                  <h2 className={cardTitle}>1 · Efectivo en caja</h2>
                  <Breakdown totals={cash} />
                  <form.Field name="counted">
                    {(field) => (
                      <label className="mt-1 flex flex-col gap-1.5">
                        <span className="text-[13px] font-semibold">
                          ¿Cuánto contaste?
                        </span>
                        <span className={amountBox}>
                          <span className="font-semibold text-faint">$</span>
                          <input
                            aria-label="Efectivo contado"
                            inputMode="numeric"
                            autoComplete="off"
                            placeholder="0"
                            className="h-[50px] min-w-0 flex-1 bg-transparent text-[22px] font-semibold outline-0"
                            value={formatDigits(field.state.value)}
                            onChange={(event) => {
                              field.handleChange(digitsOf(event.target.value));
                              setError(null);
                            }}
                          />
                        </span>
                      </label>
                    )}
                  </form.Field>
                  {cashDifference === null ? null : (
                    <Difference amount={cashDifference} />
                  )}
                </section>

                {accounts.length > 0 ? (
                  <section aria-label="Transferencias" className={card}>
                    <h2 className={cardTitle}>2 · Transferencias</h2>
                    <form.Field name="accounts">
                      {(field) => (
                        <ul className="flex flex-col gap-3">
                          {checks.map(({ totals, difference }) => {
                            if (totals.method === "cash") return null;
                            const { id, name } = totals.method;
                            const check = field.state.value[id] ?? {
                              matches: false,
                              amount: "",
                            };
                            const set = (next: Partial<AccountCheck>) => {
                              field.handleChange({
                                ...field.state.value,
                                [id]: { ...check, ...next },
                              });
                              setError(null);
                            };
                            return (
                              <li
                                key={id}
                                className="flex flex-col gap-2 border-t border-line pt-3 first:border-t-0 first:pt-0"
                              >
                                <div className="flex items-start justify-between gap-3">
                                  <span className="min-w-0 flex-1">
                                    <strong className="block text-sm">
                                      {name}
                                    </strong>
                                    <span className="block text-xs text-quiet">
                                      {totals.sources.length === 0
                                        ? "Sin movimientos"
                                        : totals.sources
                                            .map(
                                              ({ source, amount }) =>
                                                `${SOURCE_LABELS[source]} ${signed(amount)}`,
                                            )
                                            .join(" · ")}
                                    </span>
                                    <span className="block text-xs">
                                      Esperado{" "}
                                      <b>{formatPesos(totals.expected)}</b>
                                    </span>
                                  </span>
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={check.matches}
                                    aria-label={`Llegó lo esperado a ${name}`}
                                    className="relative h-7 w-12 flex-none rounded-full bg-line transition-colors aria-checked:bg-ok"
                                    onClick={() =>
                                      set({ matches: !check.matches })
                                    }
                                  >
                                    <span
                                      aria-hidden="true"
                                      className={cn(
                                        "absolute top-0.5 left-0.5 size-6 rounded-full bg-white shadow transition-transform",
                                        check.matches && "translate-x-5",
                                      )}
                                    />
                                  </button>
                                </div>
                                {check.matches ? null : (
                                  <label className="flex flex-col gap-1">
                                    <span className="text-xs text-quiet">
                                      Si no cuadra, ¿cuánto llegó?
                                    </span>
                                    <span className={amountBox}>
                                      <span className="font-semibold text-faint">
                                        $
                                      </span>
                                      <input
                                        aria-label={`Llegó a ${name}`}
                                        inputMode="numeric"
                                        autoComplete="off"
                                        placeholder="0"
                                        className="h-[50px] min-w-0 flex-1 bg-transparent text-[18px] font-semibold outline-0"
                                        value={formatDigits(check.amount)}
                                        onChange={(event) =>
                                          set({
                                            amount: digitsOf(
                                              event.target.value,
                                            ),
                                          })
                                        }
                                      />
                                    </span>
                                  </label>
                                )}
                                {difference === null ? null : (
                                  <Difference amount={difference} />
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </form.Field>
                    <p className="text-xs text-quiet">
                      Revisa la app de cada cuenta y confirma que llegó lo
                      esperado.
                    </p>
                  </section>
                ) : null}

                {differs ? (
                  <section aria-label="Explica la diferencia" className={card}>
                    <h2 className={cardTitle}>
                      {accounts.length > 0 ? "3" : "2"} · Explica la diferencia
                    </h2>
                    <form.Field name="explanation">
                      {(field) => (
                        <textarea
                          aria-label="Explicación de la diferencia"
                          className="min-h-[76px] w-full rounded-[10px] bg-sunk px-3 py-2.5 text-[15px] outline-0"
                          placeholder="Ej.: un billete mal contado"
                          value={field.state.value}
                          onChange={(event) => {
                            field.handleChange(event.target.value);
                            setError(null);
                          }}
                        />
                      )}
                    </form.Field>
                    <p className="text-xs text-quiet">
                      El cierre queda marcado para revisión. El efectivo contado
                      es la apertura del próximo periodo.
                    </p>
                  </section>
                ) : null}

                <Informative
                  period={open}
                  pendingRefunds={open.pendingRefunds}
                />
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
                <form.Subscribe selector={(state) => state.isSubmitting}>
                  {(isSubmitting) => (
                    <HoldToConfirm
                      ready={missing === null && !isSubmitting}
                      onBlocked={() => {
                        if (missing) setError(missing);
                      }}
                      onConfirm={() => void form.handleSubmit()}
                    />
                  )}
                </form.Subscribe>
              </footer>
            </>
          );
        }}
      </form.Subscribe>
    </form>
  );
}

/** What a Transfer Account's switch or typed amount confirms; null until either. */
function confirmedAmount(
  totals: MethodTotals,
  check: AccountCheck | undefined,
) {
  if (check?.matches) return totals.expected;
  return check?.amount ? Number(check.amount) : null;
}

/**
 * The irreversible step: the close confirms only once the button is held for
 * a moment, with a finger, the mouse, or Space or Enter. Released early,
 * nothing happens. While something is missing, pressing it says what.
 */
function HoldToConfirm({
  ready,
  onBlocked,
  onConfirm,
}: {
  ready: boolean;
  onBlocked: () => void;
  onConfirm: () => void;
}) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<number | null>(null);

  function start() {
    if (!ready) {
      onBlocked();
      return;
    }
    if (timer.current !== null) return;
    setHolding(true);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setHolding(false);
      onConfirm();
    }, HOLD_MS);
  }

  function stop() {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  }

  return (
    <button
      type="button"
      aria-disabled={!ready}
      className="relative min-h-14 w-full overflow-hidden rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white select-none aria-disabled:opacity-45"
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if ((event.key === " " || event.key === "Enter") && !event.repeat) {
          event.preventDefault();
          start();
        }
      }}
      onKeyUp={(event) => {
        if (event.key === " " || event.key === "Enter") stop();
      }}
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-0 bg-ink/35"
        style={{
          width: holding ? "100%" : "0%",
          transition: holding ? `width ${HOLD_MS}ms linear` : "none",
        }}
      />
      <span className="relative">
        {holding ? "Cerrando…" : "Mantén presionado para cerrar"}
      </span>
    </button>
  );
}

/** A confirmed close: it never changes, and its counted cash opens the next period. */
function Confirmed({
  close,
  onBack,
}: {
  close: DailyClose;
  onBack: () => void;
}) {
  const cash = close.counts.find(({ method }) => method === "cash");
  const differs = close.counts.some(({ discrepancy }) => discrepancy !== 0);
  return (
    <>
      <div className="flex flex-1 flex-col gap-3 px-4 pt-1 pb-5">
        <output className={cn(banner, "bg-ok-soft text-ok")}>
          <span className="flex-none pt-px">
            <Icon name="lock" size={18} />
          </span>
          <span>
            <b>Cierre confirmado a las {formatBogotaTime(close.confirmedAt)}</b>{" "}
            Ya no cambia.
            {differs
              ? " La diferencia quedó explicada y marcada para la Revisión del Administrador."
              : ""}{" "}
            Apertura del próximo periodo: {formatPesos(cash?.counted ?? 0)}.
          </span>
        </output>
        <Counts close={close} />
      </div>
      <footer className="sticky bottom-0 border-t border-line bg-surface px-4 pt-3 pb-4">
        <button
          type="button"
          className="min-h-12 w-full rounded-xl bg-brand text-[15px] font-semibold text-white"
          onClick={onBack}
        >
          Volver al inicio
        </button>
      </footer>
    </>
  );
}

/** What a confirmed close counted in each payment method, its discrepancies, and why. */
export function Counts({ close }: { close: DailyClose }) {
  return (
    <section aria-label="Conteo" className={card}>
      {close.counts.map(({ method, expected, counted, discrepancy }) => (
        <div
          key={method === "cash" ? "cash" : method.id}
          className="flex flex-col gap-0.5"
        >
          <strong className="text-sm">{methodName(method)}</strong>
          <p className={kv}>
            <span className="text-quiet">Esperado</span>
            <span>{formatPesos(expected)}</span>
          </p>
          <p className={kv}>
            <span className="text-quiet">
              {method === "cash" ? "Contado" : "Confirmado"}
            </span>
            <span>{formatPesos(counted)}</span>
          </p>
          {discrepancy === 0 ? null : (
            <p className={cn(kv, discrepancy < 0 ? "text-bad" : "text-warn")}>
              <span>{discrepancy < 0 ? "Faltan" : "Sobran"}</span>
              <span>{formatPesos(Math.abs(discrepancy))}</span>
            </p>
          )}
        </div>
      ))}
      {close.explanation ? (
        <p className="text-[13px] text-quiet">
          Explicación: {close.explanation}
        </p>
      ) : null}
    </section>
  );
}
