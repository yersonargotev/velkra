import { useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import type { Product } from "@velkra/core/catalog";
import {
  recordStockCount,
  type RecordStockCountError,
} from "@velkra/core/stock";
import { Icon } from "@velkra/ui/components/icon";
import { formatSigned } from "@velkra/ui/lib/format";

import { devicePorts } from "../../../adapters/device-ports";
import {
  productsCollection,
  stockCollection,
} from "../../../adapters/products-collection";
import { currentActor, useSession } from "../../../adapters/session";

const MESSAGES: Record<
  Exclude<RecordStockCountError["kind"], "SerialRepeated">,
  string
> = {
  NothingCounted: "Anota cuántos hay de al menos un producto.",
  CountNotWholeNumber: "Cada cantidad es un número entero.",
  ProductCountedTwice: "Un producto está dos veces en el conteo.",
  ProductNotFound: "Un producto del conteo no existe en este teléfono.",
  ProductNotSerialized: "Un producto del conteo no lleva serial.",
  MoreSerialsThanUnits: "Hay más seriales que unidades contadas.",
};

function message(error: RecordStockCountError) {
  return error.kind === "SerialRepeated"
    ? `El serial ${error.serial} está dos veces en el conteo.`
    : MESSAGES[error.kind];
}

/** At most this many serial fields per line; more units stay pending. */
const SERIAL_FIELDS = 50;

const alertClass =
  "rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad";
const badge = "rounded-full px-2 text-[11px] leading-5 font-semibold";

/**
 * A line of the count being taken: what was typed, and when. A Serialized
 * Product's units each have a serial field; a blank one stays pending.
 */
type DraftLine = {
  productId: string;
  counted: string;
  serials: string[];
  notedAt: Date | null;
};

/** Lowercase, without accents, for matching what the User types. */
function plain(text: string) {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

function identityLine(product: Product) {
  const { brand, reference, color } = product.details;
  return [product.category?.name, brand, reference, color]
    .filter(Boolean)
    .join(" · ");
}

function matches(product: Product, query: string) {
  const { name, brand, reference, color } = product.details;
  const text = plain(
    [name, brand, reference, color, product.category?.name].join(" "),
  );
  return plain(query)
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/**
 * A Stock Count of any subset of Products: the User adds Products by search
 * and notes how many there are, and the serial of each unit of a Serialized
 * Product, or leaves it pending. A Seller counts blind, never seeing
 * recorded Stock, and sends the count to the Administrator's review; the
 * Administrator sees the differences, and her count applies at once.
 */
export function RecordStockCount({
  productId,
  onBack,
  onRecorded,
}: {
  /** A Product to start the count with. */
  productId: string | undefined;
  onBack: () => void;
  onRecorded: (notice: string) => void;
}) {
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const { data: stock } = useLiveQuery((q) =>
    q.from({ stock: stockCollection }),
  );
  const session = useSession();
  const blind = session?.actor.role !== "administrator";
  const [lines, setLines] = useState<DraftLine[]>(
    productId ? [{ productId, counted: "", serials: [], notedAt: null }] : [],
  );
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const byId = new Map(products.map((product) => [product.id, product]));
  const quantities = new Map(stock.map((s) => [s.productId, s.quantity]));
  const inCount = new Set(lines.map((line) => line.productId));
  const hits = query.trim()
    ? products
        .filter(
          (product) => !inCount.has(product.id) && matches(product, query),
        )
        .toSorted((a, b) => a.details.name.localeCompare(b.details.name, "es"))
        .slice(0, 6)
    : [];
  const noted = lines.filter((line) => line.counted !== "");

  function change(index: number, next: Partial<DraftLine>) {
    setLines((current) =>
      current.map((line, i) => (i === index ? { ...line, ...next } : line)),
    );
    setError(null);
  }

  async function submit() {
    setSaving(true);
    setError(null);
    const result = await recordStockCount(devicePorts, currentActor(), {
      lines: noted.map((line) => ({
        productId: line.productId,
        counted: Number(line.counted),
        serials: line.serials.slice(0, Number(line.counted)),
        notedAt: line.notedAt ?? new Date(),
      })),
    });
    setSaving(false);
    if (!result.ok) {
      setError(message(result.error));
      return;
    }
    const { adjustments } = result;
    onRecorded(
      blind
        ? "Conteo enviado a revisión"
        : adjustments === 0
          ? "Conteo registrado · todo coincide"
          : `Conteo registrado · ${adjustments} ${adjustments === 1 ? "ajuste aplicado" : "ajustes aplicados"}`,
    );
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
          <h1 className="text-base font-bold">Conteo de Stock</h1>
          <p className="text-xs text-quiet">
            {blind
              ? "A ciegas: no ves el Stock registrado"
              : "Lo que cuentas se aplica al registrar"}
          </p>
        </div>
      </header>

      <form
        aria-label="Conteo de Stock"
        className="flex flex-1 flex-col gap-4 px-4 pt-1 pb-8"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label className="block">
          <span className="mb-1.5 block text-[13px] font-semibold">
            Buscar producto
          </span>
          <input
            type="search"
            autoComplete="off"
            placeholder="Nombre, marca, referencia o color"
            className="min-h-[46px] w-full rounded-[10px] bg-surface px-3 text-[15px] shadow-[0_0_0_1px_var(--color-line)] outline-0"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {query.trim() ? (
          <section aria-label="Resultados">
            {hits.length === 0 ? (
              <p className="px-3 py-3 text-center text-[13px] text-quiet">
                Ningún producto coincide.
              </p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {hits.map((product) => (
                  <li key={product.id}>
                    <button
                      type="button"
                      className="flex min-h-12 w-full items-center gap-3 rounded-xl bg-surface px-3 py-2 text-left shadow-[0_0_0_1px_var(--color-line)]"
                      onClick={() => {
                        setLines((current) => [
                          ...current,
                          {
                            productId: product.id,
                            counted: "",
                            serials: [],
                            notedAt: null,
                          },
                        ]);
                        setQuery("");
                      }}
                    >
                      <span className="min-w-0 flex-1">
                        <strong className="block truncate text-sm">
                          {product.details.name}
                        </strong>
                        <span className="block truncate text-xs text-quiet">
                          {identityLine(product)}
                        </span>
                      </span>
                      <span className="text-[13px] font-semibold text-brand">
                        Agregar
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        <section aria-labelledby="count-lines-title">
          <h2
            id="count-lines-title"
            className="mb-2 text-[13px] font-semibold text-quiet"
          >
            Productos a contar
          </h2>
          {lines.length === 0 ? (
            <p className="px-3 py-5 text-center text-[13px] leading-[1.45] text-quiet">
              Busca los productos que tienes enfrente y anota cuántos hay.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {lines.map((line, index) => {
                const product = byId.get(line.productId);
                const name = product?.details.name ?? "Producto";
                const recorded = quantities.get(line.productId) ?? null;
                const counted =
                  line.counted === "" ? null : Number(line.counted);
                return (
                  <li
                    key={line.productId}
                    className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
                  >
                    <div className="flex items-center gap-3">
                      <span className="min-w-0 flex-1">
                        <strong className="block truncate text-sm">
                          {name}
                        </strong>
                        <span className="block truncate text-xs text-quiet">
                          {product ? identityLine(product) : ""}
                        </span>
                      </span>
                      <input
                        aria-label={`Contado de ${name}`}
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder="—"
                        className="h-11 w-20 flex-none rounded-[10px] bg-sunk px-3 text-center text-[16px] font-semibold outline-0"
                        value={line.counted}
                        onChange={(event) => {
                          const digits = event.target.value
                            .replace(/\D/g, "")
                            .slice(0, 6);
                          change(index, {
                            counted: digits,
                            // Noted when the User writes what she sees.
                            notedAt: digits === "" ? null : new Date(),
                          });
                        }}
                      />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      {blind ? (
                        <span className={`${badge} bg-sunk text-quiet`}>
                          {counted === null ? "Sin anotar" : "Anotado"}
                        </span>
                      ) : (
                        <>
                          <span className={`${badge} bg-sunk text-quiet`}>
                            {recorded === null
                              ? "Sin contar"
                              : `Registrado: ${recorded}`}
                          </span>
                          {counted === null ? null : recorded === null ? (
                            <span className={`${badge} bg-ok-soft text-ok`}>
                              Fija el Stock
                            </span>
                          ) : counted === recorded ? (
                            <span className={`${badge} bg-ok-soft text-ok`}>
                              Coincide
                            </span>
                          ) : (
                            <span className={`${badge} bg-warn-soft text-warn`}>
                              Diferencia {formatSigned(counted - recorded)}
                            </span>
                          )}
                        </>
                      )}
                      {product?.serialized && counted ? (
                        <PendingSerials line={line} counted={counted} />
                      ) : null}
                      <button
                        type="button"
                        aria-label={`Quitar ${name}`}
                        className="ml-auto min-h-8 rounded-full px-2.5 text-[12px] font-semibold text-quiet"
                        onClick={() =>
                          setLines((current) =>
                            current.filter((_, i) => i !== index),
                          )
                        }
                      >
                        Quitar
                      </button>
                    </div>
                    {product?.serialized && counted ? (
                      <UnitSerials
                        name={name}
                        line={line}
                        counted={counted}
                        onSerials={(serials) => change(index, { serials })}
                      />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          {lines.some((line) => line.counted === "") ? (
            <p className="mt-2 text-xs leading-[1.45] text-quiet">
              Solo se registra lo anotado; lo que no anotes no se toca.
            </p>
          ) : null}
        </section>

        {error ? (
          <p role="alert" className={alertClass}>
            {error}
          </p>
        ) : null}
        <div className="mt-auto flex items-center gap-3">
          <span className="flex-1 text-[13px] text-quiet">
            Anotados{" "}
            <strong className="text-ink">
              {noted.length} de {lines.length}
            </strong>
          </span>
          <button
            type="submit"
            disabled={saving}
            className="min-h-12 flex-none rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white disabled:opacity-45"
          >
            {blind ? "Enviar a revisión" : "Registrar conteo"}
          </button>
        </div>
      </form>
    </div>
  );
}

function pendingCount(line: DraftLine, counted: number) {
  const fields = line.serials.slice(0, counted);
  return counted - fields.filter((serial) => serial.trim()).length;
}

function PendingSerials({
  line,
  counted,
}: {
  line: DraftLine;
  counted: number;
}) {
  const pending = pendingCount(line, counted);
  if (pending === 0)
    return (
      <span className={`${badge} bg-ok-soft text-ok`}>Seriales completos</span>
    );
  return (
    <span className={`${badge} bg-sunk text-quiet`}>
      {pending === 1 ? "1 serial pendiente" : `${pending} seriales pendientes`}
    </span>
  );
}

/**
 * A field for the serial of each unit counted of a Serialized Product; one
 * left blank stays pending until the unit is sold.
 */
function UnitSerials({
  name,
  line,
  counted,
  onSerials,
}: {
  name: string;
  line: DraftLine;
  counted: number;
  onSerials: (serials: string[]) => void;
}) {
  const fields = Math.min(counted, SERIAL_FIELDS);
  return (
    <div className="mt-2 flex flex-col gap-1.5">
      {Array.from({ length: fields }, (_, unit) => (
        <input
          // Units have no identity but their place until a serial is typed.
          // oxlint-disable-next-line react/no-array-index-key
          key={unit}
          aria-label={`Serial ${unit + 1} de ${name}`}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="Serial pendiente"
          className="h-10 w-full rounded-[10px] bg-sunk px-3 font-mono text-[14px] outline-0"
          value={line.serials[unit] ?? ""}
          onChange={(event) => {
            const serials = Array.from(
              { length: fields },
              (__, i) => line.serials[i] ?? "",
            );
            serials[unit] = event.target.value;
            onSerials(serials);
          }}
        />
      ))}
      <p className="text-xs leading-[1.45] text-quiet">
        {counted > SERIAL_FIELDS
          ? `Anota hasta ${SERIAL_FIELDS} seriales; el resto queda pendiente.`
          : "El serial que no anotes queda pendiente; se exige antes de vender esa unidad."}
      </p>
    </div>
  );
}
