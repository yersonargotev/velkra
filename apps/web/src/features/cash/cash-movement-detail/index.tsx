import { useLiveQuery } from "@tanstack/react-db";
import { useForm } from "@tanstack/react-form";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import {
  type CashMovement,
  voidCashMovement,
  type VoidCashMovementError,
} from "@velkra/core/cash";
import { Icon } from "@velkra/ui/components/icon";
import { formatBogotaDateTime, formatPesos } from "@velkra/ui/lib/format";

import { cashMovementsCollection } from "../../../adapters/cash-movements-collection";
import { openDailyCloseCollection } from "../../../adapters/daily-close-collection";
import { devicePorts } from "../../../adapters/device-ports";
import { photoById } from "../../../adapters/photo";
import { currentActor, useSession } from "../../../adapters/session";
import { useUserName } from "../../../adapters/users-collection";
import { ReverseCashMovement } from "../../daily-close/reverse-cash-movement";
import { KIND_LABELS, methodName } from "../cash-movement-labels";

const MESSAGES: Record<VoidCashMovementError["kind"], string> = {
  CashMovementNotFound: "Ese movimiento no existe en este teléfono.",
  RecorderOnly: "Solo quien lo registró puede anularlo.",
  AlreadyVoided: "Este movimiento ya fue anulado.",
  ReasonMissing: "Falta el motivo.",
};

const alertClass =
  "rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad";
const card =
  "rounded-xl bg-surface px-3.5 py-3 shadow-[0_0_0_1px_var(--color-line)]";

/**
 * One Cash Movement: what it moved, where, who recorded it and when, its
 * evidence photo, and, for the User who recorded it, voiding it with a reason
 * until a Daily Close covers it; after it, the Administrator reverses it.
 */
export function CashMovementDetail({
  cashMovementId,
  onBack,
}: {
  cashMovementId: string;
  onBack: () => void;
}) {
  const { data: movements, isReady } = useLiveQuery((q) =>
    q.from({ movement: cashMovementsCollection }),
  );
  const movement = movements.find(({ id }) => id === cashMovementId);
  const { data: opened } = useLiveQuery((q) =>
    q.from({ open: openDailyCloseCollection }),
  );
  // A movement a confirmed Daily Close covers is voided no more.
  const closed = !opened[0]?.entries.some(({ id }) => id === cashMovementId);
  const userName = useUserName();
  const session = useSession();
  const [notice, setNotice] = useState<string | null>(null);
  const [voiding, setVoiding] = useState(false);
  const [reversing, setReversing] = useState(false);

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
            {movement ? KIND_LABELS[movement.kind] : "Movimiento"}
          </h1>
          <p className="text-xs text-quiet">Movimiento de caja</p>
        </div>
      </header>

      {!movement ? (
        isReady ? (
          <p className="px-4 py-5 text-center text-[13px] text-quiet">
            Ese movimiento no existe en este teléfono.
          </p>
        ) : null
      ) : (
        <div className="flex flex-1 flex-col gap-6 px-4 pt-1 pb-8">
          {notice ? (
            <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
              {notice}
            </output>
          ) : null}

          {movement.voided ? (
            <p
              role="note"
              className="rounded-xl bg-sunk px-3.5 py-3 text-[13px] leading-[1.45]"
            >
              <strong className="block">
                Anulado · {movement.voided.reason}
              </strong>
              <span className="block text-xs text-quiet">
                Por {userName(movement.voided.by)} ·{" "}
                {formatBogotaDateTime(movement.voided.at)}
              </span>
            </p>
          ) : null}

          {movement.reversed ? (
            <p
              role="note"
              className="rounded-xl bg-sunk px-3.5 py-3 text-[13px] leading-[1.45]"
            >
              <strong className="block">
                Reversado · {movement.reversed.reason}
              </strong>
              <span className="block text-xs text-quiet">
                Por {userName(movement.reversed.by)} ·{" "}
                {formatBogotaDateTime(movement.reversed.at)} · devuelto en el
                cierre siguiente
              </span>
            </p>
          ) : null}

          <section aria-labelledby="movement-title">
            <h2
              id="movement-title"
              className="mb-2 text-[13px] font-semibold text-quiet"
            >
              Detalle
            </h2>
            <div className={card}>
              <Details movement={movement} recordedBy={userName} />
            </div>
          </section>

          {movement.evidencePhotoId ? (
            <section aria-labelledby="photo-title">
              <h2
                id="photo-title"
                className="mb-2 text-[13px] font-semibold text-quiet"
              >
                Foto del soporte
              </h2>
              <EvidencePhoto photoId={movement.evidencePhotoId} />
            </section>
          ) : null}

          {session?.actor.userId === movement.recordedBy &&
          !movement.voided &&
          !closed ? (
            voiding ? (
              <VoidForm
                cashMovementId={movement.id}
                onDone={(voided) => {
                  setVoiding(false);
                  if (voided) setNotice("Movimiento anulado");
                }}
              />
            ) : (
              <button
                type="button"
                className="min-h-11 rounded-xl bg-bad-soft text-[14px] font-semibold text-bad"
                onClick={() => {
                  setVoiding(true);
                  setNotice(null);
                }}
              >
                Anular movimiento
              </button>
            )
          ) : null}

          {session?.actor.role === "administrator" &&
          closed &&
          !movement.voided &&
          !movement.reversed ? (
            reversing ? (
              <div className={card}>
                <ReverseCashMovement
                  cashMovementId={movement.id}
                  label="Reversar movimiento"
                  onDone={(reversed) => {
                    setReversing(false);
                    if (reversed) setNotice("Movimiento reversado");
                  }}
                />
              </div>
            ) : (
              <button
                type="button"
                className="min-h-11 rounded-xl bg-bad-soft text-[14px] font-semibold text-bad"
                onClick={() => {
                  setReversing(true);
                  setNotice(null);
                }}
              >
                Reversar movimiento
              </button>
            )
          ) : null}
        </div>
      )}
    </div>
  );
}

function Details({
  movement,
  recordedBy,
}: {
  movement: CashMovement;
  recordedBy: (userId: string) => string;
}) {
  const { from, to } = movement;
  const rows: [string, string][] = [["Monto", formatPesos(movement.amount)]];
  if (from && to)
    rows.push(["Sale de", methodName(from)], ["Entra a", methodName(to)]);
  else if (from) rows.push(["Pagado con", methodName(from)]);
  else if (to) rows.push(["Recibido en", methodName(to)]);
  if (movement.worker !== null) rows.push(["Pagado a", movement.worker]);
  rows.push(
    ["Descripción", movement.description || "Sin descripción"],
    [
      "Registrado",
      `${recordedBy(movement.recordedBy)} · ${formatBogotaDateTime(movement.recordedAt)}`,
    ],
  );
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

/** The evidence photo, read when shown; another Device's may not have synced in yet. */
function EvidencePhoto({ photoId }: { photoId: string }) {
  const { data: photo, isPending } = useQuery({
    queryKey: ["photo", photoId],
    queryFn: () => photoById(photoId),
    staleTime: Number.POSITIVE_INFINITY,
  });
  if (isPending) return null;
  return photo ? (
    <img
      src={photo}
      alt="Foto del soporte"
      className="w-full rounded-xl object-contain shadow-[0_0_0_1px_var(--color-line)]"
    />
  ) : (
    <p className={`${card} text-[13px] text-quiet`}>
      La foto aún no llega a este teléfono.
    </p>
  );
}

/** Asks for the reason before voiding: the void is recorded beside the movement, never deleting it. */
function VoidForm({
  cashMovementId,
  onDone,
}: {
  cashMovementId: string;
  onDone: (voided: boolean) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: { reason: "" },
    onSubmit: async ({ value }) => {
      setError(null);
      const result = await voidCashMovement(devicePorts, currentActor(), {
        cashMovementId,
        reason: value.reason,
      });
      if (result.ok) onDone(true);
      else setError(MESSAGES[result.error.kind]);
    },
  });

  return (
    <form
      aria-label="Anular movimiento"
      className={card}
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <p className="text-[13px] leading-[1.45]">
        El movimiento queda en el historial, marcado como anulado, y deja de
        contar en la caja. Si estaba mal, regístralo de nuevo.
      </p>
      <form.Field name="reason">
        {(field) => (
          <label className="mt-3 block">
            <span className="mb-1.5 block text-[13px] font-semibold">
              Motivo
            </span>
            <input
              className="min-h-[46px] w-full rounded-[10px] bg-surface px-3 text-[15px] shadow-[0_0_0_1px_var(--color-line)] outline-0"
              placeholder="Ej.: monto equivocado"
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
          onClick={() => onDone(false)}
        >
          Cancelar
        </button>
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-11 rounded-xl bg-bad text-[14px] font-semibold text-white disabled:opacity-45"
            >
              Sí, anular
            </button>
          )}
        </form.Subscribe>
      </div>
    </form>
  );
}
