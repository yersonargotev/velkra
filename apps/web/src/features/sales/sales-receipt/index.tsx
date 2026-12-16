import { useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import type { Sale } from "@velkra/core/sales";
import { Icon } from "@velkra/ui/components/icon";

import { Printable } from "../../../adapters/print";
import { productsCollection } from "../../../adapters/products-collection";
import {
  receiptPdf,
  type ReceiptRow,
  shareFile,
} from "../../../adapters/receipt-pdf";
import { receiptRows, salesReceiptNumber } from "./receipt";

const actionButton =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-sunk px-3 text-[15px] font-semibold";

/**
 * A Sale's non-fiscal Sales Receipt: shown as it prints at 58 mm through the
 * phone's print service, or shared as a PDF, offline too.
 */
export function SalesReceipt({ sale }: { sale: Sale }) {
  const { data: products } = useLiveQuery((q) =>
    q.from({ product: productsCollection }),
  );
  const number = salesReceiptNumber(sale);
  const names = new Map(
    products.map((product) => [product.id, product.details.name]),
  );
  const rows = receiptRows(
    sale,
    number,
    (productId) => names.get(productId) ?? "Producto",
  );
  return (
    <ReceiptDocument
      label={`Recibo de venta ${number}`}
      name={`Recibo ${number}`}
      rows={rows}
    />
  );
}

/**
 * A non-fiscal receipt, Sales Receipt or Installment Receipt, shown as it
 * prints at 58 mm through the phone's print service, or shared as a PDF
 * named `name`, offline too. Only one is on screen at a time.
 */
export function ReceiptDocument({
  label,
  name,
  rows,
}: {
  /** The region's accessible name, as "Recibo de venta A-000001". */
  label: string;
  /** The PDF's name, as "Recibo A-000001". */
  name: string;
  rows: ReceiptRow[];
}) {
  const [notice, setNotice] = useState<string | null>(null);

  async function share() {
    const shared = await shareFile(receiptPdf(name, rows));
    setNotice(shared === "downloaded" ? `PDF descargado · ${name}` : null);
  }

  return (
    <section aria-label={label} className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          className={actionButton}
          onClick={() => window.print()}
        >
          <Icon name="printer" size={18} />
          Imprimir
        </button>
        <button
          type="button"
          className={actionButton}
          onClick={() => void share()}
        >
          <Icon name="share" size={18} />
          PDF
        </button>
      </div>
      {notice ? (
        <p aria-live="polite" className="text-center text-[13px] text-quiet">
          {notice}
        </p>
      ) : null}
      <div className="self-center shadow-[0_2px_12px_rgba(0,0,0,0.14)]">
        <Printable>
          <ReceiptPaper rows={rows} />
        </Printable>
      </div>
    </section>
  );
}

/** The receipt as it prints: 58 mm wide, in a receipt printer's monospace. */
function ReceiptPaper({ rows }: { rows: ReceiptRow[] }) {
  return (
    <div className="w-[58mm] bg-white px-[3mm] py-[4mm] font-mono text-[11px] leading-normal text-black">
      {rows.map((row, i) => {
        const key = `${i}-${row.kind}`;
        if (row.kind === "rule")
          return (
            <hr
              key={key}
              className="my-1.5 border-0 border-t border-dashed border-black/50"
            />
          );
        if (row.kind === "pair")
          return (
            <div
              key={key}
              className={`flex justify-between gap-2 ${row.bold ? "font-bold" : ""}`}
            >
              <span className="min-w-0 break-words">{row.left}</span>
              <span className="shrink-0 text-right">{row.right}</span>
            </div>
          );
        if (row.kind === "center")
          return (
            <div
              key={key}
              className={`text-center ${row.bold ? "font-bold" : ""}`}
            >
              {row.text}
            </div>
          );
        return (
          <div key={key} className="break-words">
            {row.text}
          </div>
        );
      })}
    </div>
  );
}
