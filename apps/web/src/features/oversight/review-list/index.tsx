import { useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import {
  markReviewed,
  type MarkReviewedError,
  type ReviewFlag,
  type ReviewItem,
} from "@velkra/core/oversight";
import { Icon } from "@velkra/ui/components/icon";
import { formatBogotaDateTime, formatPesos } from "@velkra/ui/lib/format";

import { devicePorts } from "../../../adapters/device-ports";
import { suppliersCollection } from "../../../adapters/purchasing-collection";
import { reviewListCollection } from "../../../adapters/review-list-collection";
import { currentActor } from "../../../adapters/session";
import { usersCollection } from "../../../adapters/users-collection";
import { ReferencePriceForm } from "../../catalog/set-reference-price";
import { DiscountLimit } from "../../sales/discount-limit";
import { StockCountReview } from "../../stock/review-stock-count";
import { kindLabel } from "../activity-history/kinds";
import { ExpenseThreshold } from "../expense-threshold";

const MESSAGES: Record<MarkReviewedError["kind"], string> = {
  AdministratorOnly: "Solo un Administrador puede hacerlo.",
  ReviewItemNotFound: "Eso ya no está en la lista.",
  AlreadyReviewed: "Ya estaba revisado.",
  SetReferencePriceInstead: "Fija su precio de referencia.",
  ConfirmOrDiscardCountInstead: "Confirma o descarta sus ajustes.",
  CountOrAdjustStockInstead: "Cuéntalo o ajusta su Stock.",
  CompleteCostsInstead: "Completa sus costos.",
  PayRefundInstead: "Registra el reembolso cuando lo entregues.",
};

const alertClass =
  "rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad";
const pill = "min-h-9 rounded-full bg-sunk px-[13px] text-[13px] font-semibold";

/** How each flag reads: its headline, and why the record was flagged. */
const FLAGS: {
  [R in ReviewFlag["reason"]]: {
    headline: string;
    detail: (flag: Extract<ReviewFlag, { reason: R }>) => string;
  };
} = {
  ExpenseAboveThreshold: {
    headline: "Gasto sobre el tope",
    detail: (flag) => `Tope: ${formatPesos(flag.threshold)}`,
  },
  ExpenseVoidedBySeller: {
    headline: "Gasto anulado por un vendedor",
    detail: (flag) => `Motivo: ${flag.voidReason}`,
  },
  ProductWithoutReferencePrice: {
    headline: "Producto sin precio de referencia",
    detail: () => "Fija su precio para venderlo.",
  },
  PurchasePendingCosts: {
    headline: "Compra pendiente de costos",
    detail: () => "Recibida sin costos · complétalos",
  },
  StockCountToConfirm: {
    headline: "Conteo por confirmar",
    detail: (flag) =>
      flag.adjustments === 1
        ? "1 ajuste propuesto"
        : `${flag.adjustments} ajustes propuestos`,
  },
  NegativeStock: {
    headline: "Stock negativo",
    detail: (flag) => `Stock ${flag.quantity} · cuéntalo o ajústalo`,
  },
  CashDiscrepancy: {
    headline: "Cierre con diferencia",
    detail: (flag) =>
      `${flag.discrepancies
        .map(
          ({ method, amount }) =>
            `${method === "cash" ? "Efectivo" : method.name}: ${amount < 0 ? "faltan" : "sobran"} ${formatPesos(Math.abs(amount))}`,
        )
        .join(" · ")} · ${flag.explanation}`,
  },
  RefundPending: {
    headline: "Reembolso pendiente",
    detail: (flag) =>
      `${formatPesos(flag.amount)} · regístralo cuando entregues el dinero`,
  },
  RefundPaidTwice: {
    headline: "Reembolso pagado dos veces",
    detail: (flag) =>
      `${formatPesos(flag.amount)} · otro teléfono ya lo había pagado`,
  },
  SerialSoldTwice: {
    headline: "Serial vendido dos veces",
    detail: (flag) => `Serial ${flag.serial} · también en otra venta`,
  },
  OpeningStateConfirmedTwice: {
    headline: "Arranque confirmado dos veces",
    detail: () =>
      "Otro teléfono ya lo había confirmado · lo que trajo cada uno quedó registrado",
  },
  RecordedAfterUserRemoved: {
    headline: "Registrado después de quitar al usuario",
    detail: (flag) => `Quitado el ${formatBogotaDateTime(flag.removedAt)}`,
  },
  RecordedAfterDeviceRevoked: {
    headline: "Registrado en un teléfono desvinculado",
    detail: (flag) =>
      `Teléfono ${flag.receiptPrefix} · desvinculado el ${formatBogotaDateTime(flag.revokedAt)}`,
  },
};

function flagDetail<R extends ReviewFlag["reason"]>(
  flag: Extract<ReviewFlag, { reason: R }>,
) {
  return FLAGS[flag.reason].detail(flag);
}

function summary(item: ReviewItem, supplierName: string | undefined) {
  const { expense, layaway, product, purchase, record, stockCount } = item;
  // A Product Change's Refund is owed by the Sale it changed.
  if (item.flag.reason === "RefundPending" && record.type === "SaleRecorded")
    return "Cambio de producto";
  if (layaway)
    return layaway.cancelled
      ? "Separado cancelado · se devuelve lo abonado"
      : "Separado · abonado más que su total";
  if (purchase) {
    const units = purchase.lines.reduce((sum, line) => sum + line.quantity, 0);
    return [
      "Compra",
      supplierName ?? "Proveedor",
      units === 1 ? "1 unidad" : `${units} unidades`,
    ].join(" · ");
  }
  if (stockCount)
    return stockCount.lines.length === 1
      ? "Conteo de Stock · 1 producto"
      : `Conteo de Stock · ${stockCount.lines.length} productos`;
  if (expense)
    return `Gasto · ${expense.category.name} · ${formatPesos(expense.amount)} · ${expense.description}`;
  if (product)
    return [
      `Producto · ${product.details.name}`,
      product.details.brand,
      product.details.reference,
      product.details.color,
    ]
      .filter(Boolean)
      .join(" · ");
  return kindLabel(record.type);
}

/** The count of items awaiting review, for the Home tile; nothing when none. */
export function PendingReviews() {
  const { data: items } = useLiveQuery((q) =>
    q.from({ item: reviewListCollection }),
  );
  const pending = items.filter((item) => !item.reviewed);
  if (pending.length === 0) return null;
  return (
    <span className="rounded-full bg-bad px-2 text-[12px] leading-5 font-semibold text-white">
      {pending.length}
      <span className="sr-only"> por revisar</span>
    </span>
  );
}

/**
 * The Administrator's Review List: flagged records, newest first, each marked
 * reviewed without changing it. Reviewed items stay listed below.
 */
export function ReviewList({
  onBack,
  onOpenProduct,
  onOpenSale,
  onOpenPurchase,
  onOpenLayaway,
}: {
  onBack: () => void;
  onOpenProduct: (productId: string) => void;
  onOpenSale: (saleId: string) => void;
  onOpenPurchase: (purchaseId: string) => void;
  onOpenLayaway: (layawayId: string) => void;
}) {
  const { data: items } = useLiveQuery((q) =>
    q
      .from({ item: reviewListCollection })
      .orderBy(({ item }) => item.record.recordedAt, "desc"),
  );
  const { data: users } = useLiveQuery((q) =>
    q.from({ user: usersCollection }),
  );
  const names = new Map(users.map((user) => [user.id, user.name]));
  const { data: suppliers } = useLiveQuery((q) =>
    q.from({ supplier: suppliersCollection }),
  );
  const supplierNames = new Map(suppliers.map((s) => [s.id, s.details.name]));
  const pending = items.filter((item) => !item.reviewed);
  const reviewed = items.filter((item) => item.reviewed);
  const [notice, setNotice] = useState<string | null>(null);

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
          <h1 className="text-base font-bold">Revisión</h1>
          <p className="text-xs text-quiet">{pending.length} por revisar</p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-6 px-4 pt-1 pb-8">
        {notice ? (
          <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
            {notice}
          </output>
        ) : null}
        <ExpenseThreshold />
        <DiscountLimit />

        <section aria-labelledby="pending-title">
          <h2
            id="pending-title"
            className="mb-2 text-[13px] font-semibold text-quiet"
          >
            Por revisar
          </h2>
          {pending.length === 0 ? (
            <p className="px-3 py-5 text-center text-[13px] text-quiet">
              Nada por revisar.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {pending.map((item) => (
                <Item
                  key={item.id}
                  item={item}
                  supplierName={supplierNames.get(
                    item.purchase?.supplierId ?? "",
                  )}
                  onNotice={setNotice}
                  onOpenProduct={onOpenProduct}
                  onOpenSale={onOpenSale}
                  onOpenPurchase={onOpenPurchase}
                  onOpenLayaway={onOpenLayaway}
                />
              ))}
            </ul>
          )}
        </section>

        {reviewed.length > 0 ? (
          <section aria-labelledby="reviewed-title">
            <h2
              id="reviewed-title"
              className="mb-2 text-[13px] font-semibold text-quiet"
            >
              Revisados
            </h2>
            <ul className="flex flex-col gap-1.5">
              {reviewed.map((item) => (
                <Item
                  key={item.id}
                  item={item}
                  supplierName={supplierNames.get(
                    item.purchase?.supplierId ?? "",
                  )}
                  reviewerName={names.get(item.reviewed?.by ?? "")}
                  onOpenSale={onOpenSale}
                />
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}

function Item({
  item,
  supplierName,
  reviewerName,
  onNotice,
  onOpenProduct,
  onOpenSale,
  onOpenPurchase,
  onOpenLayaway,
}: {
  item: ReviewItem;
  supplierName: string | undefined;
  reviewerName?: string | undefined;
  onNotice?: (notice: string) => void;
  onOpenProduct?: (productId: string) => void;
  onOpenSale: (saleId: string) => void;
  onOpenPurchase?: (purchaseId: string) => void;
  onOpenLayaway?: (layawayId: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [marking, setMarking] = useState(false);
  const { record, reviewed } = item;

  async function mark() {
    setMarking(true);
    setError(null);
    const result = await markReviewed(devicePorts, currentActor(), {
      itemId: item.id,
    });
    if (!result.ok) {
      setMarking(false);
      setError(MESSAGES[result.error.kind]);
    }
  }

  return (
    <li className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]">
      <div className="flex items-start gap-3">
        <span
          className={
            reviewed
              ? "grid size-[34px] flex-none place-items-center rounded-[10px] bg-sunk text-quiet"
              : "grid size-[34px] flex-none place-items-center rounded-[10px] bg-bad-soft text-bad"
          }
        >
          <Icon name={reviewed ? "check" : "clip"} size={18} />
        </span>
        <span className="min-w-0 flex-1">
          <strong className="block text-sm">
            {FLAGS[item.flag.reason].headline}
          </strong>
          <span className="block text-[13px]">
            {summary(item, supplierName)}
          </span>
          <span className="block text-xs text-quiet">
            {flagDetail(item.flag)}
          </span>
          <span className="block text-xs text-quiet">
            {record.recordedByName ?? "Usuario desconocido"} ·{" "}
            {formatBogotaDateTime(record.recordedAt)}
          </span>
          {reviewed ? (
            <span className="block text-xs font-semibold text-quiet">
              Revisado por {reviewerName ?? "un Administrador"} ·{" "}
              {formatBogotaDateTime(reviewed.at)}
            </span>
          ) : null}
        </span>
      </div>
      {error ? (
        <p role="alert" className={`mt-3 ${alertClass}`}>
          {error}
        </p>
      ) : null}
      {item.flag.reason === "SerialSoldTwice" ? (
        // Both Sales stand; a Sale Reversal or Product Change settles them.
        <div className="mt-2 ml-[46px] flex flex-wrap gap-1.5">
          <button
            type="button"
            className={pill}
            onClick={() => {
              if (item.sale) onOpenSale(item.sale.id);
            }}
          >
            Ver esta venta
          </button>
          <button
            type="button"
            className={pill}
            onClick={() => {
              if (item.flag.reason === "SerialSoldTwice")
                onOpenSale(item.flag.earlierSaleId);
            }}
          >
            Ver la venta anterior
          </button>
        </div>
      ) : null}
      {item.stockCount ? (
        // Confirming or discarding every adjustment resolves the item.
        <div className="mt-2 ml-[46px]">
          <StockCountReview
            count={item.stockCount}
            onNotice={(notice) => onNotice?.(notice)}
          />
        </div>
      ) : item.flag.reason === "RefundPending" ? (
        // Recording the Refund paid resolves the item, which then leaves the list.
        <button
          type="button"
          className="mt-2 ml-[46px] min-h-9 rounded-full bg-brand px-[13px] text-[13px] font-semibold text-white"
          onClick={() => {
            if (item.layaway) onOpenLayaway?.(item.layaway.id);
            else if (item.sale) onOpenSale(item.sale.id);
          }}
        >
          {item.layaway ? "Ver separado" : "Ver venta"}
        </button>
      ) : item.purchase && item.flag.reason === "PurchasePendingCosts" ? (
        // Completing its costs resolves the item, which then leaves the list.
        <button
          type="button"
          className="mt-2 ml-[46px] min-h-9 rounded-full bg-brand px-[13px] text-[13px] font-semibold text-white"
          onClick={() => {
            if (item.purchase) onOpenPurchase?.(item.purchase.id);
          }}
        >
          Completar costos
        </button>
      ) : item.product && item.flag.reason === "NegativeStock" ? (
        // A count or an adjustment that raises Stock resolves the item.
        <button
          type="button"
          className="mt-2 ml-[46px] min-h-9 rounded-full bg-sunk px-[13px] text-[13px] font-semibold"
          onClick={() => {
            if (item.product) onOpenProduct?.(item.product.id);
          }}
        >
          Ver producto
        </button>
      ) : item.product &&
        item.flag.reason === "ProductWithoutReferencePrice" ? (
        // Setting the price resolves the item, which then leaves the list.
        <div className="mt-2 ml-[46px]">
          <ReferencePriceForm
            product={item.product}
            onSet={(price) =>
              onNotice?.(
                `Precio fijado · ${item.product?.details.name} · ${formatPesos(price)}`,
              )
            }
          />
        </div>
      ) : reviewed ? null : (
        <button
          type="button"
          disabled={marking}
          className="mt-2 ml-[46px] min-h-9 rounded-full bg-sunk px-[13px] text-[13px] font-semibold disabled:opacity-45"
          onClick={() => void mark()}
        >
          Marcar revisado
        </button>
      )}
    </li>
  );
}
