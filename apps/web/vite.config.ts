import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import { varlockVitePlugin } from "@varlock/vite-integration";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// Turso's local database runs WebAssembly threads, which need SharedArrayBuffer
// and therefore a cross-origin isolated page. Production hosting must send the
// same headers.
const crossOriginIsolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  server: {
    port: 3001,
    headers: crossOriginIsolation,
  },
  preview: {
    headers: crossOriginIsolation,
  },
  resolve: {
    // The vite entry inlines the WebAssembly in development, where Vite cannot
    // serve the package's worker and .wasm file; production builds use the
    // regular entry.
    alias: [
      {
        find: /^@tursodatabase\/sync-wasm$/,
        replacement: "@tursodatabase/sync-wasm/vite",
      },
    ],
  },
  optimizeDeps: {
    exclude: ["@tursodatabase/sync-wasm"],
  },
  worker: {
    format: "es",
  },
  plugins: [
    varlockVitePlugin({ ssrInjectMode: "auto-load" }),
    tailwindcss(),
    tanstackRouter({
      target: "react",
      autoCodeSplitting: true,
    }),
    // React Compiler runs through Babel and must come before the React plugin.
    babel({ presets: [reactCompilerPreset()] }),
    react(),
    VitePWA({
      registerType: "autoUpdate",
      workbox: {
        globPatterns: [
          "**/*.{js,css,html,png,svg,ico,wasm}",
          // Archivo's latin subset holds every Spanish letter.
          "**/archivo-latin-wdth-*.woff2",
        ],
        // Turso's WebAssembly is about 12 MB and must be cached to boot offline.
        maximumFileSizeToCacheInBytes: 20 * 1024 * 1024,
      },
      manifest: {
        name: "Velkra",
        short_name: "Velkra",
        description: "Punto de venta de la tienda, también sin conexión.",
        lang: "es",
        display: "standalone",
        start_url: "/",
        theme_color: "#3e63dd",
        background_color: "#3e63dd",
      },
      pwaAssets: { disabled: false, config: true },
    }),
  ],
});
