import { useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import type { Product } from "@velkra/core/catalog";
import {
  type Payable,
  type Purchase,
  recordSupplierReturn,
  type RecordSupplierReturnError,
  type SupplierReturnOutcome,
  unitsNotReturned,
} from "@velkra/core/purchasing";
import { listStock } from "@velkra/core/stock";
import { formatPesos } from "@velkra/ui/lib/format";

import { devicePorts } from "../../../adapters/device-ports";
import { stockCollection } from "../../../adapters/products-collection";
import { currentActor } from "../../../adapters/session";

const alertClass =
  "rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad";
const inputClass =
  "min-h-[46px] w-full rounded-[10px] bg-sunk px-3 text-[15px] outline-0";

const MESSAGES: Record<
  Exclude<
    RecordSupplierReturnError["kind"],
    "MoreThanReceived" | "SerialNotReturnable" | "SerialMissing"
  >,
  string
> = {
  AdministratorOnly: "Solo un Administrador registra devoluciones.",
  PurchaseNotFound: "Esa compra no existe en este teléfono.",
  PurchaseVoided: "Esta compra está anulada.",
  NothingReturned: "Escribe cuántas unidades devuelves.",
  QuantityNotWholeNumber: "Cada cantidad es un número entero mayor que cero.",
  ProductNotInPurchase: "Un producto de la devolución no está en esta compra.",
  ProductReturnedTwice: "Un producto está dos veces en la devolución.",
  MoreSerialsThanUnits: "Marcaste más seriales que unidades.",
};

function message(
  error: RecordSupplierReturnError,
  name: (productId: string) => string,
) {
  if (error.kind === "MoreThanReceived")
    return error.left === 1
      ? `De ${name(error.productId)} queda 1 unidad por devolver.`
      : `De ${name(error.productId)} quedan ${error.left} unidades por devolver.`;
  if (error.kind === "SerialNotReturnable")
    return `El serial ${error.serial} no está en Stock de esta compra.`;
  if (error.kind === "SerialMissing")
    return `Marca el serial de cada unidad de ${name(error.productId)} que devuelves.`;
  return MESSAGES[error.kind];
}

type Draft = { quantity: string; serials: string[] };

/**
 * The Administrator sends products from a Purchase back to its Supplier:
 * how many units of each Product, and a serialized unit by its serial. She
 * sees what they cost and how much comes off the Payable; what goes beyond
 * it is money the Supplier hands back later, as Other Income.
 */
export function RecordSupplierReturn({
  purchase,
  payable,
  products,
  onReturned,
  onCancel,
}: {
  purchase: Purchase;
  payable: Payable | undefined;
  products: ReadonlyMap<string, Product>;
  onReturned: (outcome: SupplierReturnOutcome) => void;
  onCancel: () => void;
}) {
  const { data: stock } = useLiveQuery((q) =>
    q.from({ stock: stockCollection }),
  );
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const inStock = new Map(stock.map((s) => [s.productId, new Set(s.serials)]));
  const costs = new Map(
    purchase.lines.map((line) => [line.productId, line.unitCost]),
  );
  const lines = unitsNotReturned(purchase).filter(
    ({ quantity }) => quantity > 0,
  );
  const name = (productId: string) =>
    products.get(productId)?.details.name ?? "Producto";
  const draft = (productId: string): Draft =>
    drafts[productId] ?? { quantity: "", serials: [] };
  const value = lines.reduce(
    (sum, { productId }) =>
      sum +
      Number(draft(productId).quantity || 0) * (costs.get(productId) ?? 0),
    0,
  );
  const balance = payable?.balance ?? 0;

  function change(productId: string, next: Partial<Draft>) {
    setDrafts((current) => ({
      ...current,
      [productId]: { ...draft(productId), ...next },
    }));
    setError(null);
  }

  function toggleSerial(productId: string, serial: string, on: boolean) {
    const { quantity, serials } = draft(productId);
    const chosen = on
      ? [...serials, serial]
      : serials.filter((candidate) => candidate !== serial);
    // Marking a serial counts its unit.
    change(productId, {
      serials: chosen,
      quantity: String(Math.max(Number(quantity || 0), chosen.length)),
    });
  }

  async function submit() {
    setSaving(true);
    setError(null);
    const result = await recordSupplierReturn(
      devicePorts,
      currentActor(),
      {
        purchaseId: purchase.id,
        lines: lines
          .map(({ productId }) => ({
            productId,
            quantity: Number(draft(productId).quantity || 0),
            serials: draft(productId).serials,
          }))
          .filter(({ quantity }) => quantity > 0),
      },
      () => listStock(devicePorts),
    );
    setSaving(false);
    if (result.ok) onReturned(result.supplierReturn);
    else setError(message(result.error, name));
  }

  return (
    <form
      aria-label="Devolver al proveedor"
      className="flex flex-col gap-3 rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <strong className="text-sm">Devolver al proveedor</strong>
      <p className="text-[13px] leading-[1.45] text-quiet">
        Lo que devuelves sale del Stock y se descuenta de lo que se le debe por
        esta compra. Si el proveedor la cambia, la reposición es otra compra.
      </p>
      <ul className="flex flex-col gap-3">
        {lines.map(({ productId, quantity, serials }) => {
          const returnable = serials.filter((serial) =>
            inStock.get(productId)?.has(serial),
          );
          const unitCost = costs.get(productId) ?? null;
          return (
            <li key={productId} className="flex flex-col gap-1.5">
              <label className="block">
                <span className="mb-1.5 block text-[13px] font-semibold">
                  Unidades a devolver de {name(productId)}
                </span>
                <input
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="0"
                  className={inputClass}
                  value={draft(productId).quantity}
                  onChange={(event) =>
                    change(productId, {
                      quantity: event.target.value
                        .replace(/\D/g, "")
                        .slice(0, 4),
                    })
                  }
                />
              </label>
              <span className="text-xs text-quiet">
                {quantity === 1
                  ? "Queda 1 unidad de esta compra"
                  : `Quedan ${quantity} unidades de esta compra`}
                {unitCost === null
                  ? ""
                  : ` · Costo unitario ${formatPesos(unitCost)}`}
              </span>
              {returnable.length > 0 ? (
                <fieldset className="flex flex-wrap gap-1.5">
                  <legend className="mb-1 text-xs font-semibold">
                    Seriales que devuelves
                  </legend>
                  {returnable.map((serial) => (
                    <label
                      key={serial}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-sunk px-3 font-mono text-xs"
                    >
                      <input
                        type="checkbox"
                        aria-label={`Devolver serial ${serial}`}
                        checked={draft(productId).serials.includes(serial)}
                        onChange={(event) =>
                          toggleSerial(productId, serial, event.target.checked)
                        }
                      />
                      {serial}
                    </label>
                  ))}
                </fieldset>
              ) : null}
            </li>
          );
        })}
      </ul>
      {payable && value > 0 ? (
        <p className="text-[13px] leading-[1.45] font-medium">
          Valor de la devolución {formatPesos(value)}.{" "}
          {value > balance
            ? `Se descuentan ${formatPesos(balance)} de lo que se debe; los ${formatPesos(value - balance)} restantes el proveedor los devuelve en dinero: regístralos como otro ingreso cuando los recibas.`
            : `Se descuentan ${formatPesos(value)} de lo que se debe.`}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className={alertClass}>
          {error}
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          className="min-h-11 rounded-xl bg-sunk text-[14px] font-semibold"
          onClick={onCancel}
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={saving}
          className="min-h-11 rounded-xl bg-brand text-[14px] font-semibold text-white disabled:opacity-45"
        >
          Registrar devolución
        </button>
      </div>
    </form>
  );
}
