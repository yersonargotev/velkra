import { useLiveQuery } from "@tanstack/react-db";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import {
  designateRegisterDevice,
  type DesignateRegisterDeviceError,
  listRevokedDevices,
  recordDeviceRevocation,
} from "@velkra/core/access";
import { Icon } from "@velkra/ui/components/icon";
import { formatBogotaDateTime } from "@velkra/ui/lib/format";

import { devicePorts } from "../../../adapters/device-ports";
import {
  type AgentConnection,
  type DeviceRequestError,
  listDevices,
  revokeDevice,
  type RevokeDeviceError,
  type StoreDevice,
  thisDeviceId,
} from "../../../adapters/enrollment";
import { registerDeviceCollection } from "../../../adapters/register-device-collection";
import { currentActor } from "../../../adapters/session";

const MESSAGES: Record<
  DeviceRequestError["kind"] | RevokeDeviceError["kind"],
  string
> = {
  Unreachable: "Sin conexión. Ver y desvincular teléfonos necesita internet.",
  DeviceNotEnrolled: "Este teléfono ya no está vinculado.",
  DeviceRevoked: "Este teléfono fue desvinculado.",
  DeviceNotFound: "Ese teléfono no está vinculado a la tienda.",
  RevokingThisDevice: "No puedes desvincular el teléfono que estás usando.",
};

const DESIGNATE_MESSAGES: Record<DesignateRegisterDeviceError["kind"], string> =
  {
    AdministratorOnly: "Solo un Administrador elige el teléfono de caja.",
    DeviceRevoked: "Ese teléfono fue desvinculado.",
  };

const alertClass =
  "rounded-xl bg-bad-soft px-3.5 py-2.5 text-[13px] font-medium text-bad";

/**
 * The Administrator's view of the Store's Devices, online: she designates the
 * Register Device, the one that confirms Daily Closes, and revokes a lost
 * one, which loses access at its next sync. What it sent before is kept. She
 * also connects AI agents from here, sees each Agent Connection that may act
 * as her, and revokes one, which is refused from its next call.
 */
export function ManageDevices({
  onBack,
  onConnectAgent,
}: {
  onBack: () => void;
  /** Opens Conectar agente, where she approves an agent's code. */
  onConnectAgent: () => void;
}) {
  const devices = useQuery({
    queryKey: ["devices"],
    queryFn: async () => {
      const listed = await listDevices();
      if (listed.ok) await recordRevocations(listed.devices);
      return listed;
    },
    // Offline, the API answers at once that it cannot be reached.
    networkMode: "always",
    retry: false,
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [designateError, setDesignateError] = useState<string | null>(null);
  const { data: registers } = useLiveQuery((q) =>
    q.from({ register: registerDeviceCollection }),
  );
  const registerId = registers[0]?.deviceId ?? null;

  async function designate(device: StoreDevice) {
    setNotice(null);
    setDesignateError(null);
    const result = await designateRegisterDevice(devicePorts, currentActor(), {
      deviceId: device.deviceId,
      receiptPrefix: device.receiptPrefix,
    });
    if (result.ok)
      setNotice(
        `Teléfono ${device.receiptPrefix} es ahora el teléfono de caja: solo él confirma el cierre.`,
      );
    else setDesignateError(DESIGNATE_MESSAGES[result.error.kind]);
  }
  const listed = devices.data?.ok ? devices.data.devices : [];
  // Only those that may still act as her, as of the listing: ended and
  // revoked ones cannot.
  const agents = devices.data?.ok
    ? devices.data.agentConnections.filter(
        (agent) =>
          !agent.revokedAt && agent.endsAt.getTime() > devices.dataUpdatedAt,
      )
    : [];
  const failure =
    devices.data && !devices.data.ok ? MESSAGES[devices.data.error.kind] : null;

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
          <h1 className="text-base font-bold">Teléfonos</h1>
          <p className="text-xs text-quiet">Vinculados a la tienda</p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-6 px-4 pt-1 pb-8">
        {notice ? (
          <output className="rounded-xl bg-ink px-3.5 py-[11px] text-[13px] font-medium text-white">
            {notice}
          </output>
        ) : null}
        {designateError ? (
          <p role="alert" className={alertClass}>
            {designateError}
          </p>
        ) : null}

        <section aria-labelledby="devices-title">
          <h2
            id="devices-title"
            className="mb-2 text-[13px] font-semibold text-quiet"
          >
            Teléfonos de la tienda
          </h2>
          {devices.isPending ? (
            <p className="px-3 py-5 text-center text-[13px] text-quiet">
              Cargando…
            </p>
          ) : null}
          {failure ? (
            <div className="flex flex-col gap-2">
              <p role="alert" className={alertClass}>
                {failure}
              </p>
              <button
                type="button"
                className="min-h-11 rounded-xl bg-sunk text-[14px] font-semibold"
                onClick={() => void devices.refetch()}
              >
                Reintentar
              </button>
            </div>
          ) : null}
          <ul className="flex flex-col gap-1.5">
            {listed.map((device) => (
              <li
                key={device.deviceId}
                className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]"
              >
                <div className="flex items-center gap-3">
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate text-sm">
                      Teléfono {device.receiptPrefix}
                    </strong>
                    <span className="block text-xs text-quiet">
                      {describe(device)}
                    </span>
                    {device.deviceId === registerId ? (
                      <span className="mt-1 inline-flex rounded-full bg-ok-soft px-2 text-[12px] leading-5 font-semibold text-ok">
                        Teléfono de caja
                      </span>
                    ) : null}
                  </span>
                  {device.revokedAt ||
                  device.deviceId === thisDeviceId() ||
                  revoking === device.deviceId ? null : (
                    <button
                      type="button"
                      aria-label={`Desvincular teléfono ${device.receiptPrefix}`}
                      className="min-h-9 rounded-full bg-bad-soft px-[13px] text-[13px] font-semibold text-bad"
                      onClick={() => {
                        setRevoking(device.deviceId);
                        setNotice(null);
                      }}
                    >
                      Desvincular
                    </button>
                  )}
                </div>
                {device.revokedAt || device.deviceId === registerId ? null : (
                  <button
                    type="button"
                    aria-label={`Usar teléfono ${device.receiptPrefix} como caja`}
                    className="mt-2 min-h-9 rounded-full bg-sunk px-[13px] text-[13px] font-semibold"
                    onClick={() => void designate(device)}
                  >
                    Usar como caja
                  </button>
                )}
                {revoking === device.deviceId ? (
                  <ConfirmRevoke
                    id={device.deviceId}
                    label={`Desvincular teléfono ${device.receiptPrefix}`}
                    warning={`El teléfono ${device.receiptPrefix} deja de funcionar en su próxima sincronización y no se puede volver a vincular. Lo que ya registró se conserva.`}
                    confirm="Sí, desvincular"
                    onDone={async (revoked) => {
                      if (revoked) {
                        await devices.refetch();
                        setNotice(
                          `Teléfono ${device.receiptPrefix} desvinculado`,
                        );
                      }
                      setRevoking(null);
                    }}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="agents-title">
          <h2
            id="agents-title"
            className="mb-2 text-[13px] font-semibold text-quiet"
          >
            Agentes
          </h2>
          <p className="text-[13px] leading-[1.45] text-quiet">
            Un agente como Claude Code trabaja en la tienda como tú durante 12
            horas, después de que apruebes su código con tu PIN.
          </p>
          {devices.data?.ok ? (
            <ul
              aria-label="Agentes conectados"
              className="mt-2 flex flex-col gap-1.5"
            >
              {agents.length === 0 ? (
                <li className="px-3 py-3 text-center text-[13px] text-quiet">
                  Ningún agente conectado.
                </li>
              ) : null}
              {agents.map((agent) => (
                <AgentRow
                  key={agent.agentConnectionId}
                  agent={agent}
                  confirming={revoking === agent.agentConnectionId}
                  onRevoke={() => {
                    setRevoking(agent.agentConnectionId);
                    setNotice(null);
                  }}
                  onDone={async (revoked) => {
                    if (revoked) {
                      await devices.refetch();
                      setNotice(
                        `${agent.clientName} revocado: ya no actúa como tú.`,
                      );
                    }
                    setRevoking(null);
                  }}
                />
              ))}
            </ul>
          ) : null}
          <button
            type="button"
            className="mt-2 min-h-11 w-full rounded-xl bg-sunk text-[14px] font-semibold"
            onClick={onConnectAgent}
          >
            Conectar agente
          </button>
        </section>
      </div>
    </div>
  );
}

/**
 * Records as Business Events the revocations the API lists that the Store
 * does not know yet, so every Device learns of them at its next sync and flags
 * in the Review List what a revoked Device recorded afterwards. Listing again
 * after a failed write, or for a Device revoked before revocations were
 * recorded, catches up.
 */
async function recordRevocations(devices: StoreDevice[]) {
  const known = new Set(
    (await listRevokedDevices(devicePorts)).map((device) => device.deviceId),
  );
  await Promise.all(
    devices.flatMap(({ deviceId, receiptPrefix, revokedAt }) =>
      revokedAt && !known.has(deviceId)
        ? [
            recordDeviceRevocation(devicePorts, currentActor(), {
              deviceId,
              receiptPrefix,
              revokedAt,
            }),
          ]
        : [],
    ),
  );
}

function describe(device: StoreDevice) {
  if (device.revokedAt)
    return `Desvinculado · ${formatBogotaDateTime(device.revokedAt)}`;
  const enrolled = `Vinculado · ${formatBogotaDateTime(device.enrolledAt)}`;
  return device.deviceId === thisDeviceId()
    ? `Este teléfono · ${enrolled}`
    : enrolled;
}

/**
 * An Agent Connection that may still act as her: its name, when she approved
 * it, when it ends, and Revocar.
 */
function AgentRow({
  agent,
  confirming,
  onRevoke,
  onDone,
}: {
  agent: AgentConnection;
  confirming: boolean;
  onRevoke: () => void;
  onDone: (revoked: boolean) => Promise<void>;
}) {
  return (
    <li className="rounded-xl bg-surface px-3 py-[11px] shadow-[0_0_0_1px_var(--color-line)]">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1">
          <strong className="block truncate text-sm">{agent.clientName}</strong>
          <span className="block text-xs text-quiet">
            Aprobado · {formatBogotaDateTime(agent.approvedAt)}
          </span>
          <span className="block text-xs text-quiet">
            Termina · {formatBogotaDateTime(agent.endsAt)}
          </span>
        </span>
        {confirming ? null : (
          <button
            type="button"
            aria-label={`Revocar ${agent.clientName}`}
            className="min-h-9 rounded-full bg-bad-soft px-[13px] text-[13px] font-semibold text-bad"
            onClick={onRevoke}
          >
            Revocar
          </button>
        )}
      </div>
      {confirming ? (
        <ConfirmRevoke
          id={agent.agentConnectionId}
          label={`Revocar ${agent.clientName}`}
          warning={`${agent.clientName} deja de actuar como tú en su próxima llamada. Para volver a usarlo, apruebas un código nuevo. Lo que ya registró se conserva.`}
          confirm="Sí, revocar"
          onDone={onDone}
        />
      ) : null}
    </li>
  );
}

/** Asks before revoking a Device or an Agent Connection: it cannot be undone. */
function ConfirmRevoke({
  id,
  label,
  warning,
  confirm,
  onDone,
}: {
  id: string;
  label: string;
  warning: string;
  confirm: string;
  onDone: (revoked: boolean) => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);

  async function revoke() {
    setRevoking(true);
    setError(null);
    const result = await revokeDevice(id);
    // For a phone, listing again records the revocation as a Business Event.
    if (result.ok) await onDone(true);
    else {
      setRevoking(false);
      setError(MESSAGES[result.error.kind]);
    }
  }

  return (
    <fieldset aria-label={label} className="mt-3">
      <p className="text-[13px] leading-[1.45] text-quiet">{warning}</p>
      {error ? (
        <p role="alert" className={`mt-3 ${alertClass}`}>
          {error}
        </p>
      ) : null}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          className="min-h-11 rounded-xl bg-sunk text-[14px] font-semibold"
          onClick={() => void onDone(false)}
        >
          Cancelar
        </button>
        <button
          type="button"
          disabled={revoking}
          className="min-h-11 rounded-xl bg-bad text-[14px] font-semibold text-white disabled:opacity-45"
          onClick={() => void revoke()}
        >
          {confirm}
        </button>
      </div>
    </fieldset>
  );
}
