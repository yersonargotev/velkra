import { defineConfig } from "cf/config";

/**
 * The web app on Cloudflare Workers as static assets, deployed from `dist`:
 * the Store's in production, and a rehearsal Store's with `--mode staging`
 * (README.md#deployment). public/_headers sends the cross-origin isolation
 * headers Turso's WebAssembly needs.
 */
export default defineConfig(({ mode }) => ({
  worker: {
    name: mode === "staging" ? "velkra-staging" : "velkra",
    compatibilityDate: "2026-12-01",
    assets: { notFoundHandling: "single-page-application" },
  },
}));
