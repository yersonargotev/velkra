import { type ReactNode, useSyncExternalStore } from "react";

import { formatBogotaDateTime } from "@velkra/ui/lib/format";
import { cn } from "@velkra/ui/lib/utils";

import {
  type DeviceStatus,
  deviceStatus,
} from "../../../adapters/device-ports";
import { enrollment } from "../../../adapters/enrollment";

function useDeviceStatus() {
  return useSyncExternalStore(deviceStatus.subscribe, deviceStatus.current);
}

function label({ state, pending }: DeviceStatus) {
  if (state === "local-only") return "Sin servidor de sincronización";
  if (pending === null) return "Sincronizando…";
  if (pending > 0) return `${pending} sin sincronizar`;
  return state === "synced" ? "Sincronizado" : "Nada pendiente";
}

/** This Device's receipt prefix, its last sync, and how many records wait to be sent. */
export function SyncStatus() {
  const status = useDeviceStatus();
  const prefix = enrollment()?.receiptPrefix;
  const settled = status.state === "synced" && status.pending === 0;

  return (
    <section aria-label="Sincronización" className="flex flex-col gap-1">
      <p
        className={cn(
          "inline-flex items-center gap-1.5 self-start rounded-full px-[9px] py-[3px] text-[11px] font-semibold",
          settled ? "bg-ok-soft text-ok" : "bg-warn-soft text-warn",
        )}
      >
        <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
        {label(status)}
      </p>
      <p className="text-xs text-quiet">
        Teléfono {prefix} ·{" "}
        {status.lastSyncedAt
          ? `Última sincronización: ${formatBogotaDateTime(status.lastSyncedAt)}`
          : "Aún no se ha sincronizado"}
        {status.state === "offline" ? " · Sin internet" : ""}
        {status.state === "failed" ? " · La última sincronización falló" : ""}
      </p>
      {status.persistentStorage === false ? (
        <p
          role="note"
          className="mt-1 rounded-xl bg-warn-soft px-3.5 py-2.5 text-[13px] leading-[1.45] font-medium text-warn"
        >
          Este navegador puede borrar los registros que aún no se sincronizan si
          le falta espacio. Instala Velkra en la pantalla de inicio para
          protegerlos.
        </p>
      ) : null}
    </section>
  );
}

/**
 * Shows the app only while this Device is not revoked. A revoked Device says
 * so for good: it neither syncs nor unlocks again.
 */
export function RevokedDeviceGate({ children }: { children: ReactNode }) {
  const { state, pending } = useDeviceStatus();
  if (state !== "revoked") return children;
  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col justify-center gap-2 px-8 text-center">
      <h1 className="text-xl font-semibold">Este teléfono fue desvinculado</h1>
      <p className="text-sm leading-[1.45] text-quiet">
        Un Administrador lo desvinculó de la tienda, así que ya no sincroniza ni
        se puede usar. Lo que envió antes se conserva.
      </p>
      {pending ? (
        <p
          role="note"
          className="mt-2 rounded-xl bg-warn-soft px-3.5 py-2.5 text-[13px] leading-[1.45] font-medium text-warn"
        >
          {pending === 1
            ? "1 registro no alcanzó a enviarse y queda solo en este teléfono."
            : `${pending} registros no alcanzaron a enviarse y quedan solo en este teléfono.`}
        </p>
      ) : null}
    </main>
  );
}

/** Covers the app while another tab holds this Device's database. */
export function OtherTabNotice() {
  const { access } = useDeviceStatus();
  if (access !== "in-another-tab") return null;
  return (
    <div
      role="alertdialog"
      aria-labelledby="other-tab-title"
      className="fixed inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-paper px-8 text-center"
    >
      <h1 id="other-tab-title" className="text-xl font-semibold">
        Velkra está abierta en otra pestaña
      </h1>
      <p className="text-sm leading-[1.45] text-quiet">
        Este teléfono usa Velkra en una sola pestaña a la vez. Cierra la otra y
        esta continúa sola.
      </p>
    </div>
  );
}
