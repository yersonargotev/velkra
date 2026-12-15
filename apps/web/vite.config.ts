import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import { varlockVitePlugin } from "@varlock/vite-integration";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  server: {
    port: 3001,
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
      workbox: { globPatterns: ["**/*.{js,css,html,png,svg,ico}"] },
      manifest: {
        name: "Velkra",
        short_name: "Velkra",
        description: "Punto de venta de la tienda, también sin conexión.",
        lang: "es",
        display: "standalone",
        start_url: "/",
        theme_color: "#0c0c0c",
        background_color: "#0c0c0c",
      },
      pwaAssets: { disabled: false, config: true },
    }),
  ],
});
