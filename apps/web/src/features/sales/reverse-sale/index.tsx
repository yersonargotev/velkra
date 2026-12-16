import { useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import {
  reversedLines,
  reverseSale,
  type ReverseSaleError,
} from "@velkra/core/sales";
import { Icon } from "@velkra/ui/components/icon";
import { formatBogotaDateTime, formatPesos } from "@velkra/ui/lib/format";

import { devicePorts } from "../../../adapters/device-ports";
import { productsCollection } from "../../../adapters/products-collection";
import { salesCollection } from "../../../adapters/sales-collection";
import { currentActor } from "../../../adapters/session";
import { salesReceiptNumber } from "../sales-receipt/receipt";

const MESSAGES: Record<ReverseSaleError["kind"], string> = {
  AdministratorOnly: "Solo un Administrador reversa ventas.",
  SaleNotFound: "Esa venta no existe en este teléfono.",
  ReasonMissing: "Falta el motivo.",
  NoLines: "Elige qué productos reversas.",
  LineNotFound: "Ese producto no está en la venta.",
  LineRepeated: "Cada producto va una sola vez.",
  LineAlreadyReversed: "Ese producto ya fue reversado.",
  LayawaySaleReversedWhole: "Una venta de un separado se reversa completa.",
};

const card =
  "flex flex-col gap-2 rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]";
const toggle =
  "relative h-7 w-12 flex-none rounded-full bg-line transition-colors aria-checked:bg-brand disabled:opacity-45";
const knob =
  "absolute top-0.5 left-0.5 size-6 rounded-full bg-white shadow transition-transform";

type Choice = { chosen: boolean; restock: boolean };

/**
 * The Administrator reverses a whole Sale or some of its lines, with a
 * reason. For each line she says whether its units came back sellable to
 * Stock; otherwise Stock stays as it is, for a separate Stock Adjustment if
 * needed. What the reversed lines were paid becomes a pending Refund; a Sale
 * from a Layaway is reversed whole and owes nothing, its Layaway Paid in full
 * again.
 */
export function ReverseSale({
  saleId,
  onBack,
  onReversed,
}: {
  saleId: string;
  onBack: () => void;
  /** Receives the confirmation to show on the Sale. */
  onReversed: (notice: string) => void;
}) {
  const { data: sales, isReady } = useLiveQuery((q) =>
    q.from({ sale: salesCollection }),
  );
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const [choices, setChoices] = useState<Record<number, Choice>>({});
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const sale = sales.find(({ id }) => id === saleId);
  const names = new Map(products.map((p) => [p.id, p.details.name]));

  const header = (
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
        <h1 className="text-base font-bold">Reversar venta</h1>
        <p className="text-xs text-quiet">
          {sale
            ? `Recibo ${salesReceiptNumber(sale)} · ${formatBogotaDateTime(sale.recordedAt)}`
            : ""}
        </p>
      </div>
    </header>
  );

  if (!sale)
    return (
      <div className="flex min-h-svh flex-col">
        {header}
        {isReady ? (
          <p className="px-4 py-5 text-center text-[13px] text-quiet">
            Esa venta no existe en este teléfono.
          </p>
        ) : null}
      </div>
    );

  const undone = reversedLines(sale);
  const fromLayaway = sale.layawayId !== null;
  const standing = sale.lines
    .map((line, index) => ({ line, index }))
    .filter(({ index }) => !undone.has(index));
  // Every line starts chosen, none back in Stock until she says so.
  const choiceOf = (index: number): Choice =>
    choices[index] ?? { chosen: true, restock: false };
  const chosen = standing.filter(({ index }) => choiceOf(index).chosen);
  const refund = fromLayaway
    ? 0
    : chosen.reduce((sum, { line }) => sum + line.quantity * line.unitPrice, 0);

  function choose(index: number, next: Partial<Choice>) {
    setError(null);
    setChoices({ ...choices, [index]: { ...choiceOf(index), ...next } });
  }

  async function submit() {
    if (!sale) return;
    setSaving(true);
    const result = await reverseSale(devicePorts, currentActor(), {
      saleId: sale.id,
      reason,
      lines: chosen.map(({ index }) => ({
        line: index,
        restock: choiceOf(index).restock,
      })),
    });
    setSaving(false);
    if (!result.ok) {
      setError(MESSAGES[result.error.kind]);
      return;
    }
    const owed = result.reversal.refund;
    onReversed(
      owed > 0
        ? `Venta reversada · reembolso pendiente ${formatPesos(owed)}`
        : "Venta reversada",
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
      {header}
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 pt-1 pb-5">
        {standing.length === 0 ? (
          <p className="px-3 py-5 text-center text-[13px] text-quiet">
            Esta venta ya está reversada por completo.
          </p>
        ) : (
          <section aria-labelledby="reverse-lines-title">
            <h2
              id="reverse-lines-title"
              className="mb-2 text-[13px] font-semibold text-quiet"
            >
              {fromLayaway
                ? "Una venta de un separado se reversa completa"
                : "Elige qué se reversa"}
            </h2>
            <ul className="flex flex-col gap-1.5">
              {standing.map(({ line, index }) => {
                const name = names.get(line.productId) ?? "Producto";
                const choice = choiceOf(index);
                return (
                  <li key={index} className={card}>
                    <div className="flex items-start gap-3">
                      <span className="min-w-0 flex-1">
                        <strong className="block text-sm">{name}</strong>
                        <span className="block text-xs text-quiet">
                          {line.quantity} × {formatPesos(line.unitPrice)} ={" "}
                          {formatPesos(line.quantity * line.unitPrice)}
                        </span>
                        {line.serials.length > 0 ? (
                          <span className="block font-mono text-[12px] text-quiet">
                            {line.serials.map((s) => `Serial ${s}`).join(" · ")}
                          </span>
                        ) : null}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={choice.chosen}
                        aria-label={`Reversar ${name}`}
                        disabled={fromLayaway}
                        className={toggle}
                        onClick={() =>
                          choose(index, { chosen: !choice.chosen })
                        }
                      >
                        <span
                          aria-hidden="true"
                          className={`${knob} ${choice.chosen ? "translate-x-5" : ""}`}
                        />
                      </button>
                    </div>
                    {choice.chosen ? (
                      <div className="flex items-start gap-3 border-t border-line pt-2">
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-semibold">
                            Vuelve al Stock
                          </span>
                          <span className="block text-xs leading-[1.45] text-quiet">
                            Solo si volvió en buen estado para venderse. Si no,
                            el Stock no cambia.
                          </span>
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={choice.restock}
                          aria-label={`${name} vuelve al Stock`}
                          className={toggle}
                          onClick={() =>
                            choose(index, { restock: !choice.restock })
                          }
                        >
                          <span
                            aria-hidden="true"
                            className={`${knob} ${choice.restock ? "translate-x-5" : ""}`}
                          />
                        </button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {standing.length > 0 ? (
          <>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-semibold">
                Motivo de la reversión
              </span>
              <textarea
                aria-label="Motivo de la reversión"
                className="min-h-[76px] w-full rounded-[10px] bg-surface px-3 py-2.5 text-[15px] shadow-[0_0_0_1px_var(--color-line)] outline-0"
                placeholder="Ej.: el cliente lo devolvió"
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setError(null);
                }}
              />
            </label>
            {fromLayaway ? (
              <p className="rounded-xl bg-sunk px-3.5 py-2.5 text-[13px] leading-[1.45]">
                Sin reembolso: el dinero queda en el separado, que vuelve a
                estar pagado por completo con sus abonos.
              </p>
            ) : (
              <p className="flex items-baseline justify-between rounded-xl bg-warn-soft px-3.5 py-2.5 text-[13px] text-warn">
                <span className="font-semibold">Reembolso pendiente</span>
                <strong className="text-[15px]">{formatPesos(refund)}</strong>
              </p>
            )}
            <p className="text-xs leading-[1.45] text-quiet">
              La venta queda registrada; la reversión se anota a su lado.
              {fromLayaway
                ? null
                : " El reembolso queda pendiente hasta que registres que entregaste el dinero."}
            </p>
          </>
        ) : null}
      </div>

      {standing.length > 0 ? (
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
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-bad px-[18px] text-[15px] font-semibold text-white disabled:opacity-45"
          >
            Reversar
            {chosen.length === standing.length && undone.size === 0
              ? " toda la venta"
              : chosen.length === 1
                ? " 1 producto"
                : ` ${chosen.length} productos`}
          </button>
        </footer>
      ) : null}
    </form>
  );
}
