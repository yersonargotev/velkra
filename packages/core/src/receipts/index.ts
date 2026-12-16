/**
 * Receipts: each Device numbers the non-fiscal receipts it issues, Sales
 * Receipts and Installment Receipts alike, in one sequence of its own after
 * its Receipt Prefix, as in "A-000123". This module owns the Business Events
 * that issue a receipt, so both domains draw from the same sequence.
 */
import type { Ports } from "../events";

/** A Sale, which issues a Sales Receipt. */
export const SALE_RECORDED = "SaleRecorded";
/** An Installment on a Layaway, which issues an Installment Receipt. */
export const INSTALLMENT_RECORDED = "InstallmentRecorded";

/**
 * A receipt's number: its Device's Receipt Prefix and its place in that
 * Device's sequence, in at least six digits, as in "A-000123".
 */
export function receiptNumber(receiptPrefix: string, receiptSeq: number) {
  return `${receiptPrefix}-${String(receiptSeq).padStart(6, "0")}`;
}

/**
 * The next number in this Device's own receipt sequence. Only this Device
 * records with its id, and it holds every event it recorded, so the sequence
 * has no gaps and no other Device's numbers can collide with it. One tab at a
 * time holds the Device's database, so no other writer takes the same number.
 */
export async function nextReceiptSeq(
  { events }: Pick<Ports, "events">,
  deviceId: string,
) {
  const issued = await Promise.all([
    events.ofType(SALE_RECORDED),
    events.ofType(INSTALLMENT_RECORDED),
  ]);
  return (
    issued.flat().filter((event) => event.deviceId === deviceId).length + 1
  );
}
