import { bindings, defineConfig } from "cf/config";

/**
 * The API on Cloudflare Workers (src/worker.ts): the Store's in production, and
 * a rehearsal Store's with `--mode staging`. Its settings are Worker secrets:
 * README.md#deployment.
 */
export default defineConfig(({ mode }) => ({
  worker: {
    name: mode === "staging" ? "velkra-api-staging" : "velkra-api",
    compatibilityDate: "2026-12-01",
    // node:crypto, for the Device registry's hashes and codes.
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "src/worker.ts",
    observability: { enabled: true },
    env: {
      CORS_ORIGIN: bindings.secret(),
      ACCESS_DATABASE_URL: bindings.secret(),
      ACCESS_DATABASE_AUTH_TOKEN: bindings.secret(),
      SYNC_URL: bindings.secret(),
      TURSO_ORGANIZATION: bindings.secret(),
      TURSO_DATABASE: bindings.secret(),
      TURSO_API_TOKEN: bindings.secret(),
    },
  },
}));
