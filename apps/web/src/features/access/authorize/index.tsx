import { type ReactNode, useEffect, useRef, useState } from "react";

import { authorize, type AuthorizeError } from "@velkra/core/access";
import type { Authorization } from "@velkra/core/events";
import { Icon } from "@velkra/ui/components/icon";

import { devicePorts } from "../../../adapters/device-ports";
import { PinKeys } from "../unlock-session";

/** An Authorization granted, with the name of the Administrator who granted it. */
export type GrantedAuthorization = {
  authorization: Authorization;
  administratorName: string;
};

const MESSAGES: Record<AuthorizeError["kind"], string> = {
  ReasonMissing: "Primero escribe el motivo.",
  PinIncorrect: "PIN incorrecto. Intenta de nuevo.",
};

/**
 * The Authorization sheet: inside another User's session, an Administrator
 * approves one restricted action in person, with a reason and her PIN,
 * checked offline. The session stays the other User's.
 */
export function AuthorizationSheet({
  title,
  reasons,
  cancelLabel,
  children,
  onAuthorized,
  onCancel,
}: {
  title: string;
  /** Usual reasons, each filled in with one tap. */
  reasons: string[];
  cancelLabel: string;
  /** What is being authorized. */
  children: ReactNode;
  onAuthorized: (granted: GrantedAuthorization) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  // Modal, so the screen behind it takes no taps until it closes. Focus
  // stays on the sheet, so no keyboard covers the usual reasons.
  useEffect(() => {
    dialog.current?.showModal();
    dialog.current?.focus();
  }, []);

  async function check(pin: string) {
    const result = await authorize(devicePorts, { pin, reason });
    if (!result.ok) return MESSAGES[result.error.kind];
    onAuthorized({
      authorization: result.authorization,
      administratorName: result.administrator.name,
    });
    return null;
  }

  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      aria-labelledby="authorization-title"
      className="mx-auto mt-auto mb-0 max-h-svh w-full max-w-md overflow-y-auto rounded-t-2xl bg-surface px-4 pt-4 pb-6 text-ink backdrop:bg-ink/40"
      onCancel={(event) => {
        // Escape or the back gesture leaves it the same way as the button.
        event.preventDefault();
        onCancel();
      }}
    >
      <p className="flex items-center gap-1.5 text-xs font-semibold text-quiet">
        <Icon name="shield" size={16} />
        Autorización presencial · funciona sin internet
      </p>
      <h2 id="authorization-title" className="mt-1 text-lg font-semibold">
        {title}
      </h2>
      <div className="mt-3">{children}</div>

      <label className="mt-4 block">
        <span className="mb-1.5 block text-[13px] font-semibold">
          Motivo de la Autorización
        </span>
        <input
          autoComplete="off"
          className="min-h-11 w-full rounded-[10px] bg-sunk px-3 text-[15px] outline-0"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {reasons.map((usual) => (
          <button
            key={usual}
            type="button"
            aria-pressed={reason === usual}
            className="min-h-9 rounded-full bg-surface px-[13px] text-[13px] font-semibold shadow-[0_0_0_1px_var(--color-line)] aria-pressed:bg-brand aria-pressed:text-white aria-pressed:shadow-none"
            onClick={() => setReason(usual)}
          >
            {usual}
          </button>
        ))}
      </div>

      <p className="mt-4 text-[13px] leading-[1.45] text-quiet">
        Pásale el teléfono al Administrador: escribe su PIN aquí. No cambia el
        usuario.
      </p>
      <PinKeys
        prompt="PIN del Administrador"
        locked={reason.trim() ? null : MESSAGES.ReasonMissing}
        onPin={check}
      />
      <button
        type="button"
        className="mt-3 inline-flex min-h-12 w-full items-center justify-center rounded-xl px-[18px] text-[15px] font-semibold text-brand"
        onClick={onCancel}
      >
        {cancelLabel}
      </button>
    </dialog>
  );
}
