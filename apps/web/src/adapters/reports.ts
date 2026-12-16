import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import type { Actor } from "@velkra/core/events";
import {
  dailyClosesReport,
  layawaysReport,
  payablesReport,
  pendingDeliveriesReport,
  type Period,
  periodReport,
  stockReport,
} from "@velkra/core/reports";

import { deviceEvents, devicePorts } from "./device-ports";
import { useSession } from "./session";

/**
 * The unlocked User's report, read again whenever this Device's events
 * change: a record made here or synced from another Device. Core refuses a
 * Seller.
 */
function useReport<T>(
  key: readonly unknown[],
  read: (actor: Actor) => Promise<T>,
) {
  const actor = useSession()?.actor ?? null;
  const queryClient = useQueryClient();
  useEffect(
    () =>
      deviceEvents.subscribe(() => {
        void queryClient.invalidateQueries({ queryKey: ["report"] });
      }),
    [queryClient],
  );
  return useQuery({
    queryKey: ["report", ...key, actor],
    queryFn: () => (actor ? read(actor) : null),
    // The Device's own database answers, with or without a connection.
    networkMode: "always",
  });
}

/** The report over a period of Bogota dates. */
export function usePeriodReport(period: Period) {
  return useReport(["period", period], (actor) =>
    periodReport(devicePorts, actor, period),
  );
}

/** What the Store owes its Suppliers now. */
export function usePayablesReport() {
  return useReport(["payables"], (actor) => payablesReport(devicePorts, actor));
}

/** The Layaways still being paid. */
export function useLayawaysReport() {
  return useReport(["layaways"], (actor) => layawaysReport(devicePorts, actor));
}

/** What waits at the Store to be delivered. */
export function usePendingDeliveriesReport() {
  return useReport(["pending-deliveries"], (actor) =>
    pendingDeliveriesReport(devicePorts, actor),
  );
}

/** Every Product's Stock. */
export function useStockReport() {
  return useReport(["stock"], (actor) => stockReport(devicePorts, actor));
}

/** Every confirmed Daily Close, the newest first. */
export function useDailyClosesReport() {
  return useReport(["daily-closes"], (actor) =>
    dailyClosesReport(devicePorts, actor),
  );
}
