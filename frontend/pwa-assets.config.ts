import { defineConfig, minimal2023Preset } from "@vite-pwa/assets-generator/config";

// Source is the simplified Biscuits icon: a pine (#123D3A) rounded square with the
// house/cat inside, transparent corners. The maskable and Apple icons are filled with
// the same pine, so the square's edge disappears and the OS's own rounding takes over.
// public/logo-mark.png (navbar and sign-in) is a tighter crop of the same artwork.
// To swap the artwork, replace public/logo.png (and public/logo-small.png, the bolder-faced
// version used for the favicon and 64px icon; see pwa-assets.small.config.ts) and run
// `bun run generate-pwa-assets`.
export default defineConfig({
  headLinkOptions: { preset: "2023" },
  preset: {
    ...minimal2023Preset,
    transparent: { ...minimal2023Preset.transparent, padding: 0 },
    // Maskable icons get cropped to a circle/squircle, so keep the house inside the safe zone.
    maskable: {
      ...minimal2023Preset.maskable,
      padding: 0.1,
      resizeOptions: { background: "#123D3A" },
    },
    apple: { ...minimal2023Preset.apple, padding: 0, resizeOptions: { background: "#123D3A" } },
  },
  images: ["public/logo.png"],
});
