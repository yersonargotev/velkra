import { useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import {
  confirmStockCount,
  type ConfirmStockCountError,
  discardCountLine,
  type DiscardCountLineError,
  proposedLines,
  type StockCount,
  type StockCountLine,
} from "@velkra/core/stock";
import { formatSigned } from "@velkra/ui/lib/format";

import { devicePorts } from "../../../adapters/device-ports";
import { productsCollection } from "../../../adapters/products-collection";
import { currentActor } from "../../../adapters/session";

const MESSAGES: Record<
  ConfirmStockCountError["kind"] | DiscardCountLineError["kind"],
  string
> = {
  AdministratorOnly: "Solo un Administrador confirma o descarta ajustes.",
  StockCountNotFound: "Ese conteo no existe en este teléfono.",
  NothingToConfirm: "Ese conteo ya no tiene ajustes por confirmar.",
  ReasonMissing: "Falta el motivo.",
  LineNotProposed: "Ese ajuste ya no está por confirmar.",
};

const alertClass =
  "rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad";
const badge = "rounded-full px-2 text-[11px] leading-5 font-semibold";

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * A Seller's Stock Count in the Administrator's Review List: each line with
 * the Stock recorded when it was noted, what was counted, and the adjustment
 * it proposes. She discards a line with a reason, or confirms the rest.
 */
export function StockCountReview({
  count,
  onNotice,
}: {
  count: StockCount;
  onNotice: (notice: string) => void;
}) {
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const byId = new Map(products.map((p) => [p.id, p]));
  const nameOf = (productId: string) =>
    byId.get(productId)?.details.name ?? "Producto";
  const proposed = proposedLines(count).length;
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  async function confirm() {
    setConfirming(true);
    setError(null);
    const result = await confirmStockCount(devicePorts, currentActor(), {
      countId: count.id,
    });
    setConfirming(false);
    if (result.ok)
      onNotice(
        `Conteo confirmado · ${plural(result.applied, "ajuste aplicado", "ajustes aplicados")}`,
      );
    else setError(MESSAGES[result.error.kind]);
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs leading-[1.45] text-quiet">
        «Registrado» es el Stock cuando se anotó cada producto. Las ventas y
        compras posteriores se suman al aplicar.
      </p>
      <ul aria-label="Productos contados" className="flex flex-col gap-1.5">
        {count.lines.map((line) => (
          <Line
            key={line.productId}
            countId={count.id}
            line={line}
            name={nameOf(line.productId)}
            serialized={byId.get(line.productId)?.serialized ?? false}
            onNotice={onNotice}
          />
        ))}
      </ul>
      {error ? (
        <p role="alert" className={alertClass}>
          {error}
        </p>
      ) : null}
      {proposed > 0 ? (
        <button
          type="button"
          disabled={confirming}
          className="min-h-11 rounded-xl bg-brand text-[14px] font-semibold text-white disabled:opacity-45"
          onClick={() => void confirm()}
        >
          Confirmar {plural(proposed, "ajuste", "ajustes")}
        </button>
      ) : null}
    </div>
  );
}

function LineStatus({ line }: { line: StockCountLine }) {
  const { status, counted, recorded } = line;
  if (status.state === "matched")
    return <span className={`${badge} bg-ok-soft text-ok`}>Coincide</span>;
  if (status.state === "applied")
    return (
      <span className={`${badge} bg-ok-soft text-ok`}>
        Aplicado: Stock {status.stock}
      </span>
    );
  if (status.state === "superseded")
    return (
      <span className={`${badge} bg-sunk text-quiet`}>
        Sin cambio: un conteo posterior ya fijó el Stock
      </span>
    );
  if (status.state === "discarded")
    return (
      <span className={`${badge} bg-sunk text-quiet`}>
        Descartado: {status.reason}
      </span>
    );
  const moved = status.movedSinceNoted;
  return (
    <>
      <span className={`${badge} bg-warn-soft text-warn`}>
        {recorded === null
          ? `Fija el Stock en ${counted + moved}`
          : counted === recorded
            ? "Registra seriales"
            : `Ajuste ${formatSigned(counted - recorded)}`}
      </span>
      {moved === 0 ? null : (
        <span className={`${badge} bg-sunk text-quiet`}>
          {formatSigned(moved)} por ventas y compras desde que se anotó
        </span>
      )}
    </>
  );
}

function Line({
  countId,
  line,
  name,
  serialized,
  onNotice,
}: {
  countId: string;
  line: StockCountLine;
  name: string;
  serialized: boolean;
  onNotice: (notice: string) => void;
}) {
  const pending = line.counted - line.serials.length;
  const [discarding, setDiscarding] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function discard() {
    setSaving(true);
    setError(null);
    const result = await discardCountLine(devicePorts, currentActor(), {
      countId,
      productId: line.productId,
      reason,
    });
    setSaving(false);
    if (result.ok) {
      setDiscarding(false);
      onNotice(`Ajuste descartado · ${name}`);
    } else setError(MESSAGES[result.error.kind]);
  }

  return (
    <li className="rounded-[10px] bg-sunk px-3 py-2">
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1">
          <strong className="block truncate text-[13px]">{name}</strong>
          <span className="block text-xs text-quiet">
            Registrado {line.recorded ?? "sin contar"} · contado {line.counted}
          </span>
          {serialized || line.serials.length > 0 ? (
            <span className="block text-xs text-quiet">
              {line.serials.length > 0
                ? `Seriales: ${line.serials.join(", ")}`
                : "Sin seriales"}
              {pending > 0
                ? ` · ${pending === 1 ? "1 pendiente" : `${pending} pendientes`}`
                : ""}
            </span>
          ) : null}
        </span>
        {line.status.state === "proposed" && !discarding ? (
          <button
            type="button"
            aria-label={`Descartar ${name}`}
            className="min-h-8 flex-none rounded-full bg-surface px-2.5 text-[12px] font-semibold"
            onClick={() => setDiscarding(true)}
          >
            Descartar
          </button>
        ) : null}
      </div>
      <div className="mt-1 flex flex-wrap gap-1">
        <LineStatus line={line} />
      </div>
      {discarding ? (
        <form
          aria-label={`Descartar ajuste de ${name}`}
          className="mt-2 flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void discard();
          }}
        >
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold">
              Motivo para descartar
            </span>
            <input
              autoComplete="off"
              placeholder="Ej.: estaba en otra zona"
              className="min-h-11 w-full rounded-[10px] bg-surface px-3 text-[15px] outline-0"
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setError(null);
              }}
            />
          </label>
          <p className="text-xs text-quiet">
            El Stock no cambia; el motivo queda en el historial.
          </p>
          {error ? (
            <p role="alert" className={alertClass}>
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className="min-h-10 rounded-xl bg-surface text-[13px] font-semibold"
              onClick={() => {
                setDiscarding(false);
                setError(null);
              }}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-10 rounded-xl bg-bad text-[13px] font-semibold text-white disabled:opacity-45"
            >
              Descartar ajuste
            </button>
          </div>
        </form>
      ) : null}
    </li>
  );
}
