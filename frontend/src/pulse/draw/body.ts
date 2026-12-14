/**
 * Pulsos do grupo "Corpo" — versão "de cinema": luz de verdade, profundidade (camadas com
 * ar entre elas), névoa, materiais (vidro, metal, água) e texturas de ruído feitas uma vez só.
 *
 * Desempenho: tudo que é pesado (ruído, céu estrelado, paisagem, lua) é desenhado UMA vez num
 * canvas separado e guardado; a cada quadro só "colamos" esses desenhos e animamos o resto.
 */
import { clamp01, ease, glowSprite, hsla, lerp, light, rand, stars, TAU, vignette, type Frame } from "./core";

type Ctx = CanvasRenderingContext2D;

// ===================== Ferramentas internas =====================

const smooth = (a: number, b: number, x: number) => {
  const k = clamp01((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
/** Leva o matiz `to` para perto de `from` (caminho curto na roda de cores). */
const hueNear = (from: number, to: number) => from + ((((to - from) % 360) + 540) % 360) - 180;

function newCanvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

// Desenhos prontos guardados por chave (com limite, para não crescer sem fim).
const store = new Map<string, HTMLCanvasElement>();
function memo(key: string, w: number, h: number, paint: (g: Ctx, w: number, h: number, c: HTMLCanvasElement) => void) {
  let c = store.get(key);
  if (!c) {
    if (store.size > 90) store.clear();
    c = newCanvas(w, h);
    paint(c.getContext("2d")!, c.width, c.height, c);
    store.set(key, c);
  }
  return c;
}

// Ruído suave (value noise) que se repete sem emenda — base de nuvens, névoa e água.
let lat: Float32Array | null = null;
function lattice() {
  if (!lat) {
    lat = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) lat[i] = rand(i * 0.618 + 0.5);
  }
  return lat;
}
function vnoise(T: Float32Array, x: number, y: number, px: number, py: number, s: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let fx = x - xi;
  let fy = y - yi;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const x0 = ((xi % px) + px) % px;
  const y0 = ((yi % py) + py) % py;
  const x1 = (x0 + 1) % px;
  const y1 = (y0 + 1) % py;
  const o = s * 7919;
  const a = T[(y0 * 263 + x0 + o) & 65535];
  const b = T[(y0 * 263 + x1 + o) & 65535];
  const c = T[(y1 * 263 + x0 + o) & 65535];
  const d = T[(y1 * 263 + x1 + o) & 65535];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
/** Várias camadas de ruído somadas (detalhe grande + pequeno). */
function fbm(x: number, y: number, px: number, py: number, oct: number, seed: number) {
  const T = lattice();
  let s = 0;
  let a = 0.5;
  let n = 0;
  let f = 1;
  for (let o = 0; o < oct; o++) {
    s += a * vnoise(T, x * f, y * f, px * f, py * f, seed + o);
    n += a;
    a *= 0.5;
    f *= 2;
  }
  return s / n;
}

/** Máscara branca cuja transparência vem de `fn(u, v)` (0..1). Feita uma vez. */
function pixelMap(key: string, w: number, h: number, fn: (u: number, v: number) => number) {
  return memo(`px|${key}`, w, h, (g, W, H) => {
    const img = g.createImageData(W, H);
    const d = img.data;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        d[i] = d[i + 1] = d[i + 2] = 255;
        d[i + 3] = clamp01(fn(x / W, y / H)) * 255;
      }
    }
    g.putImageData(img, 0, 0);
  });
}

/** Máscara pintada com uma cor fixa (guardada). */
function tint(name: string, mask: HTMLCanvasElement, color: string) {
  return memo(`tint|${name}|${color}`, mask.width, mask.height, (g, W, H) => {
    g.drawImage(mask, 0, 0);
    g.globalCompositeOperation = "source-in";
    g.fillStyle = color;
    g.fillRect(0, 0, W, H);
  });
}

/** Máscara pintada com uma cor que muda a cada quadro (usa um canvas de rascunho; use na hora). */
const scratch = new Map<string, HTMLCanvasElement>();
function tintNow(mask: HTMLCanvasElement, color: string) {
  const k = `${mask.width}x${mask.height}`;
  let c = scratch.get(k);
  if (!c) {
    if (scratch.size > 8) scratch.clear();
    c = newCanvas(mask.width, mask.height);
    scratch.set(k, c);
  }
  const g = c.getContext("2d")!;
  g.globalCompositeOperation = "copy";
  g.drawImage(mask, 0, 0);
  g.globalCompositeOperation = "source-in";
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

/** Repete uma textura na horizontal cobrindo a largura (para nuvens/névoa que deslizam). */
function hTile(ctx: Ctx, img: HTMLCanvasElement, shift: number, y: number, tileW: number, tileH: number, alpha: number, w: number) {
  if (alpha <= 0.005) return;
  ctx.globalAlpha = Math.min(1, alpha);
  const tw = Math.max(8, Math.round(tileW)); // posições inteiras: sem "costura" entre as cópias
  let x = Math.round((((shift % tw) + tw) % tw) - tw);
  for (; x < w; x += tw) ctx.drawImage(img, x, y, tw, tileH);
  ctx.globalAlpha = 1;
}

/** Brilho grande e macio (queda longa, como luz no ar), 256px. */
function soft(hue: number, sat: number, l: number) {
  return memo(`soft|${Math.round(hue)}|${sat}|${l}`, 256, 256, (g) => {
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (let i = 0; i <= 14; i++) {
      const r = i / 14;
      const a = (0.62 * Math.exp(-r * 7) + 0.38 * (1 - r) * (1 - r)) * (1 - r * r * r);
      const ll = l + (100 - l) * 0.55 * Math.exp(-r * 12);
      gr.addColorStop(r, hsla(hue, sat, ll, a));
    }
    g.fillStyle = gr;
    g.fillRect(0, 0, 256, 256);
  });
}

/** Desenha um sprite centrado, com raios x/y separados (permite elipses). */
function blit(ctx: Ctx, img: HTMLCanvasElement, x: number, y: number, rx: number, ry: number, alpha: number) {
  if (alpha <= 0.005 || rx <= 0.3 || ry <= 0.3) return;
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.drawImage(img, x - rx, y - ry, rx * 2, ry * 2);
  ctx.globalAlpha = 1;
}

/** Escala de pixels da tela (para desenhos guardados ficarem nítidos), no máximo 2. */
const pxScale = (ctx: Ctx) => Math.min(2, Math.max(1, Math.round(ctx.getTransform().a * 2) / 2));

// ---------- Montanhas (cristas com ruído "serrilhado") ----------
interface Ridge {
  base: number;
  amp: number;
  seed: number;
  freq: number;
  sharp: number;
}
function ridgeH(u: number, r: Ridge) {
  const T = lattice();
  let s = 0;
  let a = 0.5;
  let n = 0;
  let fq = r.freq;
  for (let o = 0; o < 5; o++) {
    let v = vnoise(T, u * fq + r.seed * 3.1, r.seed * 1.7 + o * 5.3, 1e6, 1e6, r.seed + o);
    v = lerp(v, 1 - Math.abs(2 * v - 1), r.sharp);
    s += a * v;
    n += a;
    a *= 0.5;
    fq *= 2.03;
  }
  return clamp01((s / n - 0.5) * 1.9 + 0.5);
}
const ridgeY = (w: number, h: number, r: Ridge, x: number) => h * r.base - h * r.amp * ridgeH(x / w, r);

const paths = new Map<string, Path2D>();
function cachedPath(key: string, build: (p: Path2D) => void) {
  let p = paths.get(key);
  if (!p) {
    if (paths.size > 80) paths.clear();
    p = new Path2D();
    build(p);
    paths.set(key, p);
  }
  return p;
}
function rangePath(w: number, h: number, r: Ridge) {
  return cachedPath(`rg|${w}|${h}|${r.seed}|${r.base}`, (p) => {
    p.moveTo(-4, h + 4);
    for (let x = -4; x <= w + 8; x += 4) p.lineTo(x, ridgeY(w, h, r, x));
    p.lineTo(w + 8, h + 4);
    p.closePath();
  });
}
/** Pinheiro em silhueta (andares de galhos). */
function pine(p: Path2D, x: number, y: number, th: number) {
  const tiers = 5;
  const wd = th * 0.3;
  const yy = (k: number) => y - th + (th * 0.88 * k) / tiers;
  const ww = (k: number) => (wd * (0.35 + 0.65 * k / tiers));
  p.moveTo(x, y - th);
  for (let k = 1; k <= tiers; k++) {
    p.lineTo(x + ww(k), yy(k));
    if (k < tiers) p.lineTo(x + ww(k) * 0.4, yy(k) - th * 0.015);
  }
  p.lineTo(x + th * 0.025, y);
  p.lineTo(x + th * 0.025, y + 3);
  p.lineTo(x - th * 0.025, y + 3);
  p.lineTo(x - th * 0.025, y);
  for (let k = tiers; k >= 1; k--) {
    p.lineTo(x - ww(k), yy(k));
    if (k > 1) p.lineTo(x - ww(k - 1) * 0.4, yy(k - 1) - th * 0.015);
  }
  p.closePath();
}
function forestPath(w: number, h: number, r: Ridge, count: number, minH: number, maxH: number, seed: number) {
  return cachedPath(`fr|${w}|${h}|${r.seed}|${count}|${seed}`, (p) => {
    for (let i = 0; i < count; i++) {
      if (rand(seed + i * 3) < 0.18) continue; // clareiras
      const x = ((i + 0.5 + (rand(seed + i) - 0.5) * 0.9) / count) * w;
      const th = h * lerp(minH, maxH, Math.pow(rand(seed + i + 50), 1.5));
      pine(p, x, ridgeY(w, h, r, x) + th * 0.08, th);
    }
  });
}

// Texturas de ruído usadas por várias cenas.
/** Densidade de nuvem fina: "ilhas" com borda recortada pelo ruído (não vira listra nem pílula). */
function stratus(u: number, v: number) {
  if (v <= 0 || v >= 1) return 0;
  const env = Math.pow(Math.sin(Math.PI * v), 0.9);
  const cover = fbm(u * 3, 0.5, 3, 1, 3, 25);
  const n = fbm(u * 8, v * 4, 8, 4, 5, 21);
  return smooth(0, 0.32, n + env * (0.2 + 0.8 * cover) - 0.92) * (0.55 + 0.45 * n);
}
const stratusMask = () => pixelMap("stratus", 512, 128, stratus);
/** Só a parte de baixo das nuvens (onde a luz do sol nascente bate). */
const stratusUnder = () =>
  pixelMap("stratusU2", 512, 128, (u, v) =>
    stratus(u, v) * (0.25 + 0.75 * smooth(0.35, 0.85, v)) * (1 - 0.6 * Math.min(1, stratus(u, v + 0.06) * 1.5)));
const mistMask = () =>
  pixelMap("mist", 512, 96, (u, v) => {
    const env = Math.pow(Math.sin(Math.PI * v), 2);
    return env * (0.2 + 0.95 * smooth(0.3, 0.75, fbm(u * 5, v * 2, 5, 2, 4, 31)));
  });
const causticMask = () =>
  pixelMap("caust", 256, 256, (u, v) => {
    const n = fbm(u * 5, v * 5, 5, 5, 3, 33);
    const m = fbm(u * 4 + 0.5, v * 4, 4, 4, 2, 34);
    return Math.pow(1 - Math.abs(2 * n - 1), 7) * 0.8 + Math.pow(1 - Math.abs(2 * m - 1), 10) * 0.5;
  });

// ===================== Bom dia — Nascer do sol =====================

const SUN_RIDGES: Ridge[] = [
  { base: 0.64, amp: 0.1, seed: 3, freq: 2.2, sharp: 0.7 },
  { base: 0.68, amp: 0.085, seed: 7, freq: 2.8, sharp: 0.6 },
  { base: 0.73, amp: 0.08, seed: 13, freq: 2.1, sharp: 0.45 },
  { base: 0.8, amp: 0.07, seed: 19, freq: 1.6, sharp: 0.3 },
  { base: 0.9, amp: 0.06, seed: 23, freq: 1.2, sharp: 0.2 },
];
const SUN_HAZE = [0.82, 0.62, 0.42, 0.2, 0.04];

/** Raios de luz (feixes com larguras diferentes), desenhados uma vez e desfocados. */
function raysMask() {
  return memo("rays", 512, 512, (g, W, H, c) => {
    g.translate(256, 256);
    for (let i = 0; i < 46; i++) {
      const a = rand(i + 500) * TAU;
      const wd = 0.008 + rand(i + 600) * 0.045;
      const al = 0.12 + rand(i + 700) * 0.55;
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, 256);
      gr.addColorStop(0, `rgba(255,255,255,${al})`);
      gr.addColorStop(0.25, `rgba(255,255,255,${al * 0.55})`);
      gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, 256, a - wd, a + wd);
      g.closePath();
      g.fill();
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (typeof g.filter === "string") {
      const tmp = newCanvas(W, H);
      const tg = tmp.getContext("2d")!;
      tg.filter = "blur(3px)";
      tg.drawImage(c, 0, 0);
      g.clearRect(0, 0, W, H);
      g.drawImage(tmp, 0, 0);
    }
  });
}

/** Bom dia — Nascer do sol: o sol nasce atrás das montanhas e o céu passa da madrugada ao dourado. */
export function sunrise(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  const r = ease(progress * 1.15);
  const mn = Math.min(w, h);
  const sunX = w * 0.5;
  const sunY = lerp(h * 0.7, h * 0.34, r);
  const sr = mn * 0.065;
  const hH = hueNear(300, hue); // matiz escolhido, alcançado pelo lado rosa (nunca pelo verde)
  const pink = hueNear(280, hue - 25);

  // 1) Céu em várias faixas (da noite azul ao horizonte dourado).
  const g = ctx.createLinearGradient(0, 0, 0, h * 0.78);
  g.addColorStop(0, hsla(lerp(238, 214, r), 48, lerp(4, 19, r), 1));
  g.addColorStop(0.28, hsla(lerp(252, 220, r), 40, lerp(8, 31, r), 1));
  g.addColorStop(0.52, hsla(lerp(280, pink, r), lerp(36, 52, r), lerp(14, 48, r), 1));
  g.addColorStop(0.74, hsla(lerp(lerp(300, hH, 0.6), hH, r), lerp(58, 85, r), lerp(27, 63, r), 1));
  g.addColorStop(1, hsla(hH + 8, 92, lerp(42, 78, r), 1));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Clarão do horizonte (a luz chega antes do sol).
  ctx.globalCompositeOperation = "lighter";
  blit(ctx, soft(hH + 5, 90, 55), sunX, Math.max(sunY, h * 0.6), w * 1.05 * (1 + 0.06 * breath), h * 0.2 * (1 + 0.1 * breath),
    (0.2 + 0.14 * breath) * (0.55 + 0.45 * r));
  ctx.globalCompositeOperation = "source-over";
  stars({ ...f, hue: 210 }, 60, h * 0.5, 0.7 * (1 - r) * (1 - r));

  // 2) Nuvens finas, iluminadas por baixo pelo sol (borda inferior dourada).
  const strat = stratusMask();
  const under = stratusUnder();
  const cloudBody = hsla(lerp(262, hueNear(262, hue + 330), r), 26, lerp(12, 44, r), 1);
  const cloudLit = hsla(lerp(hueNear(hH, pink + 10), hH + 8, r), 90, lerp(55, 80, r), 1);
  const bands: [number, number, number, number][] = [[0.13, 0.15, 1.5, 3], [0.27, 0.1, 1.25, 5], [0.4, 0.065, 1.05, 8]];
  for (const [by, bh, tw, sp] of bands) {
    const y = h * by;
    const hh = h * bh;
    const shift = t * sp + by * 997;
    hTile(ctx, tintNow(strat, cloudBody), shift, y, w * tw, hh, 0.8, w);
    hTile(ctx, tintNow(under, cloudLit), shift, y, w * tw, hh, (0.25 + 0.6 * r) * (0.8 + 0.2 * breath) * (by > 0.2 ? 1 : 0.75), w);
  }

  // 3) Feixes de luz saindo do sol (giram bem devagar; acendem ao inspirar).
  ctx.globalCompositeOperation = "lighter";
  ctx.save();
  ctx.translate(sunX, sunY);
  ctx.rotate(t * 0.012);
  const L = Math.max(w, h) * 1.05;
  ctx.globalAlpha = (0.1 + 0.16 * breath) * (0.45 + 0.55 * r);
  ctx.drawImage(tint("rays", raysMask(), hsla(hH + 12, 95, 78, 1)), -L, -L, L * 2, L * 2);
  ctx.restore();
  ctx.globalAlpha = 1;

  // 4) Sol: coroa larga, halo e disco com borda mais quente (como na foto).
  const sunHue = hH + lerp(-6, 14, r);
  blit(ctx, soft(sunHue + 5, 95, 60), sunX, sunY, sr * (13 + 3 * breath), sr * (13 + 3 * breath), (0.22 + 0.14 * breath) * (0.6 + 0.4 * r));
  blit(ctx, soft(sunHue + 10, 100, 70), sunX, sunY, sr * (4.2 + 1.4 * breath), sr * (4.2 + 1.4 * breath), 0.62 + 0.25 * breath);
  ctx.globalCompositeOperation = "source-over";
  const sR = sr * (1 + 0.04 * breath);
  const dg = ctx.createRadialGradient(sunX - sR * 0.12, sunY - sR * 0.12, 0, sunX, sunY, sR);
  dg.addColorStop(0, hsla(sunHue + 20, 100, 97, 1));
  dg.addColorStop(0.65, hsla(sunHue + 14, 100, lerp(82, 91, r), 1));
  dg.addColorStop(1, hsla(sunHue + 4, 95, lerp(64, 80, r), 1));
  ctx.fillStyle = dg;
  ctx.beginPath();
  ctx.arc(sunX, sunY, sR, 0, TAU);
  ctx.fill();
  // Risco horizontal de lente.
  ctx.globalCompositeOperation = "lighter";
  blit(ctx, soft(sunHue + 15, 90, 72), sunX, sunY, sr * 9, sr * 0.2, 0.22 + 0.14 * breath);
  ctx.globalCompositeOperation = "source-over";

  // 5) Montanhas em camadas: as de longe somem no ar (mais claras e da cor do céu).
  const haze = [lerp(292, hH, r), lerp(34, 55, r), lerp(22, 57, r)];
  const dark = [lerp(255, hueNear(255, hue + 320), r * 0.7), lerp(24, 32, r), lerp(4, 11, r)];
  const mist = mistMask();
  SUN_RIDGES.forEach((R, i) => {
    const k = SUN_HAZE[i];
    const c0 = lerp(dark[0], haze[0], k);
    const c1 = lerp(dark[1], haze[1], k);
    const c2 = lerp(dark[2], haze[2], k);
    const top = h * (R.base - R.amp);
    const gr = ctx.createLinearGradient(0, top, 0, h * R.base + h * 0.05);
    gr.addColorStop(0, hsla(c0, c1, c2 + 2, 1));
    gr.addColorStop(1, hsla(lerp(c0, haze[0], 0.3), c1, lerp(c2, haze[2], 0.32), 1));
    ctx.fillStyle = gr;
    const path = rangePath(w, h, R);
    ctx.fill(path);
    if (i === 3) ctx.fill(forestPath(w, h, R, 34, 0.018, 0.04, 70));
    if (i === 4) ctx.fill(forestPath(w, h, R, 9, 0.05, 0.11, 90));
    // Contraluz: crista acesa perto do sol.
    if (i < 4) {
      const a = (0.55 - i * 0.12) * (0.7 + 0.3 * breath) * (1 - 0.35 * r);
      const lg = ctx.createLinearGradient(sunX - w * 0.6, 0, sunX + w * 0.6, 0);
      lg.addColorStop(0, hsla(sunHue + 15, 100, 80, 0));
      lg.addColorStop(0.5, hsla(sunHue + 15, 100, 80, a));
      lg.addColorStop(1, hsla(sunHue + 15, 100, 80, 0));
      ctx.strokeStyle = lg;
      ctx.lineWidth = 1.4;
      ctx.stroke(path);
      // Névoa da manhã deitada no vale, deslizando (as de perto mais rápido = paralaxe).
      hTile(ctx, tintNow(mist, hsla(haze[0], haze[1] * 0.8, Math.min(86, haze[2] + 10), 1)),
        t * (3 + i * 3) + i * 211, h * R.base - h * 0.04 - breath * h * 0.004, w * 1.6, h * 0.075, (0.42 - i * 0.07) * (0.85 + 0.15 * breath), w);
    }
  });

  // 6) A luz do sol "vaza" um pouco por cima das cristas.
  ctx.globalCompositeOperation = "lighter";
  blit(ctx, soft(sunHue + 10, 95, 65), sunX, Math.min(sunY, h * 0.56), sr * 5, sr * 3.2, 0.16 + 0.1 * breath);
  ctx.globalCompositeOperation = "source-over";
  vignette(f, 0.3);
}

// ===================== Cansaço — Recarga =====================

/** Cilindro (laterais + frente arredondada), visto um pouco de cima. */
function tube(ctx: Ctx, cx: number, rx: number, y0: number, y1: number, ery: number) {
  ctx.beginPath();
  ctx.moveTo(cx - rx, y0);
  ctx.lineTo(cx - rx, y1);
  ctx.ellipse(cx, y1, rx, ery, 0, Math.PI, 0, true);
  ctx.lineTo(cx + rx, y0);
  ctx.ellipse(cx, y0, rx, ery, 0, 0, Math.PI, true);
  ctx.closePath();
}

/** Tampa de metal escovado (faixas claras e escuras = reflexo do ambiente). */
function metalCap(ctx: Ctx, cx: number, rx: number, y0: number, y1: number, ery: number, hue: number, glow: number) {
  const mg = ctx.createLinearGradient(cx - rx, 0, cx + rx, 0);
  mg.addColorStop(0, hsla(hue, 10, 8, 1));
  mg.addColorStop(0.14, hsla(hue, 12, 30, 1));
  mg.addColorStop(0.27, hsla(hue, 10, 78, 1));
  mg.addColorStop(0.36, hsla(hue, 10, 34, 1));
  mg.addColorStop(0.62, hsla(hue, 10, 18, 1));
  mg.addColorStop(0.86, hsla(hue, 25, 38 + 20 * glow, 1));
  mg.addColorStop(1, hsla(hue, 10, 9, 1));
  tube(ctx, cx, rx, y0, y1, ery);
  ctx.fillStyle = mg;
  ctx.fill();
  // Face de cima (elipse) com brilho suave.
  const tg = ctx.createLinearGradient(0, y0 - ery, 0, y0 + ery);
  tg.addColorStop(0, hsla(hue, 10, 22, 1));
  tg.addColorStop(1, hsla(hue, 10, 48, 1));
  ctx.fillStyle = tg;
  ctx.beginPath();
  ctx.ellipse(cx, y0, rx, ery, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = hsla(hue, 15, 80, 0.35);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(cx, y0, rx, ery, 0, 0.15, Math.PI - 0.15);
  ctx.stroke();
}

/**
 * Cansaço — Recarga: uma bateria de vidro com líquido de luz que vai enchendo a cada
 * respiração. Ao inspirar o líquido sobe e brilha; bolhas sobem por dentro; cheia, solta faíscas.
 */
export function recharge(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  const mn = Math.min(w, h * 0.6);
  const cx = w / 2;
  const cw = mn * 0.32;
  const ch = mn * 0.72;
  const rx = cw / 2;
  const ery = cw * 0.15;
  const floorY = h * 0.64;
  const capB = cw * 0.22;
  const capT = cw * 0.16;
  const yBot = floorY - capB;
  const yTop = yBot - ch;
  const charge = lerp(0.1, 1, ease(progress * 1.08));
  const level = clamp01(charge * (0.92 + 0.08 * breath));
  const full = clamp01((progress - 0.88) / 0.12);
  const gk = 0.3 + 0.7 * level; // quanto a luz do líquido ilumina a sala
  const ys = yBot - level * (ch - ery * 0.5); // superfície do líquido

  // 1) Sala escura: parede + mesa com horizonte suave atrás da bateria.
  const horizonY = floorY - cw * 0.55;
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, hsla(hue, 22, 3, 1));
  bg.addColorStop(horizonY / h - 0.01, hsla(hue, 26, 7 + 3 * gk * (0.7 + 0.3 * breath), 1));
  bg.addColorStop(horizonY / h, hsla(hue, 20, 11 + 3 * gk, 1));
  bg.addColorStop(Math.min(0.99, horizonY / h + 0.25), hsla(hue, 22, 5, 1));
  bg.addColorStop(1, hsla(hue, 20, 2, 1));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = "lighter";
  // Luz do líquido na parede atrás (cresce ao inspirar e com a carga).
  blit(ctx, soft(hue, 70, 45), cx, (yTop + yBot) / 2 + (yBot - ys) * 0.1, mn * (0.95 + 0.15 * breath) * (0.75 + 0.35 * level),
    mn * (0.95 + 0.15 * breath) * (0.75 + 0.35 * level), 0.16 + 0.2 * level + 0.1 * breath + 0.15 * full);
  // Poeira no ar, fora de foco (perto = maior e mais apagada).
  for (let i = 0; i < 22; i++) {
    const depth = rand(i + 11);
    const x = (rand(i) * w + Math.sin(t * 0.15 + i) * 14 + w) % w;
    const y = (((rand(i + 3) * h * 0.8 - t * (3 + 6 * depth)) % (h * 0.8)) + h * 0.8) % (h * 0.8);
    light(ctx, glowSprite(hue + 10, 55, 70), x, y, 1.5 + depth * depth * 9, (0.08 + 0.18 * (1 - depth)) * gk);
  }
  ctx.globalCompositeOperation = "source-over";

  // 2) Sombra de contato + poça de luz e reflexo na mesa.
  const sh = ctx.createRadialGradient(cx, floorY, 0, cx, floorY, rx * 1.6);
  sh.addColorStop(0, "rgba(0,0,0,0.7)");
  sh.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = sh;
  ctx.save();
  ctx.translate(cx, floorY);
  ctx.scale(1, 0.32);
  ctx.translate(-cx, -floorY);
  ctx.fillRect(cx - rx * 1.6, floorY - rx * 1.6, rx * 3.2, rx * 3.2);
  ctx.restore();
  ctx.globalCompositeOperation = "lighter";
  blit(ctx, soft(hue + 5, 85, 50), cx, floorY + ery * 0.8, rx * 4.2, ery * 2.6, (0.3 + 0.15 * breath) * gk);
  const rf = ctx.createLinearGradient(0, floorY, 0, floorY + ch * 0.45);
  rf.addColorStop(0, hsla(hue + 5, 85, 50, 0.22 * level));
  rf.addColorStop(1, hsla(hue + 5, 85, 50, 0));
  ctx.fillStyle = rf;
  ctx.fillRect(cx - rx * 0.95, floorY + ery, rx * 1.9, ch * 0.45);
  ctx.globalCompositeOperation = "source-over";

  // 3) Tampa de baixo.
  metalCap(ctx, cx, rx * 1.06, yBot, floorY, ery * 1.06, hue, level * 0.5);

  // 4) Dentro do vidro (fundo): escuro translúcido, bordas mais densas (espessura do vidro).
  tube(ctx, cx, rx, yTop, yBot, ery);
  const ig = ctx.createLinearGradient(cx - rx, 0, cx + rx, 0);
  ig.addColorStop(0, hsla(hue, 25, 13, 0.9));
  ig.addColorStop(0.2, hsla(hue, 25, 6, 0.65));
  ig.addColorStop(0.8, hsla(hue, 25, 6, 0.65));
  ig.addColorStop(1, hsla(hue, 25, 13, 0.9));
  ctx.fillStyle = ig;
  ctx.fill();

  // 5) Líquido de luz (recortado pelo vidro).
  ctx.save();
  tube(ctx, cx, rx * 0.97, yTop, yBot, ery * 0.97);
  ctx.clip();
  tube(ctx, cx, rx, ys, yBot, ery);
  const lg = ctx.createLinearGradient(0, ys, 0, yBot + ery);
  lg.addColorStop(0, hsla(hue + 10, 90, 60 + 8 * breath, 0.96));
  lg.addColorStop(0.45, hsla(hue, 88, 44, 0.96));
  lg.addColorStop(1, hsla(hue - 12, 85, 27, 0.97));
  ctx.fillStyle = lg;
  ctx.fill();
  // Volume: laterais mais escuras (é um cilindro, não um retângulo).
  const vg = ctx.createLinearGradient(cx - rx, 0, cx + rx, 0);
  vg.addColorStop(0, "rgba(0,0,0,0.5)");
  vg.addColorStop(0.22, "rgba(0,0,0,0.06)");
  vg.addColorStop(0.5, "rgba(0,0,0,0)");
  vg.addColorStop(0.78, "rgba(0,0,0,0.1)");
  vg.addColorStop(1, "rgba(0,0,0,0.55)");
  ctx.fillStyle = vg;
  ctx.fill();
  ctx.globalCompositeOperation = "lighter";
  // Brilho por dentro + veios de luz (cáusticas) subindo.
  blit(ctx, soft(hue + 10, 90, 60), cx, (ys + yBot) / 2, rx * 1.5, Math.max(rx, (yBot - ys) * 0.7), 0.3 + 0.25 * breath);
  ctx.save();
  tube(ctx, cx, rx, ys, yBot, ery);
  ctx.clip();
  const caus = tint("caustR", causticMask(), hsla(hue + 20, 90, 80, 1));
  const tile = cw * 1.2;
  ctx.globalAlpha = 0.22 + 0.12 * breath;
  for (let y = ys - tile + ((((-t * 14) % tile) + tile) % tile); y < yBot + ery; y += tile) {
    ctx.drawImage(caus, cx - tile / 2, y, tile, tile);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  // Bolhas: anel fino + ponto de brilho (como bolha de verdade), maiores ao subir.
  for (let i = 0; i < 20; i++) {
    const speed = 0.05 + rand(i) * 0.07;
    const k = (rand(i + 9) + t * speed * (0.8 + 0.6 * breath)) % 1;
    const by = yBot + ery * 0.5 - k * (yBot - yTop);
    if (by < ys + ery * 0.6) continue;
    const bx = cx + rx * (rand(i + 3) * 1.5 - 0.75) + Math.sin(t * 1.6 + i) * rx * 0.05;
    const br = cw * (0.012 + 0.022 * rand(i + 5)) * (0.6 + 0.6 * k);
    light(ctx, glowSprite(hue + 20, 85, 55), bx, by, br * 3, 0.3);
    ctx.strokeStyle = hsla(hue + 20, 90, 88, 0.55);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    ctx.fillRect(bx - br * 0.45, by - br * 0.5, Math.max(1, br * 0.35), Math.max(1, br * 0.35));
  }
  ctx.globalCompositeOperation = "source-over";
  // Superfície vista de cima (elipse clara), ondulando de leve, com menisco brilhante.
  const tilt = Math.sin(t * 1.3) * 0.025 * (1 - full * 0.6);
  const sg = ctx.createRadialGradient(cx - rx * 0.2, ys - ery * 0.2, 0, cx, ys, rx);
  sg.addColorStop(0, hsla(hue + 15, 95, 86, 0.98));
  sg.addColorStop(1, hsla(hue + 8, 90, 58, 0.98));
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.ellipse(cx, ys, rx, ery * (0.92 + 0.08 * Math.sin(t * 2.1)), tilt, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = hsla(hue + 15, 100, 92, 0.7);
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.globalCompositeOperation = "lighter";
  blit(ctx, soft(hue + 15, 90, 70), cx, ys, rx * 1.5, ery * 3, 0.35 + 0.3 * breath);
  ctx.globalCompositeOperation = "source-over";
  ctx.restore();

  // 6) Vidro da frente: bordas refletem mais (Fresnel), faixas de reflexo e marcas gravadas.
  tube(ctx, cx, rx, yTop, yBot, ery);
  const fg = ctx.createLinearGradient(cx - rx, 0, cx + rx, 0);
  fg.addColorStop(0, "rgba(255,255,255,0.2)");
  fg.addColorStop(0.07, "rgba(255,255,255,0.04)");
  fg.addColorStop(0.5, "rgba(255,255,255,0)");
  fg.addColorStop(0.93, "rgba(255,255,255,0.04)");
  fg.addColorStop(1, "rgba(255,255,255,0.16)");
  ctx.fillStyle = fg;
  ctx.fill();
  const strip = (x0: number, x1: number, a: number) => {
    const sg2 = ctx.createLinearGradient(0, yTop, 0, yBot);
    sg2.addColorStop(0, "rgba(255,255,255,0)");
    sg2.addColorStop(0.12, `rgba(255,255,255,${a})`);
    sg2.addColorStop(0.75, `rgba(255,255,255,${a * 0.7})`);
    sg2.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = sg2;
    ctx.fillRect(x0, yTop, x1 - x0, yBot - yTop);
  };
  strip(cx - rx * 0.86, cx - rx * 0.44, 0.07);
  strip(cx - rx * 0.72, cx - rx * 0.62, 0.42);
  strip(cx + rx * 0.74, cx + rx * 0.8, 0.2);
  strip(cx + rx * 0.3, cx + rx * 0.36, 0.06);
  // Contorno do vidro (bordas finas).
  ctx.strokeStyle = hsla(hue + 10, 40, 85, 0.3);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - rx, yTop);
  ctx.lineTo(cx - rx, yBot);
  ctx.moveTo(cx + rx, yTop);
  ctx.lineTo(cx + rx, yBot);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, yBot, rx, ery, 0, 0, Math.PI);
  ctx.stroke();
  // Marcas de medida gravadas no vidro (acendem quando o líquido passa).
  for (let i = 1; i <= 10; i++) {
    const my = yBot - (ch - ery * 0.5) * (i / 10.5);
    const on = ys <= my;
    const long = i % 5 === 0;
    const x0 = cx + rx * 0.42;
    const len = rx * (long ? 0.3 : 0.17);
    ctx.strokeStyle = on ? hsla(hue + 15, 90, 85, 0.9) : "rgba(255,255,255,0.28)";
    ctx.lineWidth = long ? 1.6 : 1.1;
    ctx.beginPath();
    ctx.moveTo(x0, my);
    ctx.quadraticCurveTo(x0 + len * 0.5, my + ery * 0.08, x0 + len, my + ery * 0.2);
    ctx.stroke();
    if (on) {
      ctx.globalCompositeOperation = "lighter";
      light(ctx, glowSprite(hue + 15, 85, 70), x0 + len / 2, my, len * 0.8, 0.25);
      ctx.globalCompositeOperation = "source-over";
    }
  }

  // 7) Tampa de cima + polo "+" (brilha quando cheia).
  metalCap(ctx, cx, rx * 1.06, yTop - capT, yTop, ery * 1.06, hue, level * 0.5);
  const nr = rx * 0.36;
  metalCap(ctx, cx, nr, yTop - capT - capB * 0.5, yTop - capT, ery * 0.36, hue, full);
  if (full > 0) {
    ctx.globalCompositeOperation = "lighter";
    blit(ctx, soft(hue + 20, 90, 70), cx, yTop - capT - capB * 0.5, nr * 4, nr * 3, full * (0.5 + 0.3 * breath));
    // Faíscas subindo, com rastro curto.
    for (let i = 0; i < 26; i++) {
      const k = (rand(i + 40) + t * (0.15 + rand(i) * 0.2)) % 1;
      const a = rand(i + 70) * TAU;
      const rr = mn * (0.16 + 0.24 * k);
      const x = cx + Math.cos(a) * rr * 0.9;
      const y = (yTop + yBot) / 2 + Math.sin(a) * rr * 1.1 - k * mn * 0.22;
      const al = full * (1 - k) * 0.9;
      ctx.strokeStyle = hsla(hue + 30, 90, 80, al * 0.5);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + mn * 0.03);
      ctx.stroke();
      light(ctx, glowSprite(hue + 30, 85, 70), x, y, mn * 0.012, al);
    }
    ctx.globalCompositeOperation = "source-over";
  }
  vignette(f, 0.35);
}

// ===================== Dor de cabeça — Névoa e buraco negro =====================

/** Disco de acreção visto de frente: anel com estrias que giram (desenhado uma vez). */
const diskMask = () =>
  pixelMap("disk", 384, 384, (u, v) => {
    const x = u * 2 - 1;
    const y = v * 2 - 1;
    const r = Math.hypot(x, y);
    if (r > 1 || r < 0.28) return 0;
    const th = (Math.atan2(y, x) / TAU + 1) % 1;
    const n = fbm(th * 28, r * 7, 28, 1e4, 4, 51);
    const inner = smooth(0.29, 0.36, r);
    const outer = Math.pow(1 - r, 1.05);
    const ring = Math.exp(-((r - 0.34) * (r - 0.34)) / 0.0015) * 0.5;
    return inner * (outer * (0.3 + 1.1 * n) + ring) * 1.3;
  });
/** Anel fininho de luz curvada pela gravidade em volta do buraco. */
const haloMask = () =>
  pixelMap("halo", 256, 256, (u, v) => {
    const x = u * 2 - 1;
    const y = v * 2 - 1;
    const r = Math.hypot(x, y);
    if (r > 1 || r < 0.66) return 0;
    const th = (Math.atan2(y, x) / TAU + 1) % 1;
    const n = fbm(th * 20, r * 4, 20, 1e4, 3, 57);
    return smooth(0.66, 0.7, r) * Math.pow((1 - r) / 0.34, 2) * (0.4 + 0.8 * n);
  });
const smokeMask = () =>
  pixelMap("smoke", 256, 256, (u, v) => {
    const n = fbm(u * 4, v * 4, 4, 4, 5, 41);
    const cx = u - 0.5;
    const cy = v - 0.5;
    const edge = 1 - smooth(0.36, 0.5, Math.hypot(cx, cy));
    return smooth(0.22, 0.7, n) * edge;
  });

/**
 * Dor de cabeça — Névoa com buraco negro: tudo escuro e suave; no centro, um buraco negro
 * que vai "sugando" a névoa devagar, como se levasse a dor embora. Sem brilhos piscando.
 */
export function fog(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  const cx = w / 2;
  const cy = h * 0.42;
  const m = Math.max(w, h);
  const mn = Math.min(w, h * 0.8);
  const pull = ease(progress);

  // Fundo bem escuro, levemente tingido.
  const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, m * 0.8);
  bg.addColorStop(0, hsla(hue, 18, 8, 1));
  bg.addColorStop(0.5, hsla(hue + 10, 22, 4.5, 1));
  bg.addColorStop(1, hsla(hue + 20, 25, 2, 1));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Céu limpo aparecendo aos poucos, conforme a névoa vai embora (estrelas paradas e fracas).
  const st = memo(`fogst|${w}|${h}`, w, h, (g) => {
    for (let i = 0; i < 170; i++) {
      const b = Math.pow(rand(i + 801), 2.5);
      g.fillStyle = `rgba(220,225,255,${0.15 + 0.5 * b})`;
      g.beginPath();
      g.arc(rand(i + 802) * w, rand(i + 803) * h, 0.4 + b * 0.9, 0, TAU);
      g.fill();
    }
  });
  ctx.globalAlpha = 0.15 + 0.45 * pull;
  ctx.drawImage(st, 0, 0, w, h);
  ctx.globalAlpha = 1;

  // Névoa: camadas de fumaça girando e encolhendo para o centro (espiral lenta, sem fim).
  const smoke = tint("smoke", smokeMask(), hsla(hue + 8, 16, 34, 1));
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 4; i++) {
    const k = (t * 0.022 + i / 4) % 1; // 0 = chegando de longe, 1 = engolida
    const S = m * 1.25 * Math.pow(2.2, 1 - k);
    ctx.save();
    ctx.rotate(i * 1.7 + t * 0.025 + k * 1.4);
    ctx.scale(1, 0.75);
    ctx.globalAlpha = Math.sin(Math.PI * k) * 0.8 * (1 - 0.55 * pull);
    ctx.drawImage(smoke, -S / 2, -S / 2, S, S);
    ctx.restore();
  }
  ctx.restore();
  ctx.globalAlpha = 1;

  const hole = mn * (0.1 + 0.014 * breath) * (1 + 0.25 * pull);

  // Sombra da gravidade: o centro escurece em volta do buraco.
  const shd = ctx.createRadialGradient(cx, cy, hole, cx, cy, hole * 4.5);
  shd.addColorStop(0, "rgba(0,0,0,0.85)");
  shd.addColorStop(0.4, "rgba(0,0,0,0.35)");
  shd.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = shd;
  ctx.fillRect(cx - hole * 4.5, cy - hole * 4.5, hole * 9, hole * 9);

  // Poeira de névoa espiralando para dentro (fraquinha, sem piscar).
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 40; i++) {
    const life = (t * (0.025 + rand(i) * 0.02) + rand(i + 1)) % 1;
    const rr = lerp(mn * (0.45 + rand(i + 2) * 0.25), hole * 1.1, life * life);
    const ang = rand(i + 3) * TAU + life * 5 + t * 0.03;
    light(ctx, glowSprite(hue + 10, 30, 20), cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr * 0.4,
      3 + 4 * (1 - life), 0.22 * Math.sin(life * Math.PI));
  }

  // Disco de acreção (inclinado, girando devagar) — parte de trás.
  const disk = tint("disk", diskMask(), hsla(hue + 20, 40, 68, 1));
  const R = hole / 0.3;
  const tiltA = -0.16;
  const dA = (0.7 + 0.2 * breath) * (1 - 0.2 * pull);
  const drawDisk = (side: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tiltA);
    ctx.beginPath();
    ctx.rect(-m, side > 0 ? 0 : -m, 2 * m, m);
    ctx.clip();
    ctx.scale(1, 0.22);
    ctx.rotate(t * 0.05);
    ctx.globalAlpha = dA;
    ctx.drawImage(disk, -R, -R, R * 2, R * 2);
    ctx.restore();
    ctx.globalAlpha = 1;
  };
  drawDisk(-1);
  // Luz curvada pela gravidade: anel em volta do buraco.
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(tiltA - t * 0.03);
  const hr = hole * 1.55;
  ctx.globalAlpha = (0.55 + 0.15 * breath) * (1 - 0.2 * pull);
  ctx.drawImage(tint("halo", haloMask(), hsla(hue + 20, 35, 66, 1)), -hr, -hr * 0.93, hr * 2, hr * 1.86);
  ctx.restore();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";

  // Horizonte de eventos: preto total com borda macia.
  const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, hole * 1.08);
  core.addColorStop(0, "rgba(0,0,0,1)");
  core.addColorStop(0.9, "rgba(0,0,0,1)");
  core.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(cx, cy, hole * 1.08, 0, TAU);
  ctx.fill();

  // Parte da frente do disco passa por cima do buraco.
  ctx.globalCompositeOperation = "lighter";
  drawDisk(1);
  ctx.globalCompositeOperation = "source-over";

  vignette(f, 0.6);
}

// ===================== Tomar água — Gotas =====================

const waveMask = () =>
  pixelMap("wave", 512, 128, (u, v) => smooth(0.5, 0.74, fbm(u * 12, v * 3, 12, 3, 4, 61)));
const discSprite = () =>
  memo("disc", 128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, "rgba(255,255,255,0.45)");
    gr.addColorStop(0.75, "rgba(255,255,255,0.55)");
    gr.addColorStop(0.9, "rgba(255,255,255,0.8)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
  });

/** Gota d'água transparente: corpo que refrata (escuro no meio), borda clara e brilho. */
function waterDrop(ctx: Ctx, x: number, y: number, r: number, stretch: number, hue: number) {
  const g = ctx.createRadialGradient(x - r * 0.25, y - r * 0.2, 0, x, y, r * 1.1);
  g.addColorStop(0, hsla(hue, 50, 70, 0.35));
  g.addColorStop(0.6, hsla(hue, 40, 30, 0.45));
  g.addColorStop(1, hsla(hue, 50, 85, 0.85));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x, y - r * stretch);
  ctx.bezierCurveTo(x + r * 0.55, y - r * stretch * 0.4, x + r, y - r * 0.1, x + r, y + r * 0.25);
  ctx.arc(x, y + r * 0.25, r, 0, Math.PI);
  ctx.bezierCurveTo(x - r, y - r * 0.1, x - r * 0.55, y - r * stretch * 0.4, x, y - r * stretch);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.95)";
  ctx.beginPath();
  ctx.ellipse(x - r * 0.38, y - r * 0.05, r * 0.2, r * 0.32, 0.3, 0, TAU);
  ctx.fill();
  ctx.fillStyle = hsla(hue + 10, 80, 88, 0.8);
  ctx.beginPath();
  ctx.ellipse(x + r * 0.15, y + r * 0.85, r * 0.45, r * 0.18, 0, 0, TAU);
  ctx.fill();
}

/**
 * Tomar água — Gotas: água limpa e fresca. Gotas transparentes caem numa superfície de água
 * clara, abrindo ondas; no fundo, a luz faz desenhos (cáusticas), como num copo d'água ao sol.
 */
export function drops(f: Frame) {
  const { ctx, w, h, t, breath, hue } = f;
  const mn = Math.min(w, h);
  const cx = w / 2;
  const sy = h * 0.55;
  const cool = hueNear(200, hue); // puxa de leve para o frio da água

  // 1) Fundo claro-escuro fresco, com luz desfocada (como uma janela ao longe).
  const bg = ctx.createLinearGradient(0, 0, 0, sy);
  bg.addColorStop(0, hsla(cool, 35, 7, 1));
  bg.addColorStop(0.55, hsla(cool, 38, 15, 1));
  bg.addColorStop(1, hsla(cool - 5, 40, 26, 1));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, sy + 1);
  const lx = cx + w * 0.06;
  const ly = h * 0.3;
  ctx.globalCompositeOperation = "lighter";
  blit(ctx, soft(cool, 50, 70), lx, ly, mn * (0.62 + 0.14 * breath), mn * (0.62 + 0.14 * breath), 0.3 + 0.18 * breath);
  blit(ctx, soft(cool + 10, 30, 90), lx, ly, mn * 0.13 * (1 + 0.12 * breath), mn * 0.13 * (1 + 0.12 * breath), 0.55 + 0.2 * breath);
  // Bolinhas de luz fora de foco atrás (bokeh com borda, como em lente de verdade).
  const disc = discSprite();
  for (let i = 0; i < 8; i++) {
    const x = rand(i + 150) * w + Math.sin(t * 0.05 + i) * 10;
    const y = h * (0.15 + rand(i + 151) * 0.33) + Math.cos(t * 0.04 + i) * 6;
    const rr = mn * (0.04 + rand(i + 152) * 0.06) * (0.95 + 0.08 * breath);
    blit(ctx, tint("disc", disc, hsla(cool + Math.round((rand(i + 153) - 0.5) * 4) * 10, 55, 72, 1)), x, y, rr, rr, 0.05 + 0.07 * rand(i + 154));
  }
  ctx.globalCompositeOperation = "source-over";

  // 2) Água: perto da linha do fundo reflete mais (clara); perto de nós fica transparente.
  const water = ctx.createLinearGradient(0, sy, 0, h);
  water.addColorStop(0, hsla(cool, 45, 40, 1));
  water.addColorStop(0.15, hsla(cool, 50, 25, 1));
  water.addColorStop(0.55, hsla(cool + 5, 55, 15, 1));
  water.addColorStop(1, hsla(cool + 10, 60, 7, 1));
  ctx.fillStyle = water;
  ctx.fillRect(0, sy, w, h - sy);
  // Linha da superfície ao fundo (borda de luz).
  ctx.fillStyle = hsla(cool, 50, 70, 0.35);
  ctx.fillRect(0, sy - 0.5, w, 1.2);

  ctx.globalCompositeOperation = "lighter";
  // Desenhos de luz no fundo (cáusticas), em perspectiva: água bem limpa.
  const caus = tint("caustW", causticMask(), hsla(cool - 5, 60, 70, 1));
  for (let k = 0; k < 8; k++) {
    const z0 = 0.25 + (k / 8) * 0.75;
    const z1 = 0.25 + ((k + 1) / 8) * 0.75;
    const y0 = sy + (h - sy) * z0 * z0;
    const y1 = sy + (h - sy) * z1 * z1;
    const tw = w * (0.25 + 0.6 * z0);
    hTile(ctx, caus, t * 6 + k * 53, y0, tw, (y1 - y0) * 1.02, (0.07 + 0.14 * z0) * (0.85 + 0.3 * breath), w);
  }
  // Ondinhas da superfície em perspectiva (faixas: finas ao longe, largas perto).
  const wav = tint("wave", waveMask(), hsla(cool, 45, 80, 1));
  for (let k = 0; k < 14; k++) {
    const z0 = k / 14;
    const z1 = (k + 1) / 14;
    const y0 = sy + (h - sy) * z0 * z0;
    const y1 = sy + (h - sy) * z1 * z1;
    const zz = (z0 + z1) / 2;
    hTile(ctx, wav, t * (4 + 14 * zz) + k * 97, y0, w * (0.35 + 1.5 * zz), y1 - y0 + 0.5, (0.17 - 0.1 * zz) * (0.8 + 0.4 * breath), w);
  }
  // Reflexo da luz na água: coluna de brilhos que tremem.
  const glint = soft(cool + 10, 40, 85);
  for (let j = 0; j < 34; j++) {
    const z = j / 34;
    const y = sy + 2 + (h - sy) * Math.pow(z, 1.5) * 0.85;
    const wob = 0.5 + 0.5 * Math.sin(t * (0.8 + rand(j) * 0.8) + j * 2.3);
    const wd = w * (0.03 + 0.18 * z) * (0.4 + 0.9 * wob);
    const x = lx + Math.sin(j * 1.7 + t * 0.7) * w * 0.01 * (1 + 3 * z);
    blit(ctx, glint, x, y, wd / 2, 2.5 + 5 * z, (0.8 - 0.62 * z) * (0.65 + 0.45 * breath));
  }
  ctx.globalCompositeOperation = "source-over";

  // 3) Gotas: caem, tocam a água, sobe um "pulinho", gotículas espirram e abrem ondas.
  const every = 2.2;
  const fall = 0.9;
  const newest = Math.floor(t / every);
  for (let n = Math.max(0, newest - 3); n <= newest; n++) {
    const age = t - n * every;
    const x = cx + (rand(n) - 0.5) * w * 0.6;
    const p = 0.08 + rand(n + 30) * 0.3; // profundidade na água (0 = longe)
    const y = sy + (h - sy) * p;
    const sc = 0.55 + 1.4 * p;
    if (age < fall) {
      const k = age / fall;
      const dy = lerp(h * 0.13, y, k * k);
      const sl = ctx.createLinearGradient(x, dy - 30 * sc * k, x, dy);
      sl.addColorStop(0, hsla(cool, 50, 85, 0));
      sl.addColorStop(1, hsla(cool, 50, 85, 0.3));
      ctx.strokeStyle = sl;
      ctx.lineWidth = 2 * sc;
      ctx.beginPath();
      ctx.moveTo(x, dy - 30 * sc * k);
      ctx.lineTo(x, dy);
      ctx.stroke();
      waterDrop(ctx, x, dy, 5 * sc, 1.6 + 0.8 * k, cool);
      continue;
    }
    const a = age - fall;
    const fade = Math.max(0, 1 - a / 6.5);
    // Ondas: crista clara (reflete o céu, mais clara do lado de lá) + vale escuro.
    const flat = 0.16 + 0.2 * p;
    for (let ri = 0; ri < 4; ri++) {
      const rr = (a - ri * 0.3) * 40 * sc * (0.85 + 0.3 * breath);
      if (rr <= 1) continue;
      const fa = fade * (1 - ri * 0.2);
      const ry = rr * flat;
      ctx.strokeStyle = `rgba(0,0,0,${0.3 * fa})`;
      ctx.lineWidth = 2.2 * sc;
      ctx.beginPath();
      ctx.ellipse(x, y + 1.2 * sc, rr * 1.04, ry * 1.04, 0, 0, TAU);
      ctx.stroke();
      const cg = ctx.createLinearGradient(0, y - ry, 0, y + ry);
      cg.addColorStop(0, hsla(cool, 55, 88, 0.6 * fa));
      cg.addColorStop(1, hsla(cool, 55, 80, 0.15 * fa));
      ctx.strokeStyle = cg;
      ctx.lineWidth = 1.3 * sc;
      ctx.beginPath();
      ctx.ellipse(x, y, rr, ry, 0, 0, TAU);
      ctx.stroke();
    }
    // Clarão suave no toque.
    ctx.globalCompositeOperation = "lighter";
    light(ctx, glowSprite(cool + 10, 70, 60), x, y, 16 * sc, Math.max(0, 0.5 - a * 0.7));
    ctx.globalCompositeOperation = "source-over";
    // Coluna que sobe e devolve uma gotinha (jato de Worthington).
    if (a < 0.9) {
      const jk = a / 0.55;
      if (jk < 1) {
        const jh = Math.sin(jk * Math.PI) * 24 * sc;
        const jg = ctx.createLinearGradient(x, y, x, y - jh);
        jg.addColorStop(0, hsla(cool, 50, 80, 0.5));
        jg.addColorStop(1, hsla(cool, 50, 92, 0.85));
        ctx.strokeStyle = jg;
        ctx.lineCap = "round";
        ctx.lineWidth = 2.6 * sc;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y - jh);
        ctx.stroke();
        ctx.lineCap = "butt";
      }
      const dt = a - 0.25;
      if (dt > 0) {
        const dyy = y - (60 * sc * dt - 160 * sc * dt * dt) - 6 * sc;
        if (dyy < y) waterDrop(ctx, x, dyy, 2 * sc, 1.2, cool);
      }
    }
    // Coroa de gotículas espirrando.
    if (a < 0.5) {
      ctx.fillStyle = hsla(cool, 50, 90, 0.8 * (1 - a / 0.5));
      for (let i = 0; i < 9; i++) {
        const ang = (i / 9) * TAU + rand(n + i);
        const sp = (22 + 14 * rand(n + i + 9)) * sc;
        const px = x + Math.cos(ang) * sp * a;
        const py = y + Math.sin(ang) * sp * a * flat - (55 * sc * a - 200 * sc * a * a);
        ctx.beginPath();
        ctx.arc(px, py, 1.1 * sc, 0, TAU);
        ctx.fill();
      }
    }
  }
  vignette(f, 0.35);
}

// ===================== Descansar a vista — Horizonte =====================

const HZ: Ridge[] = [
  { base: 0.6, amp: 0.13, seed: 31, freq: 1.6, sharp: 0.7 },
  { base: 0.625, amp: 0.1, seed: 37, freq: 2.2, sharp: 0.6 },
  { base: 0.65, amp: 0.075, seed: 41, freq: 2.6, sharp: 0.5 },
  { base: 0.67, amp: 0.05, seed: 43, freq: 3, sharp: 0.4 },
  { base: 0.69, amp: 0.035, seed: 47, freq: 3.4, sharp: 0.3 },
  { base: 0.705, amp: 0.02, seed: 53, freq: 4, sharp: 0.2 },
];
const HZ_HAZE = [0.82, 0.68, 0.54, 0.4, 0.27, 0.14];
const HZ_WATER = 0.71;

/** Paisagem parada (céu, nuvens, serras, lago com reflexo), pintada uma vez por tamanho/cor. */
function horizonStatic(w: number, h: number, hue: number, s: number) {
  return memo(`hz|${w}|${h}|${hue}|${s}`, w * s, h * s, (g, W, H, c) => {
    g.scale(s, s);
    const wy = h * HZ_WATER;
    const sk = g.createLinearGradient(0, 0, 0, wy);
    sk.addColorStop(0, hsla(hue + 25, 22, 8, 1));
    sk.addColorStop(0.4, hsla(hue + 15, 20, 14, 1));
    sk.addColorStop(0.78, hsla(hue, 22, 23, 1));
    sk.addColorStop(1, hsla(hue - 10, 26, 29, 1));
    g.fillStyle = sk;
    g.fillRect(0, 0, w, h);
    // Brilho do fim de tarde atrás das serras (bem suave).
    g.globalAlpha = 0.35;
    const sg = soft(hue - 15, 40, 45);
    g.drawImage(sg, w * 0.62 - w, h * 0.6 - h * 0.25, w * 2, h * 0.5);
    g.globalAlpha = 1;
    // Nuvens altas, leves e de baixo contraste.
    const strat = stratusMask();
    const lit = tint("hzLit", stratusUnder(), hsla(hue - 5, 25, 36, 1));
    const body = tint("hzBody", strat, hsla(hue + 15, 18, 20, 1));
    for (const [by, bh, al, sh] of [[0.17, 0.14, 0.38, 0], [0.31, 0.1, 0.34, 160], [0.43, 0.06, 0.3, 330]] as const) {
      hTile(g, body, sh, h * by, w * 1.4, h * bh, al, w);
      hTile(g, lit, sh, h * by, w * 1.4, h * bh, al * 0.8, w);
    }
    // Serras em camadas: quanto mais longe, mais somem no ar.
    const dark = [hue + 5, 20, 8];
    const haze = [hue - 8, 22, 30];
    const mist = mistMask();
    HZ.forEach((R, i) => {
      const k = HZ_HAZE[i];
      const c0 = lerp(dark[0], haze[0], k);
      const c1 = lerp(dark[1], haze[1], k);
      const c2 = lerp(dark[2], haze[2], k);
      const gr = g.createLinearGradient(0, h * (R.base - R.amp), 0, h * R.base + h * 0.02);
      gr.addColorStop(0, hsla(c0, c1, c2 + 2, 1));
      gr.addColorStop(1, hsla(c0, c1, lerp(c2, haze[2], 0.38), 1));
      g.fillStyle = gr;
      g.fill(rangePath(w, h, R));
      if (i === 4) g.fill(forestPath(w, h, R, 60, 0.008, 0.02, 300));
      if (i === 5) g.fill(forestPath(w, h, R, 46, 0.012, 0.028, 400));
      if (i < 5) hTile(g, tint("hzMist", mist, hsla(haze[0], 20, 38, 1)), i * 137, h * R.base - h * 0.025, w * 1.5, h * 0.05, 0.35, w);
    });
    // Lago: espelho (um pouco desfocado) do que está acima da linha d'água.
    const tmp = newCanvas(W, H);
    const tg = tmp.getContext("2d")!;
    if (typeof tg.filter === "string") tg.filter = `blur(${1.2 * s}px)`;
    tg.drawImage(c, 0, 0);
    g.save();
    g.setTransform(1, 0, 0, -1, 0, 2 * wy * s);
    const srcY = (2 * wy - h) * s;
    g.drawImage(tmp, 0, srcY, W, (h - wy) * s, 0, srcY, W, (h - wy) * s);
    g.restore();
    const wg = g.createLinearGradient(0, wy, 0, h);
    wg.addColorStop(0, hsla(hue, 22, 14, 0.25));
    wg.addColorStop(0.45, hsla(hue, 25, 8, 0.55));
    wg.addColorStop(1, hsla(hue, 30, 4, 0.85));
    g.fillStyle = wg;
    g.fillRect(0, wy, w, h - wy);
    g.fillStyle = hsla(hue, 20, 6, 0.8);
    g.fillRect(0, wy - 0.8, w, 1.6);
    g.fillStyle = hsla(hue - 5, 25, 38, 0.25);
    g.fillRect(0, wy + 1, w, 1);
  });
}

/**
 * Descansar a vista — Horizonte: uma paisagem distante e calma, de baixo contraste (serras
 * sumindo na névoa e um lago), e uma luz lenta em "8" para os olhos seguirem sem esforço.
 */
export function horizon(f: Frame) {
  const { ctx, w, h, t, breath, hue } = f;
  const s = pxScale(ctx);
  const st = horizonStatic(w, h, hue, s);
  const wy = h * HZ_WATER;
  ctx.drawImage(st, 0, 0, w, h);

  // Água viva: o reflexo ondula de leve, em faixas (mais forte perto de nós).
  for (let y = wy + 1; y < h; ) {
    const z = (y - wy) / (h - wy);
    const hh = 3 + 10 * z;
    const dx = Math.sin(y * 0.09 - t * 1.1) * (0.5 + 3 * z) + Math.sin(y * 0.031 + t * 0.6) * (1 + 2 * z);
    ctx.drawImage(st, 0, y * s, w * s, hh * s, dx - 4, y, w + 8, hh + 0.5);
    y += hh;
  }

  ctx.globalCompositeOperation = "lighter";
  // Céu respira: a luz atrás das serras acende de leve ao inspirar.
  blit(ctx, soft(hue - 15, 40, 45), w * 0.62, h * 0.6, w * 0.9, h * 0.22, 0.04 + 0.07 * breath);
  // Linhas de brilho na água, deslizando devagar.
  const glint = soft(hue, 25, 60);
  for (let i = 0; i < 14; i++) {
    const z = Math.pow(rand(i + 500), 1.4);
    const y = wy + 3 + (h - wy) * z * 0.9;
    const x = ((rand(i + 501) * w + t * (3 + 6 * z)) % (w + 80)) - 40;
    blit(ctx, glint, x, y, 18 + 40 * z, 0.8 + 1.5 * z, 0.06 + 0.05 * breath);
  }
  ctx.globalCompositeOperation = "source-over";
  // Névoa baixa passando entre as serras (paralaxe: a de perto anda mais).
  const mist = tint("hzMist2", mistMask(), hsla(hue - 5, 18, 40, 1));
  hTile(ctx, mist, t * 3, h * 0.585 - breath * h * 0.004, w * 1.7, h * 0.07, 0.16 + 0.08 * breath, w);
  hTile(ctx, mist, t * 6 + 300, h * 0.655 - breath * h * 0.004, w * 1.4, h * 0.06, 0.18 + 0.08 * breath, w);

  // Ponto guia: um "8" deitado, bem devagar, que cresce ao inspirar.
  const cx = w / 2;
  const cy = h * 0.4;
  const ax = Math.min(w * 0.36, h * 0.4);
  const ay = ax * 0.35;
  const u = t * 0.32;
  const x = cx + Math.sin(u) * ax;
  const y = cy + Math.sin(2 * u) * ay;
  ctx.globalCompositeOperation = "lighter";
  for (let i = 1; i <= 14; i++) {
    const uu = u - i * 0.04;
    light(ctx, glowSprite(hue + 10, 60, 50), cx + Math.sin(uu) * ax, cy + Math.sin(2 * uu) * ay, 6, (1 - i / 14) * 0.22);
  }
  blit(ctx, soft(hue + 10, 55, 55), x, y, 40 + 14 * breath, 40 + 14 * breath, 0.35 + 0.15 * breath);
  light(ctx, glowSprite(hue + 10, 80, 40), x, y, 7, 0.9);
  ctx.globalCompositeOperation = "source-over";
  vignette(f, 0.45);
}

// ===================== Sono — Noite =====================

function hslToRgb(hh: number, ss: number, ll: number): [number, number, number] {
  const s = ss / 100;
  const l = ll / 100;
  const k = (n: number) => (n + hh / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const fn = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [fn(0) * 255, fn(8) * 255, fn(4) * 255];
}

/** Lua crescente "de verdade": esfera iluminada de lado, mares e crateras, luz cinzenta no lado escuro. */
function moonSprite(hue: number) {
  const key = Math.round(hue / 8) * 8;
  return memo(`moon|${key}`, 256, 256, (g, W, H) => {
    const img = g.createImageData(W, H);
    const d = img.data;
    const [tr, tg, tb] = hslToRgb(key, 22, 88);
    let Lx = -0.8;
    let Ly = 0.38;
    let Lz = -0.45;
    const ln = Math.hypot(Lx, Ly, Lz);
    Lx /= ln;
    Ly /= ln;
    Lz /= ln;
    const craters: [number, number, number][] = [];
    for (let i = 0; i < 16; i++) craters.push([rand(i + 950) * 1.6 - 0.8, rand(i + 960) * 1.6 - 0.8, 0.04 + rand(i + 970) * 0.11]);
    const R = 120;
    for (let py = 0; py < H; py++) {
      for (let px = 0; px < W; px++) {
        const x = (px - 128) / R;
        const y = (py - 128) / R;
        const rr = x * x + y * y;
        const i = (py * W + px) * 4;
        const edge = clamp01((1 - Math.sqrt(rr)) * R);
        if (edge <= 0) continue;
        const z = Math.sqrt(Math.max(0, 1 - rr));
        let alb = 0.8 + 0.2 * fbm(px / 32, py / 32, 8, 8, 4, 91);
        alb -= 0.28 * smooth(0.5, 0.62, fbm(px / 80, py / 80, 4, 4, 3, 93)); // mares escuros
        for (const [ccx, ccy, cr] of craters) {
          const dd = Math.hypot(x - ccx, y - ccy) / cr;
          if (dd < 1.25) alb += dd < 1 ? -0.1 * (1 - dd * dd) : 0.12 * (1.25 - dd) * 4 * (dd - 1);
        }
        const dot = x * Lx + y * Ly + z * Lz;
        const lit = smooth(-0.06, 0.22, dot) * (0.55 + 0.45 * Math.sqrt(Math.max(0, dot))) * (0.7 + 0.3 * z);
        const b = alb * lit + 0.03 * alb;
        d[i] = tr * b;
        d[i + 1] = tg * b;
        d[i + 2] = tb * b;
        d[i + 3] = edge * (0.88 + 0.12 * smooth(-0.1, 0.2, dot)) * 255;
      }
    }
    g.putImageData(img, 0, 0);
  });
}

/** Céu noturno parado: degradê, Via Láctea e centenas de estrelas (pintado uma vez). */
function nightSky(w: number, h: number, hue: number, s: number) {
  return memo(`nsky|${w}|${h}|${hue}|${s}`, w * s, h * s, (g) => {
    g.scale(s, s);
    const sg = g.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, hsla(hue + 15, 50, 3, 1));
    sg.addColorStop(0.5, hsla(hue + 5, 45, 7, 1));
    sg.addColorStop(0.85, hsla(hue, 40, 12, 1));
    sg.addColorStop(1, hsla(hue - 10, 35, 9, 1));
    g.fillStyle = sg;
    g.fillRect(0, 0, w, h);
    // Via Láctea: faixa de poeira de estrelas com "rios" escuros no meio.
    const mw = pixelMap("mw", 512, 192, (u, v) => {
      const dv = (v - 0.5) / 0.5;
      const band = Math.exp(-dv * dv * 4);
      const n = fbm(u * 8, v * 3, 8, 3, 5, 71);
      const lane = smooth(0.5, 0.68, fbm(u * 14, v * 4, 14, 4, 4, 73)) * Math.exp(-dv * dv * 25);
      return band * Math.sin(Math.PI * u) * (0.2 + 2.4 * n * n) * (1 - 0.8 * lane);
    });
    const ang = -1.05;
    const Lm = Math.hypot(w, h) * 1.1;
    const ox = w * 0.42;
    const oy = h * 0.42;
    g.save();
    g.translate(ox, oy);
    g.rotate(ang);
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = 0.45;
    g.drawImage(tint("mw", mw, hsla(hue + 25, 30, 72, 1)), -Lm / 2, -h * 0.17, Lm, h * 0.34);
    g.restore();
    // Estrelas: muitas fraquinhas, poucas fortes; cores de verdade (azuladas, brancas, amareladas).
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    for (let i = 0; i < 950; i++) {
      let x: number;
      let y: number;
      if (i < 500) {
        x = rand(i * 3 + 1) * w;
        y = rand(i * 3 + 2) * h * 0.9;
      } else {
        const along = (rand(i * 3 + 1) - 0.5) * Lm;
        const across = (rand(i * 3 + 2) - 0.5) * rand(i * 3 + 5) * h * 0.24;
        x = ox + ca * along - sa * across;
        y = oy + sa * along + ca * across;
      }
      const b = Math.pow(rand(i * 3 + 3), 3.2);
      const tk = rand(i * 7 + 4);
      const sh = tk < 0.25 ? 35 : tk < 0.65 ? 215 : hue + 20;
      g.globalCompositeOperation = "source-over";
      g.fillStyle = hsla(sh, tk < 0.65 ? 55 : 30, 88, 0.15 + 0.7 * b);
      g.beginPath();
      g.arc(x, y, 0.35 + b * 1.1, 0, TAU);
      g.fill();
      if (b > 0.55) {
        g.globalCompositeOperation = "lighter";
        g.globalAlpha = 0.45 * b;
        const rr = 3 + 7 * b;
        g.drawImage(glowSprite(sh, 75, 70), x - rr, y - rr, rr * 2, rr * 2);
        g.globalAlpha = 1;
      }
    }
    g.globalCompositeOperation = "source-over";
  });
}

/** Estrelas que acendem e apagam bem devagar (ciclos de 7 a 16s); algumas com brilho em cruz. */
function slowStars(f: Frame) {
  const { ctx, w, h, t, hue } = f;
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 36; i++) {
    const period = 7 + rand(i + 40) * 9;
    const wave = 0.5 + 0.5 * Math.sin((t / period) * TAU + rand(i + 41) * TAU);
    const glow = wave * wave * wave;
    const x = rand(i + 100) * w;
    const y = rand(i + 200) * h * 0.72;
    const big = i % 7 === 0;
    const r = (big ? 3 : 1.4 + rand(i + 300) * 1.4) * (0.8 + 0.5 * glow);
    light(ctx, glowSprite(hue + 30, 80, 30), x, y, r, 0.1 + 0.65 * glow);
    if (big && glow > 0.25) {
      const len = 5 + 12 * glow;
      const sg = ctx.createLinearGradient(x - len, 0, x + len, 0);
      sg.addColorStop(0, "rgba(255,255,255,0)");
      sg.addColorStop(0.5, hsla(hue + 30, 60, 92, 0.45 * glow));
      sg.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = sg;
      ctx.fillRect(x - len, y - 0.5, len * 2, 1);
      const vg = ctx.createLinearGradient(0, y - len, 0, y + len);
      vg.addColorStop(0, "rgba(255,255,255,0)");
      vg.addColorStop(0.5, hsla(hue + 30, 60, 92, 0.45 * glow));
      vg.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = vg;
      ctx.fillRect(x - 0.5, y - len, 1, len * 2);
      light(ctx, glowSprite(hue + 30, 80, 30), x, y, 9 + 9 * glow, 0.3 * glow);
    }
  }
  ctx.globalCompositeOperation = "source-over";
}

const NIGHT_FAR: Ridge = { base: 0.83, amp: 0.07, seed: 71, freq: 1.8, sharp: 0.5 };
const NIGHT_NEAR: Ridge = { base: 0.91, amp: 0.045, seed: 79, freq: 1.4, sharp: 0.2 };
const puffMask = () =>
  pixelMap("puff", 384, 160, (u, v) => {
    const env = Math.pow(Math.sin(Math.PI * u), 0.7) * Math.pow(Math.sin(Math.PI * v), 1.1);
    const n = fbm(u * 5, v * 3, 5, 3, 6, 81);
    return smooth(0.28, 0.6, n * env * 1.55);
  });

/** Sono — Noite: lua crescente, Via Láctea, nuvens passando e a tela escurecendo aos poucos. */
export function night(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  const s = pxScale(ctx);
  ctx.drawImage(nightSky(w, h, hue, s), 0, 0, w, h);
  slowStars(f);

  // Lua com halo largo (respira junto) e brilho perto do disco.
  const mx = w * 0.66;
  const my = h * 0.24;
  const mr = Math.min(w, h) * 0.1;
  ctx.globalCompositeOperation = "lighter";
  blit(ctx, soft(hue + 10, 35, 60), mx, my, mr * (6 + 1.4 * breath), mr * (6 + 1.4 * breath), 0.32 + 0.14 * breath);
  blit(ctx, soft(hue + 10, 25, 80), mx, my, mr * 2.2, mr * 2.2, 0.25 + 0.1 * breath);
  ctx.globalCompositeOperation = "source-over";
  ctx.drawImage(moonSprite(hue), mx - mr * 1.067, my - mr * 1.067, mr * 2.133, mr * 2.133);

  // Nuvens volumosas: corpo escuro e borda de cima prateada pela lua (mais forte perto dela).
  const puff = puffMask();
  const body = tint("nBody", puff, hsla(hue + 5, 22, 12, 1));
  const lit = tint("nLit", puff, hsla(hue + 10, 22, 52, 1));
  for (let i = 0; i < 4; i++) {
    const depth = 0.5 + rand(i + 61) * 0.5;
    const cw = w * (0.8 + rand(i + 1) * 0.5) * depth;
    const chh = cw * 0.38;
    const x = ((rand(i + 2) * (w + cw) + t * (3 + 6 * depth)) % (w + cw)) - cw;
    const y = h * (0.14 + rand(i + 3) * 0.42);
    const near = 1 - clamp01(Math.hypot(x + cw / 2 - mx, y + chh / 2 - my) / (w * 0.7));
    blit(ctx, lit, x + cw / 2, y + chh / 2, cw / 2, chh / 2, 0.25 + 0.6 * near);
    blit(ctx, body, x + cw / 2, y + chh / 2 + chh * 0.05, cw / 2, chh / 2, 0.82);
  }

  // Chão: serra distante com névoa e mata de pinheiros em silhueta.
  const far = ctx.createLinearGradient(0, h * (NIGHT_FAR.base - NIGHT_FAR.amp), 0, h * NIGHT_FAR.base);
  far.addColorStop(0, hsla(hue, 28, 9, 1));
  far.addColorStop(1, hsla(hue, 28, 12, 1));
  ctx.fillStyle = far;
  ctx.fill(rangePath(w, h, NIGHT_FAR));
  ctx.fill(forestPath(w, h, NIGHT_FAR, 70, 0.008, 0.018, 600));
  hTile(ctx, tint("nMist", mistMask(), hsla(hue, 25, 26, 1)), t * 2, h * (NIGHT_FAR.base - 0.02), w * 1.6, h * 0.06,
    0.3 + 0.1 * breath, w);
  ctx.fillStyle = hsla(hue, 35, 3, 1);
  ctx.fill(rangePath(w, h, NIGHT_NEAR));
  ctx.fill(forestPath(w, h, NIGHT_NEAR, 26, 0.03, 0.075, 700));

  // A tela vai escurecendo, convidando ao sono.
  ctx.fillStyle = `rgba(0,0,0,${0.5 * ease(progress)})`;
  ctx.fillRect(0, 0, w, h);
  vignette(f, 0.5);
}
