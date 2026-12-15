import { useSyncExternalStore } from "react";

import { formatBogotaDateTime } from "@velkra/ui/lib/format";
import { cn } from "@velkra/ui/lib/utils";

import {
  deviceSync,
  type SyncStatus as Status,
} from "../../../adapters/device-ports";
import { enrollment } from "../../../adapters/enrollment";

function label({ state, pending }: Status) {
  if (state === "local-only") return "Sin servidor de sincronización";
  if (pending === null) return "Sincronizando…";
  if (pending > 0) return `${pending} sin sincronizar`;
  return state === "synced" ? "Sincronizado" : "Nada pendiente";
}

/** This Device's receipt prefix, its last sync, and how many records wait to be sent. */
export function SyncStatus() {
  const status = useSyncExternalStore(deviceSync.subscribe, deviceSync.status);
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
    </section>
  );
}
