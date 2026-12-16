import { formatDigits, formatPesos } from "@velkra/ui/lib/format";

const moneyClass =
  "flex min-h-11 min-w-0 flex-1 items-center gap-1 rounded-[10px] bg-sunk px-3";

/** Digits only, at most twelve, which stay exact as integer pesos. */
function digits(typed: string, max = 12) {
  return typed.replace(/\D/g, "").slice(0, max);
}

/**
 * What the Administrator types for one Product received: its unit cost
 * beside the previous cost and the Reference Price, and an optional new
 * Reference Price. Both hold the digits typed.
 */
export function LineCosts({
  name,
  previousCost,
  referencePrice,
  unitCost,
  newPrice,
  onUnitCost,
  onNewPrice,
}: {
  name: string;
  previousCost: number | undefined;
  referencePrice: number | null;
  unitCost: string;
  newPrice: string;
  onUnitCost: (digits: string) => void;
  onNewPrice: (digits: string) => void;
}) {
  return (
    <>
      <p className="mt-2 text-xs text-quiet">
        {previousCost === undefined
          ? "Sin costo anterior"
          : `Costo anterior ${formatPesos(previousCost)}`}{" "}
        ·{" "}
        {referencePrice === null
          ? "Sin precio de referencia"
          : `Precio de referencia ${formatPesos(referencePrice)}`}
      </p>
      <div className="mt-1.5 flex gap-2">
        <span className={moneyClass}>
          <span className="font-semibold text-faint">$</span>
          <input
            aria-label={`Costo unitario de ${name}`}
            inputMode="numeric"
            autoComplete="off"
            placeholder="Costo unitario"
            className="h-11 min-w-0 flex-1 bg-transparent text-[16px] font-semibold outline-0"
            value={formatDigits(unitCost)}
            onChange={(event) => onUnitCost(digits(event.target.value))}
          />
        </span>
        <span className={moneyClass}>
          <span className="font-semibold text-faint">$</span>
          <input
            aria-label={`Nuevo precio de referencia de ${name}`}
            inputMode="numeric"
            autoComplete="off"
            placeholder="Nuevo precio (opcional)"
            className="h-11 min-w-0 flex-1 bg-transparent text-[14px] font-semibold outline-0"
            value={formatDigits(newPrice)}
            onChange={(event) => onNewPrice(digits(event.target.value))}
          />
        </span>
      </div>
    </>
  );
}
