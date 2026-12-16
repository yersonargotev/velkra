import { eq, useLiveQuery } from "@tanstack/react-db";
import { useMemo, useState } from "react";

import { type Product, productSearch } from "@velkra/core/catalog";
import {
  changeSaleProduct,
  type ChangeSaleProductError,
  reversedLines,
  type Sale,
  type SaleReversal,
} from "@velkra/core/sales";
import { Icon } from "@velkra/ui/components/icon";
import { formatPesos } from "@velkra/ui/lib/format";

import { devicePorts } from "../../../adapters/device-ports";
import { productsCollection } from "../../../adapters/products-collection";
import { salesCollection } from "../../../adapters/sales-collection";
import { currentActor } from "../../../adapters/session";
import { transferAccountsCollection } from "../../../adapters/transfer-accounts-collection";
import { PriceBadge } from "../../catalog/product-list";
import { SerialFields } from "../../catalog/serial-fields";
import { salesReceiptNumber } from "../sales-receipt/receipt";

const MESSAGES: Record<
  Exclude<
    ChangeSaleProductError["kind"],
    "SerialRepeated" | "SerialAlreadySold" | "PaymentsDoNotMatchDifference"
  >,
  string
> = {
  AdministratorOnly: "Solo un Administrador cambia productos de una venta.",
  SaleNotFound: "Esa venta no existe en este teléfono.",
  LayawaySale:
    "Una venta de un separado se reversa completa; el separado vuelve a estar pagado y allí se cambia el producto.",
  LineNotFound: "Ese producto no está en la venta.",
  LineAlreadyReversed: "Ese producto ya fue reversado o cambiado.",
  ReasonMissing: "Falta el motivo.",
  QuantityNotWholeNumber: "La cantidad es un número entero.",
  PriceNotPositivePesos: "El precio acordado debe ser mayor que cero.",
  ProductNotFound: "Ese producto no existe en este teléfono.",
  ReferencePriceMissing:
    "Ese producto no tiene precio de referencia: fíjalo primero.",
  SameProduct: "Elige otro producto, u otra unidad con otro serial.",
  SerialRequired: "Cada unidad serializada necesita su serial.",
  MoreSerialsThanUnits: "Hay más seriales que unidades.",
  ProductNotSerialized: "Ese producto no lleva serial.",
  NoPayments: "Falta cómo paga la diferencia.",
  PaymentNotPositivePesos: "Cada forma de pago necesita un monto.",
  PaymentMethodRepeated: "Cada forma de pago va una sola vez.",
  TransferAccountUnavailable: "Esa cuenta ya no está disponible.",
  EvidenceOnCash: "El comprobante va solo con transferencias.",
  PhotoInvalid: "La foto no se pudo guardar. Tómala de nuevo.",
};

function message(error: ChangeSaleProductError) {
  if (error.kind === "SerialRepeated")
    return `El serial ${error.serial} está repetido.`;
  if (error.kind === "SerialAlreadySold")
    return `El serial ${error.serial} ya se vendió.`;
  if (error.kind === "PaymentsDoNotMatchDifference")
    return `La diferencia a pagar es ${formatPesos(error.difference)}.`;
  return MESSAGES[error.kind];
}

/** How many search results show at once; typing narrows the rest. */
const HITS = 6;
const CASH = "cash";

const stepper =
  "inline-flex size-9 items-center justify-center rounded-lg bg-sunk disabled:opacity-45";
const toggle =
  "relative h-7 w-12 flex-none rounded-full bg-line transition-colors aria-checked:bg-brand";
const knob =
  "absolute top-0.5 left-0.5 size-6 rounded-full bg-white shadow transition-transform";
const segment =
  "min-h-10 truncate rounded-lg px-1.5 text-[13px] font-semibold aria-pressed:bg-surface aria-pressed:text-brand aria-pressed:shadow-[0_1px_3px_rgba(0,0,0,0.1)]";
const field =
  "min-h-[46px] w-full rounded-[10px] bg-surface px-3 text-[15px] shadow-[0_0_0_1px_var(--color-line)] outline-0";

/**
 * A Product Change on a Sale: the Administrator replaces one line with
 * another product, found by search, or a serialized unit with another unit.
 * The line's units go back to Stock only if they came back sellable. The new
 * product is a Sale of its own, paid first with what the line was paid: the
 * Customer pays any difference now, and what the line was paid beyond it is
 * a pending Refund.
 */
export function ChangeSaleProduct({
  saleId,
  line,
  onBack,
  onChanged,
}: {
  saleId: string;
  /** The replaced line's place in the Sale. */
  line: number;
  onBack: () => void;
  /** Receives the new Sale and the change recorded beside the original. */
  /** Called with the new Sale's id and what to tell the Administrator. */
  onChanged: (saleId: string, notice: string) => void;
}) {
  const { data: sales, isReady } = useLiveQuery((q) =>
    q.from({ sale: salesCollection }),
  );
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const { data: accounts } = useLiveQuery((q) =>
    q
      .from({ account: transferAccountsCollection })
      .where(({ account }) => eq(account.active, true))
      .orderBy(({ account }) => account.position, "asc"),
  );
  const search = useMemo(() => productSearch(products), [products]);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<Product | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [price, setPrice] = useState("");
  const [serials, setSerials] = useState<string[]>([]);
  const [restock, setRestock] = useState(false);
  const [method, setMethod] = useState(CASH);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const sale = sales.find(({ id }) => id === saleId);
  const replaced =
    sale && !reversedLines(sale).has(line) ? sale.lines[line] : undefined;
  const names = new Map(products.map((p) => [p.id, p.details.name]));
  const replacedName = replaced
    ? (names.get(replaced.productId) ?? "Producto")
    : "";
  // Another unit of the same Serialized Product is a change too.
  const hits = query.trim()
    ? search(query)
        .filter(
          (product) => product.id !== replaced?.productId || product.serialized,
        )
        .slice(0, HITS)
    : [];
  const unitPrice = Number(price.replaceAll(/\D/g, "")) || 0;
  const paidForLine = replaced ? replaced.quantity * replaced.unitPrice : 0;
  const newValue = chosen ? quantity * unitPrice : 0;
  const difference = newValue - paidForLine;

  function choose(product: Product) {
    setChosen(product);
    setQuantity(1);
    setPrice(String(product.referencePrice ?? ""));
    setSerials(product.serialized ? [""] : []);
    setQuery("");
    setError(null);
  }

  function changeQuantity(units: number) {
    setQuantity(units);
    if (chosen?.serialized)
      setSerials(
        Array.from({ length: units }, (_, unit) => serials[unit] ?? ""),
      );
  }

  async function submit() {
    if (!chosen) {
      setError("Busca y elige el producto nuevo.");
      return;
    }
    setSaving(true);
    const result = await changeSaleProduct(devicePorts, currentActor(), {
      saleId,
      line,
      restock,
      reason,
      productId: chosen.id,
      quantity,
      unitPrice,
      serials,
      payments:
        difference > 0
          ? [
              {
                method:
                  method === CASH ? "cash" : { transferAccountId: method },
                amount: difference,
                evidencePhoto: null,
              },
            ]
          : [],
    });
    setSaving(false);
    if (result.ok)
      onChanged(result.sale.id, changeNotice(result.sale, result.change));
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
          <h1 className="text-base font-bold">Cambiar producto</h1>
          <p className="text-xs text-quiet">
            {sale ? `Recibo ${salesReceiptNumber(sale)}` : ""}
          </p>
        </div>
      </header>

      {sale && replaced ? (
        <>
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 pt-1 pb-5">
            <section
              aria-label="Producto que sale"
              className="flex flex-col gap-2 rounded-xl bg-sunk px-3 py-[11px]"
            >
              <span>
                <span className="block text-xs text-quiet">
                  Sale de la venta
                </span>
                <strong className="block text-sm">{replacedName}</strong>
                <span className="block text-[13px] text-quiet">
                  {replaced.quantity} x {formatPesos(replaced.unitPrice)} ·{" "}
                  {formatPesos(paidForLine)}
                </span>
                {replaced.serials.length > 0 ? (
                  <span className="block font-mono text-[12px] text-quiet">
                    {replaced.serials.map((s) => `Serial ${s}`).join(" · ")}
                  </span>
                ) : null}
              </span>
              <div className="flex items-start gap-3 border-t border-line pt-2">
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold">
                    Vuelve al Stock
                  </span>
                  <span className="block text-xs leading-[1.45] text-quiet">
                    Solo si volvió en buen estado para venderse. Si no, el Stock
                    no cambia.
                  </span>
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={restock}
                  aria-label={`${replacedName} vuelve al Stock`}
                  className={toggle}
                  onClick={() => setRestock(!restock)}
                >
                  <span
                    aria-hidden="true"
                    className={`${knob} ${restock ? "translate-x-5" : ""}`}
                  />
                </button>
              </div>
            </section>

            <label className="flex min-h-12 items-center gap-2 rounded-xl bg-surface pr-1 pl-3 shadow-[0_0_0_1px_var(--color-line)] focus-within:shadow-[0_0_0_2px_var(--color-brand)]">
              <span className="flex-none text-faint">
                <Icon name="search" />
              </span>
              <input
                type="search"
                aria-label="Buscar producto"
                placeholder="Buscar el producto nuevo"
                autoComplete="off"
                enterKeyHint="search"
                className="h-[46px] min-w-0 flex-1 bg-transparent text-[15px] outline-none"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>

            {query.trim() ? (
              <section aria-label="Resultados">
                {hits.length === 0 ? (
                  <p className="px-3 py-3 text-center text-[13px] text-quiet">
                    Nada con «{query.trim()}».
                  </p>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {hits.map((product) => (
                      <Hit
                        key={product.id}
                        product={product}
                        onChoose={() => choose(product)}
                      />
                    ))}
                  </ul>
                )}
              </section>
            ) : null}

            {chosen ? (
              <section
                aria-label="Producto que entra"
                className="flex flex-col gap-2 rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
              >
                <span>
                  <span className="block text-xs text-quiet">
                    Entra a la venta
                  </span>
                  <strong className="block text-sm">
                    {chosen.details.name}
                  </strong>
                  <span className="block text-xs text-quiet">
                    Referencia {formatPesos(chosen.referencePrice ?? 0)}
                  </span>
                </span>
                <div className="flex items-center gap-3">
                  <span className="flex flex-none items-center gap-2">
                    <button
                      type="button"
                      aria-label={`Menos ${chosen.details.name}`}
                      disabled={quantity <= 1}
                      className={stepper}
                      onClick={() => changeQuantity(quantity - 1)}
                    >
                      <Icon name="minus" size={16} />
                    </button>
                    <output
                      aria-label={`Cantidad de ${chosen.details.name}`}
                      className="min-w-6 text-center text-[15px] font-semibold"
                    >
                      {quantity}
                    </output>
                    <button
                      type="button"
                      aria-label={`Más ${chosen.details.name}`}
                      className={stepper}
                      onClick={() => changeQuantity(quantity + 1)}
                    >
                      <Icon name="plus" size={16} />
                    </button>
                  </span>
                  <label className="min-w-0 flex-1">
                    <span className="sr-only">
                      Precio acordado de {chosen.details.name}
                    </span>
                    <input
                      inputMode="numeric"
                      autoComplete="off"
                      className={field}
                      value={price}
                      onChange={(event) => {
                        setPrice(event.target.value);
                        setError(null);
                      }}
                    />
                  </label>
                </div>
                {chosen.serialized ? (
                  <SerialFields
                    name={chosen.details.name}
                    serials={serials}
                    placeholder="Serial de la unidad que se lleva"
                    onSerials={(typed) => {
                      setSerials(typed);
                      setError(null);
                    }}
                  />
                ) : null}
              </section>
            ) : null}

            <section
              aria-label="Después del cambio"
              className="flex flex-col gap-1 rounded-xl bg-surface p-3 text-[13px] shadow-[0_0_0_1px_var(--color-line)]"
            >
              <p className="flex justify-between">
                <span className="text-quiet">Pagado por lo que sale</span>
                <span>{formatPesos(paidForLine)}</span>
              </p>
              <p className="flex justify-between">
                <span className="text-quiet">Vale lo que entra</span>
                <span>{formatPesos(newValue)}</span>
              </p>
              {!chosen ? null : difference > 0 ? (
                <>
                  <p className="flex justify-between text-[15px]">
                    <span className="text-quiet">El cliente paga</span>
                    <strong>{formatPesos(difference)}</strong>
                  </p>
                  <fieldset className="mt-1 flex flex-col gap-1.5">
                    <legend className="pb-1.5 text-[13px] font-semibold">
                      Paga con
                    </legend>
                    <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-[11px] bg-sunk p-[3px]">
                      {[{ id: CASH, name: "Efectivo" }, ...accounts].map(
                        (option) => (
                          <button
                            key={option.id}
                            type="button"
                            aria-pressed={method === option.id}
                            className={segment}
                            onClick={() => setMethod(option.id)}
                          >
                            {option.name}
                          </button>
                        ),
                      )}
                    </div>
                  </fieldset>
                </>
              ) : difference < 0 ? (
                <p className="mt-1 rounded-xl bg-warn-soft px-3 py-2 font-medium text-warn">
                  Reembolso pendiente: {formatPesos(-difference)}. Regístralo
                  cuando entregues el dinero.
                </p>
              ) : (
                <p className="font-medium">Sin diferencia que pagar.</p>
              )}
              <p className="text-xs leading-[1.45] text-quiet">
                La venta queda registrada; el producto nuevo sale en una venta
                propia, con su recibo.
              </p>
            </section>

            <label className="block">
              <span className="mb-1.5 block text-[13px] font-semibold">
                Motivo del cambio
              </span>
              <input
                autoComplete="off"
                placeholder="Ej.: el cliente prefirió otro modelo"
                className={field}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setError(null);
                }}
              />
            </label>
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
              data-ready={chosen !== null}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white data-[ready=false]:opacity-45"
              onClick={() => void submit()}
            >
              Cambiar producto
            </button>
          </footer>
        </>
      ) : isReady ? (
        <p className="px-4 py-5 text-center text-[13px] text-quiet">
          Ese producto de la venta no existe o ya fue cambiado.
        </p>
      ) : null}
    </div>
  );
}

/** A search result: a Product without a Reference Price cannot be sold. */
function Hit({
  product,
  onChoose,
}: {
  product: Product;
  onChoose: () => void;
}) {
  const description = (
    <span className="min-w-0 flex-1">
      <strong className="block truncate text-sm">{product.details.name}</strong>
      <span className="mt-1 flex flex-wrap gap-1">
        <PriceBadge price={product.referencePrice} />
      </span>
    </span>
  );
  if (product.referencePrice === null)
    return (
      <li className="rounded-xl bg-surface px-3 py-2 shadow-[0_0_0_1px_var(--color-line)]">
        <div className="flex items-center gap-3">{description}</div>
        <p className="mt-1.5 text-xs leading-[1.45] text-bad">
          Sin precio de referencia: fíjalo antes de venderlo.
        </p>
      </li>
    );
  return (
    <li>
      <button
        type="button"
        className="flex min-h-12 w-full items-center gap-3 rounded-xl bg-surface px-3 py-2 text-left shadow-[0_0_0_1px_var(--color-line)]"
        onClick={onChoose}
      >
        {description}
        <span className="text-[13px] font-semibold text-brand">Elegir</span>
      </button>
    </li>
  );
}

/** What the Administrator reads on the new Sale: what was paid or is owed. */
function changeNotice(sale: Sale, change: SaleReversal) {
  if (change.refund > 0)
    return `Producto cambiado · reembolso pendiente ${formatPesos(change.refund)}`;
  const paid = sale.payments.reduce((sum, { amount }) => sum + amount, 0);
  return paid > 0
    ? `Producto cambiado · el cliente pagó ${formatPesos(paid)}`
    : "Producto cambiado";
}
