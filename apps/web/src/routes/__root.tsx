import type { QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  Outlet,
  redirect,
} from "@tanstack/react-router";

import { enrollment } from "../adapters/enrollment";
import { OtherTabNotice } from "../features/access/device-status";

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
  return (
    <div className="min-h-svh bg-paper text-ink">
      <Outlet />
      <OtherTabNotice />
    </div>
  );
}
