import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { activityHistory } from "@velkra/core/oversight";

import { deviceEvents, devicePorts } from "./device-ports";
import { useSession } from "./session";

/**
 * The unlocked User's Activity History of every Business Event this Device
 * holds, read again whenever its events change: a record made here, records
 * from other Devices, or their arrival stamps. Core refuses a Seller.
 */
export function useActivityHistory() {
  const actor = useSession()?.actor ?? null;
  const queryClient = useQueryClient();
  useEffect(
    () =>
      deviceEvents.subscribe(() => {
        void queryClient.invalidateQueries({ queryKey: ["activity"] });
      }),
    [queryClient],
  );
  return useQuery({
    queryKey: ["activity", actor],
    queryFn: () => (actor ? activityHistory(devicePorts, actor) : null),
    // The Device's own database answers, with or without a connection.
    networkMode: "always",
  });
}
