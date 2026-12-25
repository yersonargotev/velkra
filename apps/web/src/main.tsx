import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { lazy, StrictMode, Suspense } from "react";
import ReactDOM from "react-dom/client";

import { routeTree } from "./routeTree.gen";

import "@fontsource-variable/archivo/wdth.css";

const queryClient = new QueryClient();

const router = createRouter({
  routeTree,
  defaultPreload: "intent",
  scrollRestoration: true,
  context: { queryClient },
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
  interface HistoryState {
    /** A one-time confirmation shown on the screen navigated to. */
    notice?: string;
  }
}

// Development only: the production build drops this import entirely.
const Devtools = import.meta.env.DEV
  ? lazy(() => import("./devtools"))
  : () => null;

const rootElement = document.getElementById("app");

if (!rootElement) {
  throw new Error("Root element not found");
}

ReactDOM.createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Suspense>
        <Devtools router={router} />
      </Suspense>
    </QueryClientProvider>
  </StrictMode>,
);
