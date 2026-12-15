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

export const smooth = (a: number, b: number, x: number) => {
  const k = clamp01((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
/** Leva o matiz `to` para perto de `from` (caminho curto na roda de cores). */
export const hueNear = (from: number, to: number) => from + ((((to - from) % 360) + 540) % 360) - 180;

export function newCanvas(w: number, h: number) {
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
export function lattice() {
  if (!lat) {
    lat = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) lat[i] = rand(i * 0.618 + 0.5);
  }
  return lat;
}
export function vnoise(T: Float32Array, x: number, y: number, px: number, py: number, s: number) {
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
export function fbm(x: number, y: number, px: number, py: number, oct: number, seed: number) {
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
export function soft(hue: number, sat: number, l: number) {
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
export interface Ridge {
  base: number;
  amp: number;
  seed: number;
  freq: number;
  sharp: number;
}
export function ridgeH(u: number, r: Ridge) {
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
export function pine(p: Path2D, x: number, y: number, th: number) {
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
export const stratusMask = () => pixelMap("stratus", 512, 128, stratus);
/** Só a parte de baixo das nuvens (onde a luz do sol nascente bate). */
const stratusUnder = () =>
  pixelMap("stratusU2", 512, 128, (u, v) =>
    stratus(u, v) * (0.25 + 0.75 * smooth(0.35, 0.85, v)) * (1 - 0.6 * Math.min(1, stratus(u, v + 0.06) * 1.5)));
export const mistMask = () =>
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

/**
 * Bom dia — Nascer do sol: o sol nasce devagar atrás das montanhas e fica baixo; o céu passa da
 * madrugada a tons pastel (pêssego, rosa, lilás, dourado claro). Luz suave, sem nada estourado.
 */
export function sunrise(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  const r = ease(progress * 1.1) * 0.85;
  const mn = Math.min(w, h);
  const sunX = w * 0.5;
  const sunY = lerp(h * 0.66, h * 0.47, r);
  const sr = mn * 0.055;
  const hH = hueNear(300, hue); // matiz escolhido, alcançado pelo lado rosa (nunca pelo verde)
  const pink = hueNear(280, hue - 25);

  // 1) Céu em várias faixas (da noite azul ao horizonte dourado).
  const g = ctx.createLinearGradient(0, 0, 0, h * 0.78);
  const peach = hueNear(hH, 28);
  g.addColorStop(0, hsla(lerp(238, 226, r), 34, lerp(4, 11, r), 1));
  g.addColorStop(0.28, hsla(lerp(252, 240, r), 26, lerp(8, 19, r), 1));
  g.addColorStop(0.52, hsla(lerp(275, lerp(pink, 270, 0.4), r), lerp(24, 30, r), lerp(13, 34, r), 1));
  g.addColorStop(0.74, hsla(lerp(lerp(300, hH, 0.6), lerp(hH, peach, 0.35), r), lerp(32, 42, r), lerp(22, 47, r), 1));
  g.addColorStop(1, hsla(lerp(hH + 8, lerp(hH, peach, 0.7), r), lerp(40, 50, r), lerp(32, 58, r), 1));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Clarão do horizonte (a luz chega antes do sol).
  ctx.globalCompositeOperation = "lighter";
  blit(ctx, soft(hH + 10, 45, 50), sunX, Math.max(sunY, h * 0.6), w * 1.05 * (1 + 0.04 * breath), h * 0.2 * (1 + 0.06 * breath),
    (0.1 + 0.05 * breath) * (0.55 + 0.45 * r));
  ctx.globalCompositeOperation = "source-over";
  stars({ ...f, hue: 210 }, 60, h * 0.5, 0.7 * (1 - r) * (1 - r));

  // 2) Nuvens finas, iluminadas por baixo pelo sol (borda inferior dourada).
  const strat = stratusMask();
  const under = stratusUnder();
  const cloudBody = hsla(lerp(262, hueNear(262, hue + 330), r), 20, lerp(11, 30, r), 1);
  const cloudLit = hsla(lerp(hueNear(hH, pink + 10), lerp(hH, peach, 0.5) + 8, r), 50, lerp(42, 64, r), 1);
  const bands: [number, number, number, number][] = [[0.13, 0.15, 1.5, 3], [0.27, 0.1, 1.25, 5], [0.4, 0.065, 1.05, 8]];
  for (const [by, bh, tw, sp] of bands) {
    const y = h * by;
    const hh = h * bh;
    const shift = t * sp + by * 997;
    hTile(ctx, tintNow(strat, cloudBody), shift, y, w * tw, hh, 0.8, w);
    hTile(ctx, tintNow(under, cloudLit), shift, y, w * tw, hh, (0.2 + 0.4 * r) * (0.85 + 0.15 * breath) * (by > 0.2 ? 1 : 0.7), w);
  }

  // 3) Feixes de luz saindo do sol (giram bem devagar; acendem ao inspirar).
  ctx.globalCompositeOperation = "lighter";
  ctx.save();
  ctx.translate(sunX, sunY);
  ctx.rotate(t * 0.012);
  const L = Math.max(w, h) * 1.05;
  ctx.globalAlpha = (0.035 + 0.035 * breath) * (0.45 + 0.55 * r);
  ctx.drawImage(tint("rays", raysMask(), hsla(hH + 12, 60, 72, 1)), -L, -L, L * 2, L * 2);
  ctx.restore();
  ctx.globalAlpha = 1;

  // 4) Sol: coroa larga, halo e disco com borda mais quente (como na foto).
  const sunHue = hH + lerp(-6, 14, r);
  blit(ctx, soft(sunHue + 5, 55, 55), sunX, sunY, sr * (11 + 1.5 * breath), sr * (11 + 1.5 * breath), (0.12 + 0.05 * breath) * (0.6 + 0.4 * r));
  blit(ctx, soft(sunHue + 10, 60, 62), sunX, sunY, sr * (3.4 + 0.5 * breath), sr * (3.4 + 0.5 * breath), 0.3 + 0.08 * breath);
  ctx.globalCompositeOperation = "source-over";
  const sR = sr * (1 + 0.04 * breath);
  const dg = ctx.createRadialGradient(sunX - sR * 0.12, sunY - sR * 0.12, 0, sunX, sunY, sR);
  dg.addColorStop(0, hsla(sunHue + 22, 75, 84, 1));
  dg.addColorStop(0.7, hsla(sunHue + 14, 70, lerp(70, 77, r), 1));
  dg.addColorStop(1, hsla(sunHue + 4, 60, lerp(58, 66, r), 0.9));
  ctx.fillStyle = dg;
  ctx.beginPath();
  ctx.arc(sunX, sunY, sR, 0, TAU);
  ctx.fill();
  // Risco horizontal de lente.
  ctx.globalCompositeOperation = "lighter";
  blit(ctx, soft(sunHue + 15, 50, 66), sunX, sunY, sr * 7, sr * 0.18, 0.06 + 0.04 * breath);
  ctx.globalCompositeOperation = "source-over";

  // 5) Montanhas em camadas: as de longe somem no ar (mais claras e da cor do céu).
  const haze = [lerp(292, lerp(hH, 275, 0.3), r), lerp(24, 30, r), lerp(20, 42, r)];
  const dark = [lerp(255, hueNear(255, hue + 320), r * 0.7), lerp(20, 24, r), lerp(4, 9, r)];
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
      const a = (0.3 - i * 0.06) * (0.8 + 0.2 * breath) * (1 - 0.35 * r);
      const lg = ctx.createLinearGradient(sunX - w * 0.6, 0, sunX + w * 0.6, 0);
      lg.addColorStop(0, hsla(sunHue + 15, 60, 74, 0));
      lg.addColorStop(0.5, hsla(sunHue + 15, 60, 74, a));
      lg.addColorStop(1, hsla(sunHue + 15, 60, 74, 0));
      ctx.strokeStyle = lg;
      ctx.lineWidth = 1.4;
      ctx.stroke(path);
      // Névoa da manhã deitada no vale, deslizando (as de perto mais rápido = paralaxe).
      hTile(ctx, tintNow(mist, hsla(haze[0], haze[1] * 0.8, Math.min(70, haze[2] + 8), 1)),
        t * (2 + i * 2) + i * 211, h * R.base - h * 0.045 - breath * h * 0.003, w * 1.7, h * 0.09, (0.55 - i * 0.08) * (0.85 + 0.15 * breath), w);
    }
  });

  // 6) A luz do sol "vaza" um pouco por cima das cristas.
  ctx.globalCompositeOperation = "lighter";
  blit(ctx, soft(sunHue + 10, 55, 60), sunX, Math.min(sunY, h * 0.56), sr * 5, sr * 3.2, 0.07 + 0.04 * breath);
  ctx.globalCompositeOperation = "source-over";
  vignette(f, 0.42);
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

// ===================== Dor de cabeça — Campo de lavanda ao anoitecer =====================

// Geometria do campo (unidades do "mundo": altura dos olhos = 1). Fileiras paralelas ao olhar,
// fugindo para um ponto no horizonte; cada pé de lavanda é uma moita com dezenas de espigas.
const LAV_HZ = 0.5; // linha do horizonte (fração da altura)
const LAV_VPX = 0.5; // ponto de fuga (fração da largura)
const LAV_ROW = 0.62; // distância entre fileiras
const LAV_STEP = 0.3; // distância entre pés na fileira
const LAV_SW = 0.52; // largura do desenho de um pé
const LAV_SH = 0.4; // altura do desenho de um pé (com espigas)
const LAV_NEAR = 3.6; // até esta distância os pés balançam (desenhados a cada quadro)
const LAV_FAR = 26; // daí até o horizonte as fileiras viram faixas
const LAV_VARS = 5; // variações de pé
const SPR_W = 320;
const SPR_H = 250;

/** Matiz da flor: lavanda de verdade, só puxado de leve pela cor escolhida. */
const lavHue = (hue: number) => 272 + 0.15 * (hueNear(272, hue) - 272);

/**
 * Um pé de lavanda (base no meio de baixo): folhagem cinza-esverdeada escura, hastes em leque
 * e espigas feitas de "andares" de botõezinhos, mais cheios na ponta. `blur` = fora de foco.
 */
function lavPlant(hue: number, v: number, blur: boolean) {
  return memo(`lavp|${hue}|${v}|${blur ? 1 : 0}`, SPR_W, SPR_H, (g, W, H) => {
    const tmp = blur ? newCanvas(W, H) : null;
    const c = tmp ? tmp.getContext("2d")! : g;
    const fh = lavHue(hue);
    const sd = 1000 + v * 997;
    // Moita: corpo arredondado de folhinhas cinza-esverdeadas (escuro, quase silhueta).
    c.lineCap = "round";
    const mound = c.createRadialGradient(W / 2, H * 0.98, 0, W / 2, H * 0.98, W * 0.42);
    mound.addColorStop(0, hsla(105, 9, 7, 1));
    mound.addColorStop(0.8, hsla(110, 10, 11, 0.9));
    mound.addColorStop(1, hsla(110, 10, 11, 0));
    c.fillStyle = mound;
    c.beginPath();
    c.ellipse(W / 2, H, W * 0.4, H * 0.42, 0, Math.PI, TAU);
    c.fill();
    for (let i = 0; i < 160; i++) {
      const a = (rand(sd + i) - 0.5) * 2;
      const bx = W / 2 + a * W * 0.36;
      const top = H - H * 0.36 * Math.sqrt(Math.max(0, 1 - a * a));
      const by = lerp(H, top, Math.sqrt(rand(sd + i + 300)));
      const ang = a * 0.9 + (rand(sd + i + 600) - 0.5) * 1.2;
      const len = H * (0.05 + 0.08 * rand(sd + i + 700));
      c.strokeStyle = hsla(95 + rand(sd + i + 900) * 35, 10, 9 + 9 * rand(sd + i + 1200), 1);
      c.lineWidth = 1.2 + rand(sd + i + 1500) * 1.2;
      c.beginPath();
      c.moveTo(bx, by);
      c.lineTo(bx + Math.sin(ang) * len, by - Math.cos(ang) * len);
      c.stroke();
    }
    // Hastes com espigas, das de trás (mais escuras) para as da frente.
    const n = 150;
    const ids: number[] = [];
    for (let i = 0; i < n; i++) ids.push(i);
    ids.sort((a, b) => rand(sd + a + 2000) - rand(sd + b + 2000));
    for (const i of ids) {
      const d = rand(sd + i + 2000); // 0 = fundo da moita, 1 = frente
      const a = rand(sd + i + 2100) * 2 - 1;
      const bx = W / 2 + a * W * 0.26 + (rand(sd + i + 2200) - 0.5) * W * 0.1;
      const by = H - H * 0.2 * Math.sqrt(Math.max(0, 1 - a * a)) * rand(sd + i + 2250);
      const tx = W / 2 + a * W * 0.45 * (0.8 + 0.2 * rand(sd + i + 2300)) + (rand(sd + i + 2350) - 0.5) * W * 0.06;
      const dome = Math.sqrt(Math.max(0, 1 - a * a * 0.9));
      // As da frente ficam mais baixas (a moita é redonda e vista um pouco de cima).
      const ty = H - H * (0.42 + 0.54 * dome) * (1 - 0.22 * d * rand(sd + i + 2400)) * (0.9 + 0.1 * rand(sd + i + 2450));
      const cx = lerp(bx, tx, 0.3) + (rand(sd + i + 2500) - 0.5) * W * 0.05;
      const cy = lerp(by, ty, 0.55);
      const lf = 0.3 + 0.7 * d;
      c.strokeStyle = hsla(100, 10, 10 + 9 * lf, 1);
      c.lineWidth = 1.2;
      c.beginPath();
      c.moveTo(bx, by);
      c.quadraticCurveTo(cx, cy, tx, ty);
      c.stroke();
      // Espiga: ~9 andares de botões, com espaços embaixo e cheia na ponta.
      const M = 9;
      const hj = fh + (rand(sd + i + 2600) - 0.5) * 18;
      const sat = 26 + 14 * rand(sd + i + 2700);
      for (let m = 0; m < M; m++) {
        const q = m / (M - 1);
        const u = 0.66 + 0.34 * Math.pow(q, 0.7);
        const iu = 1 - u;
        const px = iu * iu * bx + 2 * u * iu * cx + u * u * tx;
        const py = iu * iu * by + 2 * u * iu * cy + u * u * ty;
        const r = (2.7 - 1.4 * q) * (0.85 + 0.3 * rand(sd + i * 13 + m));
        const L = 18 + 21 * lf + 6 * q;
        c.fillStyle = hsla(hj, sat, L, 1);
        c.beginPath();
        c.ellipse(px - r * 0.55, py, r * 0.75, r, -0.3, 0, TAU);
        c.ellipse(px + r * 0.55, py, r * 0.75, r, 0.3, 0, TAU);
        c.fill();
        // Luz fria do céu por cima de cada botão (bem de leve).
        c.fillStyle = hsla(hj + 8, sat - 6, L + 9, 0.5);
        c.beginPath();
        c.ellipse(px - r * 0.2, py - r * 0.45, r * 0.45, r * 0.4, 0, 0, TAU);
        c.fill();
      }
    }
    if (tmp) {
      if (typeof g.filter === "string") g.filter = "blur(2.2px)";
      g.drawImage(tmp, 0, 0);
      g.filter = "none";
    }
  });
}

interface LavPlant {
  X: number;
  Z: number;
  v: number;
  sc: number;
  ph: number;
}
let lavNear: LavPlant[] | null = null;
/** Pés perto de nós (que balançam), já ordenados do fundo para a frente. */
function lavNearPlants() {
  if (!lavNear) {
    const out: LavPlant[] = [];
    for (let i = -6; i < 6; i++) {
      for (let j = 0; ; j++) {
        const Z = 0.62 + j * LAV_STEP + (rand(i * 31 + j) - 0.5) * 0.08;
        if (Z > LAV_NEAR) break;
        out.push({
          X: (i + 0.5) * LAV_ROW + (rand(i * 31 + j + 7) - 0.5) * 0.05,
          Z,
          v: Math.floor(rand(i * 31 + j + 11) * LAV_VARS),
          sc: 0.88 + 0.24 * rand(i * 31 + j + 13),
          ph: rand(i * 31 + j + 17) * TAU,
        });
      }
    }
    out.sort((a, b) => b.Z - a.Z);
    lavNear = out;
  }
  return lavNear;
}

const LAV_HILLS: Ridge[] = [
  { base: LAV_HZ - 0.004, amp: 0.05, seed: 141, freq: 1.3, sharp: 0.15 },
  { base: LAV_HZ + 0.002, amp: 0.026, seed: 149, freq: 1.7, sharp: 0.1 },
];
const lavTexMask = () =>
  pixelMap("lavTex", 256, 64, (u, v) => smooth(0.35, 0.75, fbm(u * 64, v * 16, 64, 16, 3, 151)));

/** Árvore solitária em silhueta (copa feita de muitas bolinhas). */
function loneTree(g: Ctx, x: number, y: number, s: number, color: string) {
  g.fillStyle = color;
  g.fillRect(x - s * 0.05, y - s * 0.62, s * 0.1, s * 0.64);
  g.beginPath();
  for (let i = 0; i < 70; i++) {
    const a = rand(i + 1700) * TAU;
    const rr = Math.sqrt(rand(i + 1701));
    const px = x + Math.cos(a) * rr * s * 0.62;
    const py = y - s * 0.95 + Math.sin(a) * rr * s * 0.4;
    const r = s * (0.07 + 0.09 * rand(i + 1702));
    g.moveTo(px + r, py);
    g.arc(px, py, r, 0, TAU);
  }
  g.fill();
}

/** Paisagem parada: céu do anoitecer, nuvens, colinas, árvore, casinha e o campo ao longe. */
function lavenderStatic(w: number, h: number, hue: number, s: number) {
  return memo(`lav|${w}|${h}|${hue}|${s}`, w * s, h * s, (g) => {
    g.scale(s, s);
    const yH = h * LAV_HZ;
    const G = h - yH;
    const vpX = w * LAV_VPX;
    const fh = lavHue(hue);
    const glowH = hue + 55; // brilho que sobra do pôr do sol (malva/rosado/azulado conforme a cor)
    // Céu.
    const sk = g.createLinearGradient(0, 0, 0, yH);
    sk.addColorStop(0, hsla(hue + 20, 32, 6, 1));
    sk.addColorStop(0.35, hsla(hue + 12, 26, 11, 1));
    sk.addColorStop(0.62, hsla(hue + 28, 22, 17, 1));
    sk.addColorStop(0.88, hsla(glowH - 8, 26, 25, 1));
    sk.addColorStop(1, hsla(glowH + 8, 30, 31, 1));
    g.fillStyle = sk;
    g.fillRect(0, 0, w, yH + 2);
    g.globalAlpha = 0.45;
    g.drawImage(soft(glowH + 15, 35, 42), w * 0.28 - w * 0.9, yH - h * 0.15, w * 1.8, h * 0.28);
    g.globalAlpha = 1;
    // Nuvens finas e macias, com a barriga levemente iluminada.
    const body = tint(`lavCb|${hue}`, stratusMask(), hsla(hue + 18, 18, 13, 1));
    const lit = tint(`lavCl|${hue}`, stratusUnder(), hsla(glowH + 5, 26, 32, 1));
    for (const [by, bh, al, sh] of [[0.07, 0.12, 0.25, 40], [0.2, 0.1, 0.4, 210], [0.31, 0.08, 0.5, 380], [0.39, 0.06, 0.45, 90]] as const) {
      hTile(g, body, sh, h * by, w * 1.5, h * bh, al, w);
      hTile(g, lit, sh, h * by, w * 1.5, h * bh, al * (0.35 + 1.3 * by), w);
    }
    // Colinas ao longe (somem no ar) com a árvore e a casinha.
    const hz0 = hsla(glowH - 10, 16, 21, 1);
    g.fillStyle = hz0;
    g.fill(rangePath(w, h, LAV_HILLS[0]));
    hTile(g, tint(`lavM0|${hue}`, mistMask(), hsla(glowH, 20, 27, 1)), 120, yH - h * 0.03, w * 1.6, h * 0.04, 0.45, w);
    g.fillStyle = hsla(glowH - 25, 16, 15, 1);
    g.fill(rangePath(w, h, LAV_HILLS[1]));
    const treeX = w * 0.7;
    loneTree(g, treeX, ridgeY(w, h, LAV_HILLS[1], treeX) + 1, h * 0.032, hsla(hue + 25, 18, 10, 1));
    const hx = w * 0.2;
    const hy = ridgeY(w, h, LAV_HILLS[1], hx) + 1;
    const hs = h * 0.012;
    g.fillStyle = hsla(hue + 25, 16, 12, 1);
    g.beginPath();
    g.moveTo(hx - hs * 1.3, hy);
    g.lineTo(hx - hs * 1.3, hy - hs * 0.9);
    g.lineTo(hx - hs * 0.2, hy - hs * 1.6);
    g.lineTo(hx + hs * 0.9, hy - hs * 0.9);
    g.lineTo(hx + hs * 2.2, hy - hs * 0.9);
    g.lineTo(hx + hs * 2.2, hy);
    g.closePath();
    g.fill();
    g.fillStyle = hsla(38, 45, 40, 0.55); // janelinha acesa, bem fraquinha
    g.fillRect(hx + hs * 1.2, hy - hs * 0.6, hs * 0.35, hs * 0.3);

    // Chão: perto = terra escura; longe = as fileiras se misturam num tapete lilás.
    const yF = yH + G / LAV_FAR;
    const gr = g.createLinearGradient(0, yH, 0, h);
    gr.addColorStop(0, hsla(lerp(fh, glowH, 0.5), 20, 24, 1));
    gr.addColorStop((yF - yH) / G, hsla(fh, 22, 19, 1));
    gr.addColorStop(0.22, hsla(fh - 30, 12, 10, 1));
    gr.addColorStop(1, hsla(30, 10, 6, 1));
    g.fillStyle = gr;
    g.fillRect(0, yH, w, G);
    // Fileiras distantes: faixas lilases convergindo para o ponto de fuga.
    const rowG = g.createLinearGradient(0, yH, 0, yF);
    rowG.addColorStop(0, hsla(lerp(fh, glowH, 0.4), 22, 25, 1));
    rowG.addColorStop(1, hsla(fh, 30, 27, 1));
    g.fillStyle = rowG;
    g.beginPath();
    for (let i = -30; i < 30; i++) {
      const X = (i + 0.5) * LAV_ROW;
      const x0 = vpX + (G * (X - 0.27)) / LAV_FAR;
      const x1 = vpX + (G * (X + 0.27)) / LAV_FAR;
      g.moveTo(x0, yF + 0.5);
      g.lineTo(x1, yF + 0.5);
      g.lineTo(vpX + (X + 0.27) * 0.08, yH);
      g.lineTo(vpX + (X - 0.27) * 0.08, yH);
      g.closePath();
    }
    g.fill();
    hTile(g, tint(`lavTx|${hue}`, lavTexMask(), hsla(fh - 10, 25, 10, 1)), 0, yH, w * 0.7, yF - yH, 0.35, w);
    // Pés a meia distância (parados; daqui o vento quase não se vê).
    const plants: LavPlant[] = [];
    for (let i = -40; i < 40; i++) {
      const X = (i + 0.5) * LAV_ROW;
      for (let j = 0; ; j++) {
        const Z = LAV_NEAR + j * LAV_STEP + (rand(i * 53 + j + 900) - 0.5) * 0.1;
        if (Z > LAV_FAR + 0.5) break;
        const x = vpX + (G * X) / Z;
        if (Math.abs(x - vpX) > w * 0.5 + (G * LAV_SW) / Z) continue;
        plants.push({ X, Z, v: Math.floor(rand(i * 53 + j + 901) * LAV_VARS), sc: 0.88 + 0.24 * rand(i * 53 + j + 902), ph: 0 });
      }
    }
    plants.sort((a, b) => b.Z - a.Z);
    for (const p of plants) {
      const k = G / p.Z;
      const wd = k * LAV_SW * p.sc;
      const ht = k * LAV_SH * p.sc;
      g.drawImage(lavPlant(hue, p.v, false), vpX + k * p.X - wd / 2, yH + k - ht, wd, ht);
    }
    // Ar entre nós e o longe: o campo distante clareia e azula (perspectiva aérea).
    const yN = yH + G / 7;
    const hz = g.createLinearGradient(0, yH, 0, yN);
    hz.addColorStop(0, hsla(glowH - 5, 22, 26, 0.75));
    hz.addColorStop(0.35, hsla(glowH - 5, 22, 24, 0.35));
    hz.addColorStop(1, hsla(glowH - 5, 22, 22, 0));
    g.fillStyle = hz;
    g.fillRect(0, yH - 1, w, yN - yH + 1);
    hTile(g, tint(`lavM1|${hue}`, mistMask(), hsla(glowH - 5, 20, 30, 1)), 300, yH - h * 0.018, w * 1.4, h * 0.045, 0.5, w);
  });
}

/** Sombra suave embaixo (para o texto branco ler bem), feita uma vez. */
const lavShade = () =>
  memo("lavShade", 4, 256, (g, W, H) => {
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, "rgba(0,0,0,0)");
    gr.addColorStop(0.45, "rgba(0,0,0,0.38)");
    gr.addColorStop(1, "rgba(0,0,0,0.55)");
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
  });

/**
 * Dor de cabeça — Campo de lavanda ao anoitecer: fileiras de lavanda fugindo para o horizonte,
 * colinas na névoa, uma árvore sozinha e as primeiras estrelas. Luz baixa e fria, nada brilha
 * forte. Uma brisa lenta passa pelo campo (cresce um pouco ao inspirar e acalma ao soltar o ar)
 * e, com o tempo, a luz vai baixando, como cortinas se fechando.
 */
export function fog(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  const s = pxScale(ctx);
  const hk = Math.round(hue);
  ctx.drawImage(lavenderStatic(w, h, hk, s), 0, 0, w, h);
  const yH = h * LAV_HZ;
  const G = h - yH;
  const vpX = w * LAV_VPX;
  const glowH = hue + 55;
  const dim = ease(progress);

  // Primeiras estrelas (duas, bem fracas, acendendo devagar).
  ctx.globalCompositeOperation = "lighter";
  const star = glowSprite(hue + 30, 80, 25);
  light(ctx, star, w * 0.74, h * 0.155, 3.2, 0.32 + 0.12 * Math.sin(t * 0.35) + 0.15 * dim);
  light(ctx, star, w * 0.27, h * 0.235, 2.4, 0.2 + 0.08 * Math.sin(t * 0.27 + 2) + 0.12 * dim);
  ctx.globalCompositeOperation = "source-over";

  // Névoa baixa deslizando devagar na linha do horizonte.
  const mist = tint(`lavM2|${hk}`, mistMask(), hsla(glowH - 5, 18, 30, 1));
  hTile(ctx, mist, t * 2.5, yH - h * 0.03, w * 1.8, h * 0.06, 0.22 + 0.06 * breath + 0.1 * dim, w);

  // Pés de perto: balançam com uma onda de vento que atravessa o campo.
  const m0 = ctx.getTransform();
  const a = m0.a;
  const d = m0.d;
  const gust = 0.035 + 0.05 * breath;
  const plants = lavNearPlants();
  for (const p of plants) {
    const k = G / p.Z;
    const x = vpX + k * p.X;
    const wd = k * LAV_SW * p.sc;
    if (x + wd / 2 < -4 || x - wd / 2 > w + 4) continue;
    const ht = k * LAV_SH * p.sc;
    const y = yH + k;
    const wave = 0.5 + 0.5 * Math.sin(p.X * 1.4 + p.Z * 0.5 - t * 0.75);
    const sw = gust * (0.25 + 0.75 * wave * wave) + 0.008 * Math.sin(t * 1.1 + p.ph);
    const near = p.Z < 1.5;
    const spr = lavPlant(hk, p.v, near);
    if (p.Z > 2.2) {
      ctx.setTransform(a, 0, -sw * a, d, a * x + m0.e, d * y + m0.f);
      ctx.drawImage(spr, -wd / 2, -ht, wd, ht);
    } else {
      // Perto: a base quase não mexe e a ponta curva mais (duas partes).
      const k1 = sw * 0.3;
      const k2 = sw * 1.5;
      const hj = ht * 0.5;
      ctx.setTransform(a, 0, -k1 * a, d, a * x + m0.e, d * y + m0.f);
      ctx.drawImage(spr, 0, SPR_H * 0.5, SPR_W, SPR_H * 0.5, -wd / 2, -hj, wd, hj);
      ctx.setTransform(a, 0, -k2 * a, d, a * (x + k1 * hj - k2 * hj) + m0.e, d * y + m0.f);
      ctx.drawImage(spr, 0, 0, SPR_W, SPR_H * 0.5 + 2, -wd / 2, -ht, wd, hj + (2 * ht) / SPR_H);
    }
  }
  ctx.setTransform(m0);

  // Pólen flutuando bem devagar, levado pela brisa.
  ctx.globalCompositeOperation = "lighter";
  const pol = glowSprite(fhPollen(hue), 70, 30);
  for (let i = 0; i < 14; i++) {
    const depth = 0.3 + 0.7 * rand(i + 1800);
    const x = ((rand(i + 1801) * (w + 40) + t * (4 + 6 * depth) * (0.8 + 0.4 * breath) + Math.sin(t * 0.3 + i) * 8) % (w + 40)) - 20;
    const y = h * (0.46 + 0.3 * rand(i + 1802)) + Math.sin(t * 0.21 + i * 1.7) * h * 0.02;
    light(ctx, pol, x, y, 1.6 + 2.6 * depth, (0.1 + 0.16 * depth) * (0.6 + 0.4 * Math.sin(t * 0.4 + i * 2.3)));
  }
  ctx.globalCompositeOperation = "source-over";

  // Sombra embaixo (texto) e a luz que vai baixando (cortinas fechando).
  ctx.drawImage(lavShade(), 0, h * 0.62, w, h * 0.38);
  ctx.fillStyle = `rgba(4,3,10,${0.06 + 0.26 * dim})`;
  ctx.fillRect(0, 0, w, h);
  vignette(f, 0.5 + 0.15 * dim);
}
const fhPollen = (hue: number) => Math.round((lavHue(hue) + 20) / 10) * 10;

// ===================== Chuva que acalma =====================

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
/** Cortina de chuva ao longe: riscos verticais finos e irregulares (repete sem emenda). */
const veilMask = () =>
  pixelMap("rainVeil", 256, 256, (u, v) => {
    const col = fbm(u * 96, 0.5, 96, 1, 2, 91);
    const len = fbm(u * 96 + 0.37, v * 6, 96, 6, 2, 92);
    return smooth(0.62, 0.86, col) * smooth(0.45, 0.8, len) * 0.9;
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

const RAIN_RIDGES: Ridge[] = [
  { base: 0.553, amp: 0.05, seed: 101, freq: 1.7, sharp: 0.45 },
  { base: 0.553, amp: 0.022, seed: 107, freq: 2.4, sharp: 0.2 },
];

/**
 * Chuva que acalma: chuva mansa caindo num lago ao entardecer. Riscos de chuva em camadas
 * (perto = maiores e desfocados; longe = finos), nuvens baixas, névoa na margem e uma luz
 * distante. Cada pingo abre um anelzinho na água. Ao soltar o ar a chuva amansa e desacelera.
 */
export function rain(f: Frame) {
  const { ctx, w, h, t, breath, hue } = f;
  const mn = Math.min(w, h);
  const cx = w / 2;
  const sy = h * 0.55;
  const cool = hueNear(210, hue);
  const soft01 = 0.55 + 0.45 * breath; // chuva mais presente ao inspirar, mansa ao soltar
  // Tempo "da chuva": anda mais rápido quando o ar entra e mais devagar quando sai (sem saltos).
  const rt = t + 0.35 * breath;

  // 1) Céu nublado: escuro no alto (texto), mais claro e enevoado perto da margem.
  const bg = ctx.createLinearGradient(0, 0, 0, sy);
  bg.addColorStop(0, hsla(cool, 22, 5, 1));
  bg.addColorStop(0.35, hsla(cool, 20, 10, 1));
  bg.addColorStop(0.8, hsla(cool - 5, 22, 19, 1));
  bg.addColorStop(1, hsla(cool - 8, 24, 25, 1));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, sy + 1);
  const lx = cx + w * 0.12;
  const ly = h * 0.36;
  ctx.globalCompositeOperation = "lighter";
  // Luz distante atrás da chuva (abajur da cidade / lua velada): respira devagar.
  blit(ctx, soft(cool + 15, 35, 62), lx, ly, mn * (0.85 + 0.1 * breath), mn * (0.7 + 0.08 * breath), 0.2 + 0.12 * breath);
  blit(ctx, soft(cool + 25, 30, 85), lx, ly, mn * 0.11 * (1 + 0.1 * breath), mn * 0.11 * (1 + 0.1 * breath), 0.32 + 0.14 * breath);
  ctx.globalCompositeOperation = "source-over";

  // Nuvens baixas (camadas que deslizam devagar; as de baixo mais claras, cheias de chuva).
  const strat = stratusMask();
  const cl: [number, number, number, number, number][] = [
    [0.02, 0.16, 1.6, 2.2, 13], [0.14, 0.14, 1.3, 3.4, 17], [0.27, 0.12, 1.1, 4.6, 22], [0.38, 0.1, 0.95, 6, 28],
  ];
  for (const [by, bh, tw, sp, l] of cl) {
    hTile(ctx, tintNow(strat, hsla(cool, 14, l, 1)), t * sp + by * 731, h * by, w * tw, h * bh, 0.75, w);
  }
  // Cortina de chuva ao longe, descendo (dá densidade sem custo).
  const veil = tint("veil", veilMask(), hsla(cool + 10, 25, 75, 1));
  const vt = w * 0.55;
  ctx.globalAlpha = 0.12 + 0.07 * breath;
  for (let x = 0; x < w; x += vt) {
    const oy = (rt * 260) % vt;
    for (let y = -vt + oy; y < sy; y += vt) ctx.drawImage(veil, x, y, vt, vt);
  }
  ctx.globalAlpha = 1;

  // Margem do outro lado (colinas e pinheiros no ar molhado).
  RAIN_RIDGES.forEach((R, i) => {
    ctx.fillStyle = hsla(cool, 18, i === 0 ? 17 : 12, 1);
    ctx.fill(rangePath(w, h, R));
    if (i === 1) ctx.fill(forestPath(w, h, R, 46, 0.012, 0.03, 120));
  });
  hTile(ctx, tintNow(mistMask(), hsla(cool - 5, 20, 36, 1)), t * 4, sy - h * 0.06, w * 1.5, h * 0.09, 0.55 + 0.15 * breath, w);
  ctx.globalCompositeOperation = "lighter";
  blit(ctx, soft(cool + 20, 30, 55), lx, sy - h * 0.01, w * 0.75, h * 0.07, 0.14 + 0.08 * breath);
  ctx.globalCompositeOperation = "source-over";

  // 2) Água: perto da margem reflete mais (clara); perto de nós fica escura.
  const water = ctx.createLinearGradient(0, sy, 0, h);
  water.addColorStop(0, hsla(cool, 25, 30, 1));
  water.addColorStop(0.15, hsla(cool, 30, 19, 1));
  water.addColorStop(0.55, hsla(cool + 5, 35, 11, 1));
  water.addColorStop(1, hsla(cool + 10, 40, 5, 1));
  ctx.fillStyle = water;
  ctx.fillRect(0, sy, w, h - sy);
  // Reflexo da margem escura, desmanchado pela chuva.
  const rr = ctx.createLinearGradient(0, sy, 0, sy + h * 0.06);
  rr.addColorStop(0, hsla(cool, 18, 10, 0.75));
  rr.addColorStop(1, hsla(cool, 18, 10, 0));
  ctx.fillStyle = rr;
  ctx.fillRect(0, sy, w, h * 0.06);
  ctx.fillStyle = hsla(cool, 30, 60, 0.2);
  ctx.fillRect(0, sy - 0.5, w, 1);

  ctx.globalCompositeOperation = "lighter";
  // Ondinhas da superfície em perspectiva (finas ao longe, largas perto).
  const wav = tint("waveR", waveMask(), hsla(cool, 35, 72, 1));
  for (let k = 0; k < 14; k++) {
    const z0 = k / 14;
    const z1 = (k + 1) / 14;
    const y0 = sy + (h - sy) * z0 * z0;
    const y1 = sy + (h - sy) * z1 * z1;
    const zz = (z0 + z1) / 2;
    hTile(ctx, wav, t * (3 + 9 * zz) + k * 97, y0, w * (0.6 + 2.4 * zz), y1 - y0 + 0.5, (0.075 - 0.045 * zz) * (0.8 + 0.4 * breath), w);
  }
  // Reflexo da luz distante: coluna de brilhos tremidos pela chuva.
  const glint = soft(cool + 20, 35, 85);
  for (let j = 0; j < 30; j++) {
    const z = j / 30;
    const y = sy + 2 + (h - sy) * Math.pow(z, 1.5) * 0.8;
    const wob = 0.5 + 0.5 * Math.sin(t * (1.1 + rand(j) * 1.2) + j * 2.3);
    const wd = w * (0.025 + 0.14 * z) * (0.4 + 0.9 * wob);
    const x = lx + Math.sin(j * 1.7 + t * 0.9) * w * 0.012 * (1 + 3 * z);
    blit(ctx, glint, x, y, wd / 2, 2 + 4 * z, (0.7 - 0.55 * z) * (0.6 + 0.4 * breath));
  }
  ctx.globalCompositeOperation = "source-over";

  // 3) Pingos de chuva tocando a água: anel que abre (claro em cima, escuro embaixo) + respingo.
  const NR = 70;
  const lit = new Path2D();
  const dark = new Path2D();
  const fresh = new Path2D();
  const litB = new Path2D();
  for (let i = 0; i < NR; i++) {
    const per = 1.1 + rand(i + 900) * 1.3;
    const ph = rand(i + 901) * per;
    const cyc = Math.floor((rt + ph) / per);
    const a = (rt + ph) / per - cyc; // 0..1 dentro do ciclo
    if (rand(i * 7 + cyc * 13.1) > 0.45 + 0.5 * soft01) continue; // menos pingos ao soltar o ar
    const p = Math.pow(rand(i * 3.1 + cyc * 1.7), 1.4); // 0 = longe, 1 = perto
    const y = sy + 3 + (h - sy - 6) * p * p;
    const x = rand(i * 5.3 + cyc * 2.9) * w;
    const sc = 0.25 + 1.6 * p * p;
    const flat = 0.14 + 0.22 * p;
    const rad = (2 + a * 16) * sc;
    const path = a < 0.45 ? lit : litB;
    path.moveTo(x + rad, y);
    path.ellipse(x, y, rad, rad * flat, 0, 0, TAU);
    if (sc > 0.6) {
      dark.moveTo(x + rad * 1.05, y + sc);
      dark.ellipse(x, y + sc, rad * 1.05, rad * flat * 1.05, 0, 0, Math.PI);
      if (a > 0.25) {
        const r2 = rad * 0.55;
        path.moveTo(x + r2, y);
        path.ellipse(x, y, r2, r2 * flat, 0, 0, TAU);
      }
    }
    if (a < 0.12) {
      const sr = (1 + 1.6 * sc) * (1 - a / 0.12);
      fresh.moveTo(x + sr, y - sr * 1.6);
      fresh.arc(x, y - sr * 1.6 - a * 40 * sc, sr * 0.6, 0, TAU);
      fresh.moveTo(x + sr * 2, y);
      fresh.ellipse(x, y, sr * 2, sr * 0.6, 0, 0, TAU);
    }
  }
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(0,0,0,0.22)";
  ctx.stroke(dark);
  ctx.strokeStyle = hsla(cool, 35, 78, 0.34);
  ctx.stroke(lit);
  ctx.strokeStyle = hsla(cool, 35, 78, 0.14);
  ctx.stroke(litB);
  ctx.fillStyle = hsla(cool, 40, 88, 0.55);
  ctx.fill(fresh);

  // 4) Gotas grandes, perto de nós: caem, abrem ondas largas e devolvem uma gotinha.
  const every = 3.1;
  const fall = 0.55;
  const newest = Math.floor(t / every);
  for (let n = Math.max(0, newest - 3); n <= newest; n++) {
    const age = t - n * every;
    const x = cx + (rand(n) - 0.5) * w * 0.7;
    const p = 0.1 + rand(n + 30) * 0.3;
    const y = sy + (h - sy) * p;
    const sc = 0.55 + 1.4 * p;
    if (age < fall) {
      const k = age / fall;
      const dy = lerp(-20, y, k * k);
      const tail = 60 * sc * k;
      const sl = ctx.createLinearGradient(x, dy - tail, x, dy);
      sl.addColorStop(0, hsla(cool, 40, 85, 0));
      sl.addColorStop(1, hsla(cool, 40, 85, 0.35));
      ctx.strokeStyle = sl;
      ctx.lineWidth = 1.6 * sc;
      ctx.beginPath();
      ctx.moveTo(x, dy - tail);
      ctx.lineTo(x, dy);
      ctx.stroke();
      waterDrop(ctx, x, dy, 3.2 * sc, 2 + 0.8 * k, cool);
      continue;
    }
    const a = age - fall;
    const fade = Math.max(0, 1 - a / 6);
    const flat = 0.16 + 0.2 * p;
    for (let ri = 0; ri < 4; ri++) {
      const r0 = (a - ri * 0.3) * 38 * sc * (0.9 + 0.2 * breath);
      if (r0 <= 1) continue;
      const fa = fade * (1 - ri * 0.2);
      const ry = r0 * flat;
      ctx.strokeStyle = `rgba(0,0,0,${0.3 * fa})`;
      ctx.lineWidth = 2.2 * sc;
      ctx.beginPath();
      ctx.ellipse(x, y + 1.2 * sc, r0 * 1.04, ry * 1.04, 0, 0, TAU);
      ctx.stroke();
      const cg = ctx.createLinearGradient(0, y - ry, 0, y + ry);
      cg.addColorStop(0, hsla(cool, 45, 86, 0.5 * fa));
      cg.addColorStop(1, hsla(cool, 45, 78, 0.12 * fa));
      ctx.strokeStyle = cg;
      ctx.lineWidth = 1.2 * sc;
      ctx.beginPath();
      ctx.ellipse(x, y, r0, ry, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = "lighter";
    light(ctx, glowSprite(cool + 10, 70, 60), x, y, 14 * sc, Math.max(0, 0.4 - a * 0.6));
    ctx.globalCompositeOperation = "source-over";
    if (a < 0.9) {
      const jk = a / 0.55;
      if (jk < 1) {
        const jh = Math.sin(jk * Math.PI) * 20 * sc;
        const jg = ctx.createLinearGradient(x, y, x, y - jh);
        jg.addColorStop(0, hsla(cool, 45, 78, 0.45));
        jg.addColorStop(1, hsla(cool, 45, 92, 0.8));
        ctx.strokeStyle = jg;
        ctx.lineCap = "round";
        ctx.lineWidth = 2.4 * sc;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y - jh);
        ctx.stroke();
        ctx.lineCap = "butt";
      }
      const dt = a - 0.25;
      if (dt > 0) {
        const dyy = y - (60 * sc * dt - 160 * sc * dt * dt) - 6 * sc;
        if (dyy < y) waterDrop(ctx, x, dyy, 1.8 * sc, 1.2, cool);
      }
    }
    if (a < 0.5) {
      ctx.fillStyle = hsla(cool, 45, 90, 0.75 * (1 - a / 0.5));
      for (let i = 0; i < 9; i++) {
        const ang = (i / 9) * TAU + rand(n + i);
        const sp = (22 + 14 * rand(n + i + 9)) * sc;
        const px = x + Math.cos(ang) * sp * a;
        const py = y + Math.sin(ang) * sp * a * flat - (55 * sc * a - 200 * sc * a * a);
        ctx.beginPath();
        ctx.arc(px, py, 1 * sc, 0, TAU);
        ctx.fill();
      }
    }
  }

  // 5) Riscos de chuva em três profundidades (inclinados de leve pelo vento manso).
  const slant = 0.08;
  const layers: [number, number, number, number, number, number][] = [
    // quantos, comprimento, largura, velocidade (px/s), alpha, fundo (até onde cai, fração de h)
    [150, 0.012, 0.6, 520, 0.22, 0.6],
    [70, 0.028, 1, 800, 0.2, 0.85],
    [16, 0.075, 2.6, 1250, 0.07, 1.05],
  ];
  layers.forEach(([n, len, lw, sp, al, bot], li) => {
    const L = h * len;
    const span = h * bot + L;
    const pth = new Path2D();
    const near = new Path2D();
    for (let i = 0; i < n; i++) {
      if (rand(i * 1.3 + li * 50) > 0.35 + 0.65 * soft01) continue;
      const s0 = rand(i + li * 311) * span;
      const y = ((s0 + rt * sp * (0.85 + 0.3 * rand(i + li * 17))) % span) - L;
      const x = ((rand(i * 2.7 + li * 97) * (w + 60) - y * slant) % (w + 60) + w + 60) % (w + 60) - 30;
      const target = rand(i + li * 7) < 0.5 && Math.hypot(x - lx, y - ly) < mn * 0.42 ? near : pth;
      target.moveTo(x, y);
      target.lineTo(x + L * slant, y + L);
    }
    ctx.lineCap = "round";
    ctx.lineWidth = lw;
    ctx.strokeStyle = hsla(cool + 10, 25, 82, al * (0.7 + 0.3 * soft01));
    ctx.stroke(pth);
    // Os que passam na frente da luz brilham mais (contraluz).
    ctx.strokeStyle = hsla(cool + 20, 30, 90, Math.min(1, al * 2.2) * (0.7 + 0.3 * soft01));
    ctx.stroke(near);
    if (li === 2) {
      ctx.lineWidth = 0.9;
      ctx.strokeStyle = hsla(cool + 10, 25, 88, 0.16 * (0.7 + 0.3 * soft01));
      ctx.stroke(pth);
      ctx.stroke(near);
    }
    ctx.lineCap = "butt";
  });

  vignette(f, 0.35);
}

// ===================== Tomar água — Copo d'água gelada =====================

/**
 * Copo gelado "suando", como numa foto de verdade: `cold` = névoa fina + gotinhas esparsas e
 * poucas gotas maiores (vai só onde a água gelada encosta); `warm` = só umas pouquinhas gotinhas
 * acima da água. Recortado na face DA FRENTE do copo (nada na boca nem na parede de trás).
 */
function condensation(kind: "cold" | "warm", W: number, H: number, rxT: number, rxB: number, eT: number, eB: number, s: number, hue: number) {
  return memo(`cond4|${kind}|${Math.round(W)}|${Math.round(H)}|${s}|${hue}`, W * s, H * s, (g, CW, CH) => {
    const cx = W / 2;
    if (kind === "cold") {
      // Névoa fosca fina; vista de raspão (bordas) fica mais branca.
      const img = g.createImageData(CW, CH);
      const d = img.data;
      for (let y = 0; y < CH; y++) {
        const v = y / CH;
        const rx = lerp(rxT, rxB, v) * s;
        for (let x = 0; x < CW; x++) {
          const xx = (x - CW / 2) / rx;
          if (xx <= -1 || xx >= 1) continue;
          const c = Math.sqrt(1 - xx * xx);
          const n = fbm((x / CW) * 24, v * 40, 24, 40, 3, 77);
          const grain = rand(x * 12.9 + y * 78.2);
          const a = (0.025 + 0.07 * smooth(0.35, 0.8, n) + 0.025 * grain) / Math.max(0.3, c);
          const i = (y * CW + x) * 4;
          d[i] = 225;
          d[i + 1] = 238;
          d[i + 2] = 250;
          d[i + 3] = Math.min(0.38, a) * 255;
        }
      }
      g.putImageData(img, 0, 0);
    }
    g.scale(s, s);
    const bead = (x: number, y: number, r: number, sx: number, a: number) => {
      if (r < 1.1) {
        g.fillStyle = `rgba(0,0,0,${0.22 * a})`;
        g.fillRect(x - r * sx * 0.5, y - r * 0.5, Math.max(0.6, r * sx), r);
        g.fillStyle = hsla(hue, 40, 94, 0.4 * a);
        g.fillRect(x - r * sx * 0.5, y + r * 0.1, Math.max(0.5, r * sx * 0.8), r * 0.5);
        return;
      }
      const ry = r * 1.08;
      g.fillStyle = `rgba(0,0,0,${0.32 * a})`;
      g.beginPath();
      g.ellipse(x, y, r * sx, ry, 0, 0, TAU);
      g.fill();
      const gr = g.createRadialGradient(x, y + ry * 0.35, 0, x, y + ry * 0.2, ry * 0.85);
      gr.addColorStop(0, hsla(hue, 45, 93, 0.7 * a));
      gr.addColorStop(1, hsla(hue, 45, 70, 0));
      g.fillStyle = gr;
      g.beginPath();
      g.ellipse(x, y + ry * 0.12, r * sx * 0.8, ry * 0.8, 0, 0, TAU);
      g.fill();
      g.fillStyle = `rgba(255,255,255,${0.9 * a})`;
      g.beginPath();
      g.ellipse(x - r * sx * 0.35, y - ry * 0.4, Math.max(0.4, r * sx * 0.22), r * 0.22, 0, 0, TAU);
      g.fill();
    };
    const place = (i: number) => {
      const v = rand(i * 1.31 + 7);
      const th = (rand(i * 2.17 + 3) * 2 - 1) * 1.4;
      const y = v * H;
      return { x: cx + Math.sin(th) * lerp(rxT, rxB, v) * 0.985, y, sx: Math.max(0.25, Math.cos(th)) };
    };
    if (kind === "cold") {
      for (let i = 0; i < 650; i++) {
        const { x, y, sx } = place(i);
        bead(x, y, 0.45 + Math.pow(rand(i * 5.3), 2.5) * 1.3, sx, 0.85);
      }
      for (let i = 0; i < 9; i++) {
        const { x, y, sx } = place(i + 5000);
        bead(x, y, 2.2 + rand(i + 77) * 2.2, sx, 1);
      }
    } else {
      for (let i = 0; i < 45; i++) {
        const { x, y, sx } = place(i + 9000);
        bead(x, y, 0.4 + rand(i * 3.3) * 0.7, sx, 0.6);
      }
    }
    // Recorte: só a face da frente (topo = arco da frente da boca, alguns px abaixo).
    const yb = H - eB;
    g.globalCompositeOperation = "destination-in";
    g.fillStyle = "#000";
    g.beginPath();
    g.moveTo(cx - rxT, 3);
    g.ellipse(cx, 3, rxT, eT, 0, Math.PI, 0, true);
    g.lineTo(cx + rxB, yb);
    g.ellipse(cx, yb, rxB, eB, 0, 0, Math.PI, false);
    g.closePath();
    g.fill();
    g.globalCompositeOperation = "source-over";
  });
}

let glassBuf: HTMLCanvasElement | null = null;
let causBuf: HTMLCanvasElement | null = null;
let reflBuf: HTMLCanvasElement | null = null;

/**
 * Tomar água — Copo d'água gelada: um copo de vidro grosso, contra a luz, com água bem gelada,
 * gelo, bolhinhas subindo e o copo suando (gotas escorrendo). Ao inspirar a água sobe e acende;
 * ao soltar assenta. O copo vai enchendo ao longo da sessão.
 */
export function glass(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  const mn = Math.min(w, h * 0.6);
  const cx = w / 2;
  const H = Math.min(h * 0.34, mn * 0.8);
  const yB = h * 0.655;
  const yT = yB - H;
  const rxT = mn * 0.235;
  const rxB = mn * 0.19;
  const rxAt = (y: number) => lerp(rxB, rxT, (yB - y) / H);
  const eAt = (y: number) => rxAt(y) * lerp(0.2, 0.17, (yB - y) / H);
  const eT = eAt(yT);
  const eB = eAt(yB);
  const wall = rxT * 0.055;
  const yIB = yB - H * 0.12; // fundo grosso
  const yMax = yT + H * 0.1;
  const fill = lerp(0.85, 0.25, ease(progress * 1.05));
  const level = clamp01(fill + 0.03 * breath);
  const ys = yIB - level * (yIB - yMax);
  const rS = rxAt(ys) - wall;
  const eS = eAt(ys) * 0.97;
  // Água balançando no copo: a superfície inclina de um lado para o outro (mais forte ao inspirar)
  // e tem uma ondinha que corre pela borda.
  const amp = 0.55 + 0.6 * breath;
  const om = 2.3;
  const tilt = rS * (0.21 * amp * Math.sin(t * om) + 0.04 * Math.sin(t * 1.37 + 1));
  const tz = eS * 0.35 * amp * Math.sin(t * om * 0.8 + 2);
  const wa = eS * 0.16 * amp;
  const surfX = (th: number, k = 1) => cx + rS * k * Math.cos(th);
  const surfY = (th: number, k = 1) =>
    ys + k * ((eS + tz) * Math.sin(th) + tilt * Math.cos(th) + wa * Math.sin(2 * th + t * 3.3));
  const yHi = ys - Math.abs(tilt) - eS; // ponto mais alto da água
  const wh = hue; // água e contraluz na cor escolhida
  const glow = 0.75 + 0.25 * breath;
  const s = pxScale(ctx);

  // 1) Estúdio escuro com uma luz de fundo fria atrás do copo (contraluz de comercial).
  const deskY = yB - H * 0.3; // fundo da mesa
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, hsla(wh, 30, 3, 1));
  bg.addColorStop(0.14, hsla(wh, 32, 6, 1));
  bg.addColorStop(deskY / h - 0.005, hsla(wh, 40, 15, 1));
  bg.addColorStop(deskY / h, hsla(wh, 30, 9, 1));
  bg.addColorStop(Math.min(0.97, yB / h + 0.08), hsla(wh, 28, 4, 1));
  bg.addColorStop(1, hsla(wh, 25, 2, 1));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = "lighter";
  const bcY = (yT + yB) / 2 - H * 0.05;
  blit(ctx, soft(wh, 55, 48), cx, bcY, mn * 0.95 * (1 + 0.05 * breath), H * 1.25, 0.42 * glow);
  blit(ctx, soft(wh + 8, 45, 70), cx, bcY + H * 0.08, rxT * 2.1, H * 0.7, 0.5 * glow);
  // Luz rebatida na mesa (linha do fundo).
  blit(ctx, soft(wh, 50, 60), cx, deskY, mn * 0.9, H * 0.08, 0.35 * glow);
  // Bokeh frio atrás (luzes fora de foco).
  const disc = discSprite();
  for (let i = 0; i < 6; i++) {
    const x = rand(i + 450) * w + Math.sin(t * 0.06 + i) * 8;
    const y = h * (0.16 + rand(i + 451) * 0.3) + Math.cos(t * 0.05 + i) * 5;
    const r = mn * (0.035 + rand(i + 452) * 0.06);
    blit(ctx, tint("disc", disc, hsla(wh + Math.round((rand(i + 453) - 0.5) * 4) * 10, 60, 70, 1)), x, y, r, r,
      (0.03 + 0.05 * rand(i + 454)) * glow);
  }
  ctx.globalCompositeOperation = "source-over";

  // 2) O copo é desenhado num canvas à parte (para refletir na mesa depois).
  const bx = cx - rxT * 1.35;
  const by = yT - eT * 2 - H * 0.12;
  const bw = rxT * 2.7;
  const bh = yB + eB * 1.6 - by;
  if (!glassBuf) glassBuf = newCanvas(8, 8);
  const gw = Math.ceil(bw * s);
  const ghh = Math.ceil(bh * s);
  if (glassBuf.width !== gw || glassBuf.height !== ghh) {
    glassBuf.width = gw;
    glassBuf.height = ghh;
  }
  const g = glassBuf.getContext("2d")!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, gw, ghh);
  g.setTransform(s, 0, 0, s, -bx * s, -by * s);

  const outer = () => {
    g.beginPath();
    g.moveTo(cx - rxT, yT);
    g.lineTo(cx - rxB, yB);
    g.ellipse(cx, yB, rxB, eB, 0, Math.PI, 0, true);
    g.lineTo(cx + rxT, yT);
    g.ellipse(cx, yT, rxT, eT, 0, 0, Math.PI, true);
    g.closePath();
  };
  /** Faixa vertical que acompanha o afunilado do copo (a0..a1 em fração do raio). */
  const strip = (a0: number, a1: number, y0: number, y1: number, color: (a: number) => string, a: number) => {
    const gr = g.createLinearGradient(0, y0, 0, y1);
    gr.addColorStop(0, color(0));
    gr.addColorStop(0.1, color(a));
    gr.addColorStop(0.8, color(a * 0.75));
    gr.addColorStop(1, color(0));
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(cx + rxAt(y0) * a0, y0);
    g.lineTo(cx + rxAt(y0) * a1, y0);
    g.lineTo(cx + rxAt(y1) * a1, y1);
    g.lineTo(cx + rxAt(y1) * a0, y1);
    g.closePath();
    g.fill();
  };
  const white = (a: number) => `rgba(255,255,255,${a})`;
  const black = (a: number) => `rgba(0,0,0,${a})`;

  // 2a) Corpo do vidro: bordas escuras (vidro grosso contra a luz) e miolo limpo.
  outer();
  const body = g.createLinearGradient(cx - rxT, 0, cx + rxT, 0);
  body.addColorStop(0, black(0.55));
  body.addColorStop(0.06, black(0.22));
  body.addColorStop(0.18, black(0.05));
  body.addColorStop(0.5, white(0.03));
  body.addColorStop(0.82, black(0.05));
  body.addColorStop(0.94, black(0.22));
  body.addColorStop(1, black(0.55));
  g.fillStyle = body;
  g.fill();

  // 2b) Água: lente cilíndrica — centro concentra a luz, bordas mais densas e saturadas.
  const NS0 = 40;
  const curve = (k: number, a0: number, a1: number, move: boolean) => {
    for (let i = 0; i <= NS0; i++) {
      const th = lerp(a0, a1, i / NS0);
      if (i === 0 && move) g.moveTo(surfX(th, k), surfY(th, k));
      else g.lineTo(surfX(th, k), surfY(th, k));
    }
  };
  const rIB = rxAt(yIB) - wall;
  const waterBody = () => {
    g.beginPath();
    curve(1, 0, Math.PI, true); // frente da superfície (direita → esquerda)
    g.lineTo(cx - rIB, yIB);
    g.ellipse(cx, yIB, rIB, eAt(yIB), 0, Math.PI, 0, true);
    g.closePath();
  };
  g.save();
  waterBody();
  g.clip();
  const yBot = yIB + eAt(yIB);
  const wv = g.createLinearGradient(0, yHi, 0, yBot);
  wv.addColorStop(0, hsla(wh, 62, 62, 0.62));
  wv.addColorStop(0.5, hsla(wh, 68, 44, 0.66));
  wv.addColorStop(1, hsla(wh + 8, 75, 28, 0.78));
  g.fillStyle = wv;
  g.fillRect(cx - rxT, yHi, rxT * 2, yBot - yHi);
  const wx = g.createLinearGradient(cx - rS, 0, cx + rS, 0);
  wx.addColorStop(0, hsla(wh + 10, 80, 14, 0.75));
  wx.addColorStop(0.12, hsla(wh + 5, 80, 28, 0.3));
  wx.addColorStop(0.3, black(0));
  wx.addColorStop(0.7, black(0));
  wx.addColorStop(0.88, hsla(wh + 5, 80, 28, 0.3));
  wx.addColorStop(1, hsla(wh + 10, 80, 14, 0.75));
  g.fillStyle = wx;
  g.fillRect(cx - rxT, yHi, rxT * 2, yBot - yHi);
  g.globalCompositeOperation = "lighter";
  // Faixa de luz focada (a água funciona como lente); balança junto com a água.
  const lean = -tilt / rS * 0.35;
  strip(-0.2 + lean, 0.2 + lean, yHi, yBot, (a) => hsla(wh + 5, 70, 75, a), 0.35 * glow);
  strip(-0.07 + lean, 0.07 + lean, yHi, yBot, (a) => hsla(wh + 10, 60, 90, a), 0.35 * glow);
  // Cáusticas dançando dentro da água (mais rápidas quando a água mexe).
  const caus = tint("causG", causticMask(), hsla(wh + 10, 70, 82, 1));
  const tile = rxT * 1.9;
  g.globalAlpha = 0.22 + 0.14 * breath;
  const ox = ((t * 9 + tilt * 0.8) % tile) - tile;
  for (let y = yHi - tile + ((((-t * 13) % tile) + tile) % tile); y < yBot; y += tile) {
    for (let x = cx - rxT + ox; x < cx + rxT; x += tile) g.drawImage(caus, x, y, tile, tile);
  }
  g.globalAlpha = 1;
  // Faixa prateada logo abaixo da superfície (reflexo total visto através do vidro).
  g.lineJoin = "round";
  g.beginPath();
  curve(1, 0.05, Math.PI - 0.05, true);
  g.strokeStyle = hsla(wh + 10, 60, 85, 0.22 + 0.1 * breath);
  g.lineWidth = 7;
  g.stroke();
  // Bolhinhas subindo (sacudidas pela água) e algumas presas na parede.
  const bub = glowSprite(wh + 15, 85, 70);
  for (let i = 0; i < 24; i++) {
    const stuck = i < 10;
    const k = stuck ? rand(i + 60) : (rand(i + 61) + t * (0.08 + rand(i + 62) * 0.1)) % 1;
    const yy = yIB - k * (yIB - ys) * 1.05;
    if (yy < ys + eS + Math.abs(tilt)) continue;
    const side = stuck ? (rand(i + 63) < 0.5 ? -1 : 1) * (0.8 + 0.15 * rand(i + 64)) : (rand(i + 63) * 2 - 1) * 0.7;
    const xx = cx + side * (rxAt(yy) - wall) + (stuck ? 0 : Math.sin(t * om + i) * 3 * amp);
    const br = (stuck ? 0.6 + rand(i + 65) * 1.2 : 0.5 + rand(i + 65) * 1 * (0.6 + 0.6 * k)) * (mn / 400);
    light(g, bub, xx, yy, br * 4, 0.18);
    g.strokeStyle = hsla(wh + 15, 60, 92, 0.65);
    g.lineWidth = 0.7;
    g.beginPath();
    g.arc(xx, yy, br, 0, TAU);
    g.stroke();
    g.fillStyle = "rgba(255,255,255,0.9)";
    g.fillRect(xx - br * 0.5, yy - br * 0.6, Math.max(0.8, br * 0.5), Math.max(0.8, br * 0.5));
  }
  g.globalCompositeOperation = "source-over";
  g.restore();

  // 2c) Superfície inclinada e ondulando: clara no fundo (reflete a luz), menisco brilhante.
  g.save();
  const sg = g.createLinearGradient(0, ys - eS - Math.abs(tilt), 0, ys + eS + Math.abs(tilt));
  sg.addColorStop(0, hsla(wh + 5, 55, 84, 0.75 + 0.15 * breath));
  sg.addColorStop(0.55, hsla(wh, 65, 62, 0.55));
  sg.addColorStop(1, hsla(wh, 70, 50, 0.6));
  g.fillStyle = sg;
  g.beginPath();
  curve(1, 0, TAU, true);
  g.closePath();
  g.fill();
  // Sombra suave no vale da onda e brilho que escorrega pela crista (segue a inclinação).
  g.globalCompositeOperation = "lighter";
  const thSpec = 1.5 * Math.PI - 0.9 * (tilt / rS) * 4;
  blit(g, soft(wh + 10, 50, 85), surfX(thSpec, 0.55), surfY(thSpec, 0.55), rS * 0.6, eS * 0.55, 0.35 + 0.3 * breath);
  blit(g, soft(wh + 10, 30, 95), surfX(thSpec, 0.6), surfY(thSpec, 0.6), rS * 0.18, eS * 0.2, 0.5 + 0.3 * breath);
  g.globalCompositeOperation = "source-over";
  // Ondinhas concêntricas que acompanham a superfície.
  g.lineWidth = 1;
  for (let k = 1; k <= 3; k++) {
    const kk = (t * 0.18 * (1 + amp) + k / 3) % 1;
    g.strokeStyle = white((0.1 + 0.08 * breath) * Math.sin(kk * Math.PI));
    g.beginPath();
    curve(kk, 0, TAU, true);
    g.closePath();
    g.stroke();
  }
  // Menisco: linha clara na frente e no fundo onde a água encosta no vidro.
  g.lineWidth = 1.5;
  g.strokeStyle = hsla(wh + 10, 70, 92, 0.8);
  g.beginPath();
  curve(1, 0, Math.PI, true);
  g.stroke();
  g.lineWidth = 1;
  g.strokeStyle = white(0.45);
  g.beginPath();
  curve(1, Math.PI, TAU, true);
  g.stroke();
  // Respingos: quando a água bate num lado, joga gotinhas para cima que caem de volta.
  const ph = (t * om - Math.PI / 2) / Math.PI;
  const nn = Math.floor(ph);
  const age = ((ph - nn) * Math.PI) / om; // segundos desde o último "bate"
  if (age < 0.6) {
    const sd = nn % 2 === 0 ? 1 : -1; // lado mais alto: direita quando a inclinação é negativa
    const th0 = sd > 0 ? 0 : Math.PI;
    const ex = surfX(th0) - sd * 3;
    const ey = surfY(th0);
    g.fillStyle = hsla(wh + 10, 60, 92, 0.85 * (1 - age / 0.6) * Math.min(1, amp));
    for (let i = 0; i < 7; i++) {
      const vx = -sd * (10 + rand(nn * 7 + i) * 26);
      const vy = 22 + rand(nn * 7 + i + 3) * 30 * amp;
      const px = ex + vx * age;
      const py = ey - (vy * age - 260 * age * age) + (rand(i + 9) - 0.5) * eS;
      const r = (0.7 + rand(nn + i * 5) * 1.2) * (mn / 400);
      g.beginPath();
      g.arc(px, py, r, 0, TAU);
      g.fill();
    }
  }
  g.restore();

  // 2e) Fundo grosso de vidro: bloco que refrata a luz em faixas claras.
  g.save();
  g.beginPath();
  g.moveTo(cx - rxAt(yIB), yIB);
  g.lineTo(cx - rxB, yB);
  g.ellipse(cx, yB, rxB, eB, 0, Math.PI, 0, true);
  g.lineTo(cx + rxAt(yIB), yIB);
  g.ellipse(cx, yIB, rxAt(yIB) - wall, eAt(yIB), 0, 0, Math.PI, false);
  g.closePath();
  g.clip();
  const base = g.createLinearGradient(cx - rxB, 0, cx + rxB, 0);
  base.addColorStop(0, black(0.6));
  base.addColorStop(0.15, hsla(wh, 50, 70, 0.35));
  base.addColorStop(0.32, black(0.2));
  base.addColorStop(0.5, hsla(wh + 5, 60, 85, 0.55 * glow));
  base.addColorStop(0.68, black(0.2));
  base.addColorStop(0.85, hsla(wh, 50, 70, 0.35));
  base.addColorStop(1, black(0.6));
  g.fillStyle = base;
  g.fillRect(cx - rxT, yIB - eT * 2, rxT * 2, yB - yIB + eB * 3);
  g.globalCompositeOperation = "lighter";
  blit(g, soft(wh + 10, 60, 80), cx, yB + eB * 0.4, rxB * 0.9, eB * 1.1, 0.55 * glow);
  g.globalCompositeOperation = "source-over";
  g.restore();
  // Linha de luz no fundo de dentro e na borda de baixo (luz concentrada no vidro grosso).
  g.lineWidth = 1.2;
  g.strokeStyle = hsla(wh + 10, 60, 88, 0.6);
  g.beginPath();
  g.ellipse(cx, yIB, rxAt(yIB) - wall, eAt(yIB), 0, 0.1, Math.PI - 0.1);
  g.stroke();
  g.lineWidth = 2;
  g.strokeStyle = hsla(wh + 10, 70, 90, 0.55 * glow);
  g.beginPath();
  g.ellipse(cx, yB, rxB * 0.98, eB, 0, 0.25, Math.PI - 0.25);
  g.stroke();

  // 2f) Copo suando: névoa e gotinhas só onde a água gelada encosta (abaixo da linha d'água),
  // com borda macia; acima, quase nada.
  const hb = Math.round(wh / 10) * 10;
  const CH = H + eB;
  const rows = (img: HTMLCanvasElement, y0: number, y1: number, a: number) => {
    y0 = Math.max(yT, y0);
    y1 = Math.min(yT + CH, y1);
    if (y1 - y0 < 0.5 || a <= 0.01) return;
    g.globalAlpha = a;
    g.drawImage(img, 0, (y0 - yT) * s, img.width, (y1 - y0) * s, cx - rxT, y0, rxT * 2, y1 - y0);
    g.globalAlpha = 1;
  };
  g.drawImage(condensation("warm", rxT * 2, CH, rxT, rxB, eT, eB, s, hb), cx - rxT, yT, rxT * 2, CH);
  const cold = condensation("cold", rxT * 2, CH, rxT, rxB, eT, eB, s, hb);
  const wl = ys + eS * 0.2; // linha fria (média, não balança com a água)
  rows(cold, wl, yT + CH, 1);
  rows(cold, wl - 5, wl, 0.6);
  rows(cold, wl - 10, wl - 5, 0.32);
  rows(cold, wl - 16, wl - 10, 0.12);
  // Onde a água gelada encosta, o vidro embaça um pouco mais.
  const fz = g.createLinearGradient(0, wl - 6, 0, yB);
  fz.addColorStop(0, white(0));
  fz.addColorStop(0.06, white(0.035));
  fz.addColorStop(1, white(0.05));
  g.fillStyle = fz;
  g.beginPath();
  g.moveTo(cx - rxAt(wl - 6) + 1, wl - 6);
  g.lineTo(cx - rxB + 1, yB);
  g.ellipse(cx, yB, rxB - 1, eB, 0, Math.PI, 0, true);
  g.lineTo(cx + rxAt(wl - 6) - 1, wl - 6);
  g.closePath();
  g.fill();
  // Poucas gotas maiores escorrendo devagar, aos trancos, deixando um rastro limpo.
  const NS = 3;
  for (let i = 0; i < NS; i++) {
    const per = 12 + rand(i + 200) * 6;
    const u = (t / per + rand(i + 201)) % 1;
    const cyc = Math.floor(t / per + rand(i + 201));
    const th = (rand(i * 3.3 + cyc * 7.1) * 2 - 1) * 0.85;
    const y0 = lerp(wl + 4, Math.max(wl + 6, yIB - H * 0.18), rand(i * 1.9 + cyc * 3.7));
    const run = H * (0.15 + 0.25 * rand(i + cyc * 5.1));
    const steps = 4;
    const sv = u * steps;
    const d = (Math.floor(sv) + smooth(0.55, 1, sv - Math.floor(sv))) / steps;
    const yy = Math.min(yB - 3, y0 + d * run);
    const fade = smooth(0, 0.05, u) * (1 - smooth(0.9, 1, u));
    if (fade <= 0.01) continue;
    const xAt = (y: number) => cx + Math.sin(th) * rxAt(y) * 0.97 + Math.sin(y * 0.09 + i) * 1.2;
    const r = (2.8 + rand(i + 205) * 1.8) * (mn / 400) * Math.max(0.5, Math.cos(th));
    // Rastro: faixa mais limpa (sem gotinhas) com bordinha clara.
    if (yy - y0 > 2) {
      g.lineCap = "round";
      g.beginPath();
      for (let y = y0; y <= yy; y += 4) (y === y0 ? g.moveTo(xAt(y), y) : g.lineTo(xAt(y), y));
      g.lineTo(xAt(yy), yy);
      g.strokeStyle = hsla(wh, 50, 32, 0.45 * fade);
      g.lineWidth = r * 1.5;
      g.stroke();
      g.strokeStyle = white(0.18 * fade);
      g.lineWidth = 0.7;
      g.stroke();
      g.lineCap = "butt";
    }
    g.globalAlpha = fade;
    const x = xAt(yy);
    const dg = g.createRadialGradient(x, yy + r * 0.4, 0, x, yy + r * 0.2, r * 1.2);
    dg.addColorStop(0, hsla(wh, 50, 92, 0.9));
    dg.addColorStop(0.6, hsla(wh, 50, 60, 0.4));
    dg.addColorStop(1, black(0.4));
    g.fillStyle = dg;
    g.beginPath();
    g.moveTo(x, yy - r * 1.9);
    g.bezierCurveTo(x + r * 0.5, yy - r * 0.9, x + r, yy - r * 0.2, x + r, yy + r * 0.2);
    g.arc(x, yy + r * 0.2, r, 0, Math.PI);
    g.bezierCurveTo(x - r, yy - r * 0.2, x - r * 0.5, yy - r * 0.9, x, yy - r * 1.9);
    g.fill();
    g.fillStyle = white(0.95);
    g.beginPath();
    g.ellipse(x - r * 0.35, yy - r * 0.15, r * 0.2, r * 0.35, 0.3, 0, TAU);
    g.fill();
    g.globalAlpha = 1;
  }

  // 2g) Vidro da frente: reflexos verticais (Fresnel), contorno e a borda grossa da boca.
  g.globalCompositeOperation = "lighter";
  strip(-0.82, -0.6, yT + eT, yB - H * 0.02, white, 0.1);
  strip(-0.74, -0.68, yT + eT, yB - H * 0.05, white, 0.4 + 0.1 * breath);
  strip(0.62, 0.7, yT + eT, yB - H * 0.08, white, 0.16);
  strip(0.84, 0.88, yT + eT * 2, yB - H * 0.1, white, 0.3);
  strip(-0.95, -0.9, yT, yB, (a) => hsla(wh + 10, 60, 80, a), 0.3 * glow);
  strip(0.9, 0.95, yT, yB, (a) => hsla(wh + 10, 60, 80, a), 0.3 * glow);
  g.globalCompositeOperation = "source-over";
  g.lineWidth = 1.2;
  g.strokeStyle = black(0.6);
  g.beginPath();
  g.moveTo(cx - rxT, yT);
  g.lineTo(cx - rxB, yB);
  g.moveTo(cx + rxT, yT);
  g.lineTo(cx + rxB, yB);
  g.stroke();
  g.lineWidth = 0.8;
  g.strokeStyle = white(0.4);
  g.beginPath();
  g.moveTo(cx - rxT + 2, yT + 2);
  g.lineTo(cx - rxB + 2, yB);
  g.moveTo(cx + rxT - 2, yT + 2);
  g.lineTo(cx + rxB - 2, yB);
  g.stroke();
  // Boca do copo: anel de vidro grosso (borda de fora e de dentro), com brilho na frente.
  g.lineWidth = wall * 1.1;
  g.strokeStyle = white(0.14);
  g.beginPath();
  g.ellipse(cx, yT, rxT - wall * 0.5, eT - wall * 0.1, 0, 0, TAU);
  g.stroke();
  g.lineWidth = 1.3;
  g.strokeStyle = white(0.75);
  g.beginPath();
  g.ellipse(cx, yT, rxT, eT, 0, 0.05, Math.PI - 0.05);
  g.stroke();
  g.strokeStyle = white(0.5);
  g.beginPath();
  g.ellipse(cx, yT, rxT - wall, eT - wall * 0.2, 0, Math.PI + 0.1, TAU - 0.1);
  g.stroke();
  g.lineWidth = 1;
  g.strokeStyle = white(0.28);
  g.beginPath();
  g.ellipse(cx, yT, rxT, eT, 0, Math.PI, TAU);
  g.stroke();
  g.globalCompositeOperation = "lighter";
  blit(g, soft(wh + 10, 40, 92), cx - rxT * 0.55, yT + eT * 0.75, rxT * 0.3, eT * 0.35, 0.75 + 0.2 * breath);
  blit(g, soft(wh + 10, 40, 92), cx + rxT * 0.5, yT - eT * 0.8, rxT * 0.2, eT * 0.25, 0.4);
  // Friozinho subindo da boca ao inspirar (vapor de gelo).
  for (let i = 0; i < 5; i++) {
    const k = (t * 0.07 + rand(i + 300)) % 1;
    const x = cx + (rand(i + 301) - 0.5) * rxT * 1.2 + Math.sin(t * 0.4 + i) * rxT * 0.15 * k;
    const y = yT - k * H * 0.18;
    blit(g, soft(wh + 10, 25, 85), x, y, rxT * (0.3 + 0.4 * k), rxT * (0.18 + 0.25 * k),
      0.05 * (0.4 + breath) * Math.sin(k * Math.PI));
  }
  g.globalCompositeOperation = "source-over";
  g.setTransform(1, 0, 0, 1, 0, 0);

  // 3) Mesa: sombra de contato, reflexo do copo, e cáusticas (luz que atravessa a água).
  const mirror = yB + eB;
  // Reflexo: copo de cabeça para baixo, sumindo rápido (some antes da faixa do texto).
  // (meia resolução e só a parte de baixo do copo: o reflexo é macio e some rápido)
  const rfH = H * 0.45 + (by + bh - yB);
  const rw = Math.ceil(gw / 2);
  const rh = Math.ceil((rfH * s) / 2);
  if (!reflBuf) reflBuf = newCanvas(8, 8);
  if (reflBuf.width !== rw || reflBuf.height !== rh) {
    reflBuf.width = rw;
    reflBuf.height = rh;
  }
  const rg = reflBuf.getContext("2d")!;
  rg.globalCompositeOperation = "copy";
  rg.setTransform(1, 0, 0, -1, 0, rh);
  rg.drawImage(glassBuf, 0, ghh - rfH * s, gw, rfH * s, 0, 0, rw, rh);
  rg.setTransform(1, 0, 0, 1, 0, 0);
  rg.globalCompositeOperation = "destination-in";
  const fadeH = rh;
  const rf = rg.createLinearGradient(0, 0, 0, fadeH);
  rf.addColorStop(0, "rgba(0,0,0,0.3)");
  rf.addColorStop(0.4, "rgba(0,0,0,0.1)");
  rf.addColorStop(1, "rgba(0,0,0,0)");
  rg.fillStyle = rf;
  rg.fillRect(0, 0, rw, rh);
  rg.globalCompositeOperation = "source-over";
  ctx.drawImage(reflBuf, bx, mirror * 2 - (by + bh), bw, rfH);
  const sh = ctx.createRadialGradient(cx, yB, 0, cx, yB, rxB * 1.3);
  sh.addColorStop(0, "rgba(0,0,0,0.6)");
  sh.addColorStop(1, "rgba(0,0,0,0)");
  ctx.save();
  ctx.translate(cx, yB);
  ctx.scale(1, eB / rxB * 1.2);
  ctx.translate(-cx, -yB);
  ctx.fillStyle = sh;
  ctx.fillRect(cx - rxB * 1.4, yB - rxB * 1.4, rxB * 2.8, rxB * 2.8);
  ctx.restore();

  // Cáusticas: compostas num canvas pequeno, com borda macia, e somadas na mesa.
  if (!causBuf) causBuf = newCanvas(192, 96);
  const cg = causBuf.getContext("2d")!;
  cg.globalCompositeOperation = "copy";
  const cm = tint("causT", causticMask(), hsla(wh + 10, 80, 75, 1));
  const o1 = (t * 7) % 128;
  cg.globalAlpha = 1;
  cg.drawImage(cm, -o1, -20, 128, 128);
  cg.globalCompositeOperation = "lighter";
  cg.drawImage(cm, 128 - o1, -20, 128, 128);
  const o2 = (t * 5) % 160;
  cg.globalAlpha = 0.7;
  cg.drawImage(cm, o2 - 160, -40 + Math.sin(t * 0.5) * 6, 160, 160);
  cg.drawImage(cm, o2, -40 + Math.sin(t * 0.5) * 6, 160, 160);
  cg.globalAlpha = 1;
  cg.globalCompositeOperation = "destination-in";
  const em = cg.createRadialGradient(96, 40, 0, 96, 40, 96);
  em.addColorStop(0, "rgba(0,0,0,1)");
  em.addColorStop(0.45, "rgba(0,0,0,0.75)");
  em.addColorStop(1, "rgba(0,0,0,0)");
  cg.save();
  cg.scale(1, 0.5);
  cg.fillStyle = em;
  cg.fillRect(0, 0, 192, 192);
  cg.restore();
  cg.globalCompositeOperation = "source-over";
  ctx.globalCompositeOperation = "lighter";
  const cY = yB + eB * 2.6;
  blit(ctx, soft(wh + 5, 70, 60), cx, cY, rxB * 1.6, eB * 2.4, (0.3 + 0.2 * breath) * (0.6 + 0.4 * level));
  ctx.globalAlpha = (0.55 + 0.35 * breath) * (0.5 + 0.5 * level);
  ctx.drawImage(causBuf, cx - rxB * 1.5, cY - eB * 2.3, rxB * 3, eB * 3.6);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";

  // 4) O copo por cima de tudo.
  ctx.drawImage(glassBuf, bx, by, bw, bh);
  vignette(f, 0.4);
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
