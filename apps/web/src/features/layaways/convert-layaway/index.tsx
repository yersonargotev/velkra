import { useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import {
  convertLayaway,
  type ConvertLayawayError,
} from "@velkra/core/layaways";
import type { Sale } from "@velkra/core/sales";
import { Icon } from "@velkra/ui/components/icon";
import { formatPesos } from "@velkra/ui/lib/format";

import { customersCollection } from "../../../adapters/customers-collection";
import { devicePorts } from "../../../adapters/device-ports";
import { layawaysCollection } from "../../../adapters/layaways-collection";
import { productsCollection } from "../../../adapters/products-collection";
import { currentActor } from "../../../adapters/session";
import { SerialFields } from "../../catalog/serial-fields";

const MESSAGES: Record<
  Exclude<ConvertLayawayError["kind"], "SerialRepeated" | "SerialAlreadySold">,
  string
> = {
  LayawayNotFound: "Ese separado no existe en este teléfono.",
  LayawayNotPaidInFull: "El separado aún tiene saldo.",
  LayawayCompleted: "El separado ya se convirtió en venta.",
  LayawayCancelled: "El separado está cancelado.",
  LinesDoNotMatch: "El separado cambió. Vuelve a abrir la conversión.",
  ProductNotFound: "Un producto del separado no existe en este teléfono.",
  SerialRequired: "Cada unidad serializada necesita su serial.",
  MoreSerialsThanUnits: "Hay más seriales que unidades.",
  ProductNotSerialized: "Un producto del separado no lleva serial.",
};

function message(error: ConvertLayawayError) {
  if (error.kind === "SerialRepeated")
    return `El serial ${error.serial} está dos veces en la venta.`;
  if (error.kind === "SerialAlreadySold")
    return `El serial ${error.serial} ya se vendió en otra venta.`;
  return MESSAGES[error.kind];
}

/** How a line is handed over: its serials as typed, and whether it waits. */
type Handover = { serials: string[]; pendingDelivery: boolean };

/**
 * Converting a Layaway paid in full into a Sale at its held prices, which its
 * Installments paid: no new money enters the Register. Each line is picked
 * up now or left as a Pending Delivery, a Serialized Product's units with
 * their serials. Recorded Stock never blocks it.
 */
export function ConvertLayaway({
  layawayId,
  onBack,
  onConverted,
}: {
  layawayId: string;
  onBack: () => void;
  onConverted: (sale: Sale) => void;
}) {
  const { data: layaways, isReady } = useLiveQuery((q) =>
    q.from({ layaway: layawaysCollection }),
  );
  const { data: customers } = useLiveQuery((q) =>
    q.from({ customer: customersCollection }),
  );
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const [handovers, setHandovers] = useState<Record<number, Handover>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const layaway = layaways.find(({ id }) => id === layawayId);
  const customer = customers.find(({ id }) => id === layaway?.customerId);
  const byId = new Map(products.map((product) => [product.id, product]));
  const lines = (layaway?.lines ?? []).map((line, index) => {
    const product = byId.get(line.productId);
    const serialized = product?.serialized ?? false;
    return {
      index,
      productId: line.productId,
      quantity: line.quantity,
      heldPrice: line.heldPrice,
      name: product?.details.name ?? "Producto",
      serialized,
      handover: handovers[index] ?? {
        serials: serialized
          ? Array.from({ length: line.quantity }, () => "")
          : [],
        pendingDelivery: false,
      },
    };
  });

  function hand(index: number, next: Partial<Handover>) {
    const line = lines[index];
    if (!line) return;
    setHandovers({ ...handovers, [index]: { ...line.handover, ...next } });
    setError(null);
  }

  async function submit() {
    const lacking = lines.find(
      (line) =>
        line.serialized &&
        line.handover.serials.some((serial) => !serial.trim()),
    );
    if (lacking) {
      setError(`Falta el serial de ${lacking.name}.`);
      return;
    }
    setSaving(true);
    const result = await convertLayaway(devicePorts, currentActor(), {
      layawayId,
      lines: lines.map(({ handover }) => handover),
    });
    setSaving(false);
    if (result.ok) onConverted(result.sale);
    else setError(message(result.error));
  }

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
          <h1 className="text-base font-bold">Convertir en venta</h1>
          <p className="text-xs text-quiet">
            {customer?.details?.name ?? "Cliente"}
          </p>
        </div>
      </header>

      {layaway ? (
        <>
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 pt-1 pb-5">
            <section aria-labelledby="conversion-lines-title">
              <h2
                id="conversion-lines-title"
                className="mb-2 text-[13px] font-semibold text-quiet"
              >
                Productos que recibe
              </h2>
              <ul className="flex flex-col gap-1.5">
                {lines.map((line) => (
                  <li
                    key={`${line.index}-${line.productId}`}
                    className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
                  >
                    <strong className="block text-sm">{line.name}</strong>
                    <span className="flex justify-between text-[13px]">
                      <span className="text-quiet">
                        {line.quantity} x {formatPesos(line.heldPrice)}
                      </span>
                      <span>{formatPesos(line.quantity * line.heldPrice)}</span>
                    </span>
                    {line.serialized ? (
                      <div className="mt-2 flex flex-col gap-1.5">
                        <SerialFields
                          name={line.name}
                          serials={line.handover.serials}
                          placeholder="Serial de la unidad"
                          onSerials={(serials) => hand(line.index, { serials })}
                        />
                      </div>
                    ) : null}
                    <label className="mt-2 flex min-h-10 items-center gap-2 border-t border-line pt-2 text-[13px] font-semibold">
                      <input
                        type="checkbox"
                        aria-label={`Se entrega después: ${line.name}`}
                        className="size-5 flex-none accent-brand"
                        checked={line.handover.pendingDelivery}
                        onChange={(event) =>
                          hand(line.index, {
                            pendingDelivery: event.target.checked,
                          })
                        }
                      />
                      Se entrega después
                    </label>
                  </li>
                ))}
              </ul>
            </section>

            <section
              aria-label="Pago de la venta"
              className="flex flex-col gap-1 rounded-xl bg-surface p-3 text-[13px] shadow-[0_0_0_1px_var(--color-line)]"
            >
              <p className="flex justify-between text-[15px]">
                <span className="text-quiet">Pagado con los abonos</span>
                <strong>{formatPesos(layaway.total)}</strong>
              </p>
              <p className="text-xs leading-[1.45] text-quiet">
                No entra dinero nuevo a la caja. El Stock no bloquea la venta.
              </p>
            </section>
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
            <button
              type="button"
              disabled={saving}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white disabled:opacity-45"
              onClick={() => void submit()}
            >
              Convertir en venta · {formatPesos(layaway.total)}
            </button>
          </footer>
        </>
      ) : isReady ? (
        <p className="px-4 py-5 text-center text-[13px] text-quiet">
          Ese separado no existe en este teléfono.
        </p>
      ) : null}
    </div>
  );
}
