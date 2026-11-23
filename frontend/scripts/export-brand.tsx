/**
 * Exporta os arquivos da marca (SVG) a partir dos componentes em src/brand/Mascot.tsx,
 * que são a fonte única do desenho. Uso:  npm run brand
 *
 * Gera public/logo.svg (base dos ícones do PWA) e public/brand/*.svg.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";

import Mascot, { BRAND, MascotFace, Wordmark } from "../src/brand/Mascot";

const svg = (el: React.ReactElement) =>
  renderToStaticMarkup(el).replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ');

mkdirSync("public/brand", { recursive: true });
const files: Record<string, string> = {
  "public/logo.svg": svg(<MascotFace size={512} tile />),
  "public/brand/icon.svg": svg(<MascotFace size={512} tile />),
  "public/brand/face.svg": svg(<MascotFace size={240} />),
  "public/brand/mascot-calm.svg": svg(<Mascot mood="calm" size={480} />),
  "public/brand/mascot-breathe.svg": svg(<Mascot mood="breathe" size={480} />),
  "public/brand/mascot-happy.svg": svg(<Mascot mood="happy" size={480} />),
  "public/brand/wordmark-violet.svg": svg(<Wordmark height={144} color={BRAND.violet} />),
  "public/brand/wordmark-white.svg": svg(<Wordmark height={144} color="#FFFFFF" />),
};
for (const [path, content] of Object.entries(files)) {
  writeFileSync(path, content + "\n");
  console.log("✓", path);
}
