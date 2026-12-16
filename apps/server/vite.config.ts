import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

// Builds the API's Worker for `cf build` and `cf deploy`; development runs it on Bun.
export default defineConfig({
  plugins: [cloudflare()],
});
