import { defineConfig, minimal2023Preset } from "@vite-pwa/assets-generator/config";

// Gera os ícones do PWA a partir de public/logo.svg (o rostinho do mascote).
// Use `npm run brand` para regerar a marca inteira + ícones.
// No iPhone e no ícone adaptável do Android o fundo é o roxo da marca (em vez de branco).
const violet = { background: "#5849D8" };

export default defineConfig({
  preset: {
    ...minimal2023Preset,
    apple: { ...minimal2023Preset.apple, resizeOptions: violet },
    maskable: { ...minimal2023Preset.maskable, resizeOptions: violet },
  },
  images: ["public/logo.svg"],
});
