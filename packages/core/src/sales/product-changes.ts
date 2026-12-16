/**
 * Product Changes on Sales: the Administrator replaces one Sale Line with
 * another product, or a Serialized Product's unit with another unit, with a
 * reason. The replaced line is undone beside its Sale, its units back in
 * Stock only when they came back sellable, and the new product is a Sale of
 * its own, with its own Sales Receipt, paid first with what the replaced line
 * was paid. The Customer pays any difference now; what the line was paid
 * beyond the new Sale is a pending Refund until the Administrator records it
 * paid. A serial sold twice is settled this way too.
 */
import { accountsById } from "../cash";
import { listProducts, type UnitSerialsError } from "../catalog";
import type { Actor, Ports } from "../events";
import { isPesos, type Pesos } from "../money";
import { nextReceiptSeq, SALE_RECORDED } from "../receipts";
import {
  checkPayments,
  type PaymentError,
  type SalePaymentInput,
  storePayments,
} from "./payments";
import {
  listSales,
  productCosts,
  reversedLines,
  type Sale,
  type SaleLinePayload,
  type SaleRecorded,
  type SaleReversal,
  serialChecker,
} from "./sales";

export type ChangeSaleProductInput = {
  saleId: string;
  /** The replaced line's place in the Sale. */
  line: number;
  /** Whether its units came back sellable and return to Stock. */
  restock: boolean;
  reason: string;
  /** The product the Customer takes instead. */
  productId: string;
  /** Whole units, at least one. */
  quantity: number;
  /** The unit price agreed for it, in whole pesos. */
  unitPrice: number;
  /** A Serialized Product's serial for each unit; none for any other. */
  serials?: readonly string[];
  /**
   * What the Customer pays now, exactly the difference when the new product
   * costs more than the line was paid; none otherwise.
   */
  payments: SalePaymentInput[];
};

export type ChangeSaleProductError =
  /** Only the Administrator changes a Sale's products. */
  | { kind: "AdministratorOnly" }
  | { kind: "SaleNotFound" }
  /**
   * A Sale from a Layaway is reversed whole instead, returning the Layaway
   * to Paid in full, where its products change.
   */
  | { kind: "LayawaySale" }
  | { kind: "LineNotFound" }
  /** A Sale Reversal or another Product Change already undid the line. */
  | { kind: "LineAlreadyReversed" }
  | { kind: "ReasonMissing" }
  | { kind: "QuantityNotWholeNumber" }
  | { kind: "PriceNotPositivePesos" }
  | { kind: "ProductNotFound" }
  /** A Product is sold only once the Administrator sets its Reference Price. */
  | { kind: "ReferencePriceMissing"; productId: string }
  /**
   * The same product again: only another unit of a Serialized Product, by
   * its serial, is a change.
   */
  | { kind: "SameProduct" }
  /** Each unit of a Serialized Product is sold with its serial. */
  | { kind: "SerialRequired"; productId: string }
  | UnitSerialsError
  /** A Sale this Device knows already sold the unit. */
  | { kind: "SerialAlreadySold"; serial: string }
  | PaymentError
  /** The payments must exactly equal what the new product costs beyond the line: none when it costs no more. */
  | { kind: "PaymentsDoNotMatchDifference"; difference: Pesos; paid: Pesos };

/**
 * Replaces one of a Sale's lines with another product, or rejects it without
 * recording anything. The Sale stays as recorded; the new product is a Sale
 * of its own, which the replaced line's payment pays first.
 */
export async function changeSaleProduct(
  ports: Ports,
  actor: Actor,
  input: ChangeSaleProductInput,
): Promise<
  | { ok: true; sale: Sale; change: SaleReversal }
  | { ok: false; error: ChangeSaleProductError }
> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const sale = (await listSales(ports)).find(({ id }) => id === input.saleId);
  if (!sale) return { ok: false, error: { kind: "SaleNotFound" } };
  if (sale.layawayId !== null)
    return { ok: false, error: { kind: "LayawaySale" } };
  const replaced = Number.isSafeInteger(input.line)
    ? sale.lines[input.line]
    : undefined;
  if (!replaced) return { ok: false, error: { kind: "LineNotFound" } };
  if (reversedLines(sale).has(input.line))
    return { ok: false, error: { kind: "LineAlreadyReversed" } };
  const reason = input.reason.trim();
  if (!reason) return { ok: false, error: { kind: "ReasonMissing" } };
  const { productId, quantity, unitPrice } = input;
  if (!Number.isSafeInteger(quantity) || quantity < 1)
    return { ok: false, error: { kind: "QuantityNotWholeNumber" } };
  if (!isPesos(unitPrice) || unitPrice <= 0)
    return { ok: false, error: { kind: "PriceNotPositivePesos" } };
  const [products, accounts, serialsOf, costs] = await Promise.all([
    listProducts(ports),
    accountsById(ports),
    serialChecker(ports, { saleId: sale.id, line: input.line }),
    productCosts(ports),
  ]);
  const product = products.find(({ id }) => id === productId);
  if (!product) return { ok: false, error: { kind: "ProductNotFound" } };
  const { referencePrice } = product;
  if (referencePrice === null)
    return { ok: false, error: { kind: "ReferencePriceMissing", productId } };
  const checked = serialsOf(product, quantity, input.serials);
  if (!checked.ok) return checked;
  const { serials } = checked;
  const sameUnits =
    serials.length === replaced.serials.length &&
    serials.every((serial) => replaced.serials.includes(serial));
  if (productId === replaced.productId && (!product.serialized || sameUnits))
    return { ok: false, error: { kind: "SameProduct" } };

  const paidForLine = replaced.quantity * replaced.unitPrice;
  const difference = Math.max(0, quantity * unitPrice - paidForLine);
  let payments: SaleRecorded["payments"] = [];
  if (difference > 0 || input.payments.length > 0) {
    const paid = checkPayments(input.payments, accounts);
    if (!paid.ok) return paid;
    if (paid.checked.paid !== difference)
      return {
        ok: false,
        error: {
          kind: "PaymentsDoNotMatchDifference",
          difference: pesos(difference),
          paid: paid.checked.paid,
        },
      };
    payments = await storePayments(ports, actor, paid.checked);
  }

  const line: SaleLinePayload = {
    productId,
    quantity,
    referencePrice,
    unitPrice,
    serials,
    pendingDelivery: false,
    cost: costs.costLine({ productId, quantity, serials }),
  };
  const payload: SaleRecorded = {
    customerId: sale.customerId,
    lines: [line],
    payments,
    receiptSeq: await nextReceiptSeq(ports, actor.deviceId),
    changeOf: {
      saleId: sale.id,
      line: input.line,
      productId: replaced.productId,
      quantity: replaced.quantity,
      serials: replaced.serials,
      restock: input.restock,
    },
    reason,
  };
  const event = await ports.events.append({
    id: ports.ids.next(),
    type: SALE_RECORDED,
    domain: "sales",
    payload,
    corrects: sale.id,
    userId: actor.userId,
    deviceId: actor.deviceId,
    deviceTime: ports.clock.now(),
    authorization: null,
  });
  const sales = await listSales(ports);
  const made = sales.find(({ id }) => id === event.id);
  const change = sales
    .find(({ id }) => id === sale.id)
    ?.reversals.find(({ id }) => id === event.id);
  if (!made || !change) throw new Error("The Product Change was not stored.");
  return { ok: true, sale: made, change };
}

/** A sum of pesos, which stays whole pesos. */
function pesos(amount: number): Pesos {
  if (!isPesos(amount)) throw new Error(`${amount} is not whole pesos.`);
  return amount;
}
