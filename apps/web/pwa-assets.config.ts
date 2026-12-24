import {
  defineConfig,
  minimal2023Preset,
} from "@vite-pwa/assets-generator/config";

// The mark sits inside the maskable safe zone on its own full-bleed ground, so
// no icon adds padding or a background of its own.
export default defineConfig({
  headLinkOptions: {
    preset: "2023",
  },
  preset: {
    transparent: { ...minimal2023Preset.transparent, padding: 0 },
    maskable: { ...minimal2023Preset.maskable, padding: 0 },
    apple: { ...minimal2023Preset.apple, padding: 0 },
  },
  images: ["public/logo.svg"],
});
