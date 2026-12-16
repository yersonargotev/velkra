import type { QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  Outlet,
  redirect,
  useLocation,
} from "@tanstack/react-router";

import { enrollment } from "../adapters/enrollment";
import {
  OtherTabNotice,
  RevokedDeviceGate,
} from "../features/access/device-status";
import { SessionGate } from "../features/access/unlock-session";

import "../index.css";

export interface RouterAppContext {
  queryClient: QueryClient;
}

const ENROLL_PATH = "/vincular";

export const Route = createRootRouteWithContext<RouterAppContext>()({
  // Every screen but enrollment needs an enrolled Device.
  beforeLoad: ({ location }) => {
    const enrolled = enrollment() !== null;
    if (!enrolled && location.pathname !== ENROLL_PATH)
      throw redirect({ to: ENROLL_PATH });
    if (enrolled && location.pathname === ENROLL_PATH)
      throw redirect({ to: "/" });
  },
  component: RootComponent,
});

function RootComponent() {
  // Every screen but enrollment needs an unlocked session too, on a Device
  // that is not revoked.
  const enrolling = useLocation({
    select: (location) => location.pathname === ENROLL_PATH,
  });
  return (
    <div className="min-h-svh bg-paper text-ink">
      {enrolling ? (
        <Outlet />
      ) : (
        <RevokedDeviceGate>
          <SessionGate>
            <Outlet />
          </SessionGate>
        </RevokedDeviceGate>
      )}
      <OtherTabNotice />
    </div>
  );
}
