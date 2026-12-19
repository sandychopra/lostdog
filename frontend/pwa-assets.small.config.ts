import { defineConfig, minimal2023Preset } from "@vite-pwa/assets-generator/config";

// Second pass of `bun run generate-pwa-assets`, run after pwa-assets.config.ts: redraws
// the tiny icons (the browser-tab favicon and the 64px app icon) from
// public/logo-small.png, the same artwork with a bolder face (thick eyes, bigger nose,
// no mouth), since the full logo's thin face lines disappear below about 32px.
export default defineConfig({
  headLinkOptions: { preset: "2023" },
  preset: {
    ...minimal2023Preset,
    transparent: { sizes: [64], favicons: [[48, "favicon.ico"]], padding: 0 },
    maskable: { sizes: [] },
    apple: { sizes: [] },
  },
  images: ["public/logo-small.png"],
});
