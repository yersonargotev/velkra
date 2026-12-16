import { type FormEvent, useState } from "react";

import {
  addFiscalDocumentReference,
  type AddFiscalDocumentReferenceError,
  FISCAL_DOCUMENT_REFERENCE_MAX,
  type Sale,
} from "@velkra/core/sales";

import { devicePorts } from "../../../adapters/device-ports";
import { currentActor } from "../../../adapters/session";

const MESSAGES: Record<AddFiscalDocumentReferenceError["kind"], string> = {
  SaleNotFound: "Esta venta no está en este teléfono.",
  ReferenceEmpty: "Escribe el número del documento fiscal.",
  ReferenceTooLong: `El número es de hasta ${FISCAL_DOCUMENT_REFERENCE_MAX} caracteres.`,
};

/**
 * Notes on a Sale the fiscal document, such as an electronic invoice, that
 * another system issued for it, as typed. Optional, and replaced by the next
 * one noted; Velkra never issues fiscal documents.
 */
export function FiscalDocumentReference({
  sale,
  onAdded,
}: {
  sale: Sale;
  /** The Sale with its new Fiscal Document Reference. */
  onAdded: (sale: Sale) => void;
}) {
  const [reference, setReference] = useState(
    sale.fiscalDocumentReference ?? "",
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    const result = await addFiscalDocumentReference(
      devicePorts,
      currentActor(),
      { saleId: sale.id, reference },
    );
    setSaving(false);
    if (!result.ok) {
      setError(MESSAGES[result.error.kind]);
      return;
    }
    setError(null);
    setReference(result.sale.fiscalDocumentReference ?? "");
    onAdded(result.sale);
  }

  return (
    <form
      aria-label="Documento fiscal"
      className="rounded-xl bg-surface p-3.5 shadow-[0_0_0_1px_var(--color-line)]"
      onSubmit={(event) => void save(event)}
    >
      <label
        htmlFor="fiscal-document-reference"
        className="text-[14px] font-semibold"
      >
        Documento fiscal (opcional)
      </label>
      <p className="mt-0.5 text-[12px] text-quiet">
        Si otro sistema emitió una factura por esta venta, anota su número.
        Velkra no emite facturas.
      </p>
      <div className="mt-2 flex gap-2">
        <input
          id="fiscal-document-reference"
          className="h-11 min-w-0 flex-1 rounded-[10px] bg-sunk px-3 text-[16px] outline-0"
          placeholder="Ej.: FE-1043"
          autoComplete="off"
          maxLength={FISCAL_DOCUMENT_REFERENCE_MAX}
          value={reference}
          onChange={(event) => {
            setReference(event.target.value);
            setError(null);
          }}
        />
        <button
          type="submit"
          disabled={saving}
          className="min-h-11 rounded-xl bg-brand px-4 text-[14px] font-semibold text-white"
        >
          Anotar
        </button>
      </div>
      {error ? (
        <p role="alert" className="mt-2 text-[13px] font-semibold text-bad">
          {error}
        </p>
      ) : sale.fiscalDocumentReference ? (
        <p aria-live="polite" className="mt-2 text-[13px] text-ok">
          Anotado en el recibo: {sale.fiscalDocumentReference}
        </p>
      ) : null}
    </form>
  );
}
