import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { type Period, periodReport } from "@velkra/core/reports";

import { deviceEvents, devicePorts } from "./device-ports";
import { useSession } from "./session";

/**
 * The unlocked User's report over a period, read again whenever this
 * Device's events change: a record made here or synced from another Device.
 * Core refuses a Seller.
 */
export function usePeriodReport(period: Period) {
  const actor = useSession()?.actor ?? null;
  const queryClient = useQueryClient();
  useEffect(
    () =>
      deviceEvents.subscribe(() => {
        void queryClient.invalidateQueries({ queryKey: ["period-report"] });
      }),
    [queryClient],
  );
  return useQuery({
    queryKey: ["period-report", actor, period],
    queryFn: () => (actor ? periodReport(devicePorts, actor, period) : null),
    // The Device's own database answers, with or without a connection.
    networkMode: "always",
  });
}
