import { useState } from "react";

import { unlockSession } from "@velkra/core/access";
import { Icon } from "@velkra/ui/components/icon";
import { formatBogotaDateTime } from "@velkra/ui/lib/format";

import { devicePorts } from "../../../adapters/device-ports";
import {
  approveAgentConnection,
  type ApproveAgentError,
  type ApprovedAgentConnection,
  findAgentLogin,
  thisDeviceId,
  type WaitingAgentLogin,
} from "../../../adapters/enrollment";
import { currentActor } from "../../../adapters/session";
import { PinKeys } from "../unlock-session";

const MESSAGES: Record<ApproveAgentError["kind"], string> = {
  CodeNotApprovable:
    "Ese código no existe, ya se usó o venció. Inicia sesión de nuevo en el agente para obtener otro.",
  AdministratorOnly:
    "Solo un Administrador conecta agentes. Si tu usuario es nuevo, espera a que el teléfono sincronice e intenta de nuevo.",
  DeviceNotEnrolled: "Este teléfono ya no está vinculado.",
  DeviceRevoked: "Este teléfono fue desvinculado.",
  Unreachable: "Sin conexión. Conectar un agente necesita internet.",
};

const alertClass =
  "rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad";

/**
 * The Administrator connects an AI agent, such as Claude Code, to the Store:
 * she types the code its authorization page shows and confirms with her PIN,
 * checked on this Device. The agent then acts as her for 12 hours; her PIN
 * never leaves the phone.
 */
export function ConnectAgent({ onBack }: { onBack: () => void }) {
  const [code, setCode] = useState("");
  /** The login the code belongs to, once found: the PIN confirms it. */
  const [login, setLogin] = useState<WaitingAgentLogin | null>(null);
  const [finding, setFinding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState<ApprovedAgentConnection | null>(
    null,
  );

  async function confirm(pin: string) {
    const actor = currentActor();
    const unlocked = await unlockSession(devicePorts, thisDeviceId(), {
      userId: actor.userId,
      pin,
    });
    if (!unlocked.ok) return "PIN incorrecto. Intenta de nuevo.";
    const result = await approveAgentConnection(code, actor.userId);
    if (result.ok) setConnected(result.connection);
    else {
      setLogin(null);
      setError(MESSAGES[result.error.kind]);
    }
    return null;
  }

  async function find() {
    if (!code.trim()) {
      setError("Primero escribe el código que muestra el agente.");
      return;
    }
    setError(null);
    setFinding(true);
    const result = await findAgentLogin(code);
    setFinding(false);
    if (result.ok) setLogin(result.login);
    else setError(MESSAGES[result.error.kind]);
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
          <h1 className="text-base font-bold">Conectar agente</h1>
          <p className="text-xs text-quiet">Actúa como tú por 12 horas</p>
        </div>
      </header>

      <div className="flex flex-1 flex-col px-4 pt-1 pb-5">
        {connected ? (
          <>
            <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
              {connected.clientName} quedó conectado. Actúa como tú hasta el{" "}
              {/* Its "a. m." or "p. m." ends the sentence. */}
              {formatBogotaDateTime(connected.endsAt)}
            </output>
            <p className="mt-3 text-[13px] leading-[1.45] text-quiet">
              Vuelve al computador: la página del agente continúa sola.
            </p>
          </>
        ) : login === null ? (
          <form
            className="flex flex-1 flex-col"
            onSubmit={(event) => {
              event.preventDefault();
              void find();
            }}
          >
            <p className="text-[13px] leading-[1.45] text-quiet">
              Inicia sesión en el agente desde tu computador, como Claude Code,
              Codex o claude.ai. Su página muestra un código de un solo uso:
              escríbelo aquí.
            </p>
            <label className="mt-4 block">
              <span className="mb-1.5 block text-[13px] font-semibold">
                Código del agente
              </span>
              <input
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="ABCD-EFGH"
                className="min-h-[46px] w-full rounded-[10px] bg-surface px-3 font-mono text-[18px] tracking-[0.12em] uppercase shadow-[0_0_0_1px_var(--color-line)] outline-0"
                value={code}
                onChange={(event) => {
                  setCode(event.target.value);
                  setError(null);
                }}
              />
            </label>
            {error ? (
              <p role="alert" className={`mt-3 ${alertClass}`}>
                {error}
              </p>
            ) : null}
            <div className="mt-auto pt-5">
              <button
                type="submit"
                disabled={finding}
                className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white disabled:opacity-45"
              >
                Continuar
              </button>
            </div>
          </form>
        ) : (
          <>
            <section
              aria-label="Agente por conectar"
              className="rounded-[14px] bg-surface px-4 py-3.5 shadow-[0_0_0_1px_var(--color-line)]"
            >
              <strong className="block text-[15px]">{login.clientName}</strong>
              <span className="block text-xs text-quiet">
                Vuelve a {login.returnsTo}
              </span>
            </section>
            <p className="mt-3 text-[13px] leading-[1.45] text-quiet">
              Podrá ver y registrar en la tienda como tú durante 12 horas.
              Confírmalo con tu PIN solo si tú iniciaste este agente.
            </p>
            <PinKeys prompt="Tu PIN" onPin={confirm} />
            <button
              type="button"
              className="mt-3 inline-flex min-h-12 w-full items-center justify-center rounded-xl px-[18px] text-[15px] font-semibold text-brand"
              onClick={() => setLogin(null)}
            >
              Cambiar el código
            </button>
          </>
        )}
      </div>

      {connected ? (
        <footer className="sticky bottom-0 border-t border-line bg-surface px-4 pt-3 pb-4">
          <button
            type="button"
            className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-brand px-[18px] text-[15px] font-semibold text-white"
            onClick={onBack}
          >
            Listo
          </button>
        </footer>
      ) : null}
    </div>
  );
}
