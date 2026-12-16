import { useState } from "react";

import {
  cancelLayaway,
  type CancelLayawayError,
  type Layaway,
} from "@velkra/core/layaways";
import { formatPesos } from "@velkra/ui/lib/format";

import { devicePorts } from "../../../adapters/device-ports";
import { currentActor } from "../../../adapters/session";

const MESSAGES: Record<CancelLayawayError["kind"], string> = {
  AdministratorOnly: "Solo un Administrador cancela separados.",
  LayawayNotFound: "Ese separado no existe en este teléfono.",
  ReasonMissing: "Falta el motivo.",
  LayawayCompleted:
    "El separado ya se convirtió en venta: reversa la venta primero.",
  LayawayCancelled: "El separado ya está cancelado.",
};

/**
 * The Administrator cancels a Layaway with a reason. Everything paid on it is
 * owed back to the Customer as a pending Refund, which she records paid when
 * she hands the money over; the Layaway stays listed, Cancelled.
 */
export function CancelLayaway({
  layaway,
  onDone,
}: {
  layaway: Layaway;
  /** Receives the cancelled Layaway, or null when the form is closed. */
  onDone: (cancelled: Layaway | null) => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit() {
    setSaving(true);
    setError(null);
    const result = await cancelLayaway(devicePorts, currentActor(), {
      layawayId: layaway.id,
      reason,
    });
    setSaving(false);
    if (result.ok) onDone(result.layaway);
    else setError(MESSAGES[result.error.kind]);
  }

  return (
    <form
      aria-label="Cancelar separado"
      className="flex flex-col gap-3 rounded-xl bg-surface px-3.5 py-3 shadow-[0_0_0_1px_var(--color-line)]"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <p className="text-[13px] leading-[1.45]">
        {layaway.paid > 0
          ? `Se devuelve todo lo abonado: ${formatPesos(layaway.paid)} queda como reembolso pendiente hasta que registres que entregaste el dinero.`
          : "Aún no tiene abonos: no hay nada que devolver."}{" "}
        El separado queda en la lista, cancelado.
      </p>
      <label className="block">
        <span className="mb-1.5 block text-[13px] font-semibold">
          Motivo de la cancelación
        </span>
        <input
          autoComplete="off"
          placeholder="Ej.: el cliente desistió"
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
          onClick={() => onDone(null)}
        >
          Volver
        </button>
        <button
          type="submit"
          disabled={saving}
          className="min-h-11 rounded-xl bg-bad text-[14px] font-semibold text-white disabled:opacity-45"
        >
          Sí, cancelar
        </button>
      </div>
    </form>
  );
}
