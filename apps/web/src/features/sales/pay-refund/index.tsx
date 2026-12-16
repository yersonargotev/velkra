import { eq, useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import type { PaymentMethod } from "@velkra/core/cash";
import { formatPesos } from "@velkra/ui/lib/format";

import { transferAccountsCollection } from "../../../adapters/transfer-accounts-collection";

const CASH = "cash";

const segment =
  "min-h-10 truncate rounded-lg px-1.5 text-[13px] font-semibold aria-pressed:bg-surface aria-pressed:text-brand aria-pressed:shadow-[0_1px_3px_rgba(0,0,0,0.1)]";

/**
 * The Administrator records a pending Refund as handed to the Customer, all
 * of it, from cash or one active Transfer Account. Until then it stays
 * pending; once paid, it leaves the Register and enters the Daily Close.
 */
export function PayRefund({
  amount,
  onPay,
}: {
  /** What is owed. */
  amount: number;
  /** Records it paid from the method; resolves the message to show when refused. */
  onPay: (method: PaymentMethod) => Promise<string | null>;
}) {
  const { data: accounts } = useLiveQuery((q) =>
    q
      .from({ account: transferAccountsCollection })
      .where(({ account }) => eq(account.active, true))
      .orderBy(({ account }) => account.position, "asc"),
  );
  const [method, setMethod] = useState(CASH);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const methods = [{ id: CASH, name: "Efectivo" }, ...accounts];

  async function pay() {
    setSaving(true);
    setError(null);
    const refused = await onPay(
      method === CASH ? "cash" : { transferAccountId: method },
    );
    setSaving(false);
    setError(refused);
  }

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="pb-1.5 text-[13px] font-semibold">Sale de</legend>
      <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-[11px] bg-sunk p-[3px]">
        {methods.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={method === option.id}
            className={segment}
            onClick={() => {
              setMethod(option.id);
              setError(null);
            }}
          >
            {option.name}
          </button>
        ))}
      </div>
      <p className="text-xs leading-[1.45] text-quiet">
        Regístralo cuando entregues el dinero: sale de la caja y entra en el
        cierre del día.
      </p>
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
        className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-brand px-[18px] text-[14px] font-semibold text-white disabled:opacity-45"
        onClick={() => void pay()}
      >
        Registrar reembolso · {formatPesos(amount)}
      </button>
    </fieldset>
  );
}
