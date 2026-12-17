import { bindings, defineConfig } from "cf/config";

/**
 * The API on Cloudflare Workers (src/worker.ts): the Store's in production, and
 * a rehearsal Store's with `--mode staging`. Its settings are Worker secrets,
 * and each Store keeps agents' OAuth state in its own KV namespace:
 * README.md#deployment.
 */
export default defineConfig(({ mode }) => ({
  worker: {
    name: mode === "staging" ? "velkra-api-staging" : "velkra-api",
    compatibilityDate: "2026-12-01",
    compatibilityFlags: [
      // node:crypto, for the Device registry's hashes and codes.
      "nodejs_compat",
      // Lets the OAuth provider fetch Client ID Metadata Documents safely.
      "global_fetch_strictly_public",
    ],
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
      // velkra-staging-oauth and velkra-oauth.
      OAUTH_KV: bindings.kv({
        id:
          mode === "staging"
            ? "2c7a0741353c409e9bccfde394a8ed84"
            : "47dc798ccf234797885b1d76ddd5d2a5",
      }),
    },
  },
}));
