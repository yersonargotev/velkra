/**
 * `cloudflare:workers` on Bun, where the API runs in development and tests:
 * the OAuth provider imports WorkerEntrypoint from it only to recognize
 * handler classes, which the API never passes. Preloaded by bunfig.toml here
 * and at the repository's root. On Bun the provider warns that Client ID
 * Metadata Documents are disabled: they need the Worker's
 * global_fetch_strictly_public flag.
 */
import { plugin } from "bun";

plugin({
  name: "cloudflare:workers",
  setup(build) {
    build.module("cloudflare:workers", () => ({
      // oxlint-disable-next-line typescript/no-extraneous-class -- only compared against
      exports: { WorkerEntrypoint: class WorkerEntrypoint {} },
      loader: "object",
    }));
  },
});
