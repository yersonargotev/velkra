import { useState } from "react";

import {
  reverseCashMovement,
  type ReverseCashMovementError,
} from "@velkra/core/daily-close";

import { devicePorts } from "../../../adapters/device-ports";
import { currentActor } from "../../../adapters/session";

const MESSAGES: Record<ReverseCashMovementError["kind"], string> = {
  AdministratorOnly: "Solo un Administrador reversa movimientos cerrados.",
  CashMovementNotFound: "Ese movimiento no existe en este teléfono.",
  NotClosedYet: "Aún no tiene cierre: quien lo registró puede anularlo.",
  AlreadyVoided: "Ese movimiento está anulado.",
  AlreadyReversed: "Ese movimiento ya fue reversado.",
  ReasonMissing: "Falta el motivo.",
};

/**
 * The Administrator reverses an Expense or a Cash Movement a confirmed Daily
 * Close covered, with a reason. That close never changes: the reversal gives
 * the money back in the next close, under Reversiones.
 */
export function ReverseCashMovement({
  cashMovementId,
  label,
  onDone,
}: {
  /** The Expense's or Cash Movement's id. */
  cashMovementId: string;
  /** The form's accessible name. */
  label: string;
  /** Called with whether it was reversed, or the form closed. */
  onDone: (reversed: boolean) => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit() {
    setSaving(true);
    setError(null);
    const result = await reverseCashMovement(devicePorts, currentActor(), {
      cashMovementId,
      reason,
    });
    setSaving(false);
    if (result.ok) onDone(true);
    else setError(MESSAGES[result.error.kind]);
  }

  return (
    <form
      aria-label={label}
      className="mt-3 flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <p className="text-[13px] leading-[1.45]">
        Su cierre no cambia: la reversión devuelve el dinero en el próximo
        cierre, como Reversiones.
      </p>
      <label className="block">
        <span className="mb-1.5 block text-[13px] font-semibold">
          Motivo de la reversión
        </span>
        <input
          autoComplete="off"
          placeholder="Ej.: se registró por error"
          className="min-h-[46px] w-full rounded-[10px] bg-surface px-3 text-[15px] shadow-[0_0_0_1px_var(--color-line)] outline-0"
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            setError(null);
          }}
        />
      </label>
      {error ? (
        <p
          role="alert"
          className="rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad"
        >
          {error}
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          className="min-h-11 rounded-xl bg-sunk text-[14px] font-semibold"
          onClick={() => onDone(false)}
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={saving}
          className="min-h-11 rounded-xl bg-bad text-[14px] font-semibold text-white disabled:opacity-45"
        >
          Sí, reversar
        </button>
      </div>
    </form>
  );
}
