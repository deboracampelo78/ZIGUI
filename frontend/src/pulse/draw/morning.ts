/**
 * Bom dia — cenas extras de amanhecer (a pessoa escolhe a cena no Pulso): Mar, Girassóis e Lago.
 *
 * Mesma luz do "Montanhas" (body.ts): madrugada pastel, sol pequeno e baixo, nada estourado.
 *
 * Desempenho (celular): tudo o que não se mexe (céu, nuvens, mar, campo, lago, píer...) é pintado
 * UMA vez por cor numa camada do tamanho EXATO da tela e colado 1:1 (sem escala, que custa caro).
 * O sol subindo usa duas versões da paisagem (começo e fim do amanhecer) misturadas pela
 * transparência. A cada quadro só entram peças pequenas: sol, brilhos na água, flores balançando
 * (faixas deslocadas em pixels inteiros), névoa (faixas que deslizam), aves.
 * Tudo determinístico (sem Math.random).
 */
import { fbm, hueNear, smooth } from "./body";
import { ease, glowSprite, hsla, lerp, light, rand, TAU, type Frame } from "./core";

type G = CanvasRenderingContext2D;
type C = HTMLCanvasElement;

const sq = (x: number) => x * x;

function newCanvas(w: number, h: number): C {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

// ===================== Camadas guardadas =====================

const layers = new Map<string, C>();
let layerPx = 0;
const LAYER_PX = 9_000_000; // ~36 MB no máximo
let clockT = NaN;
let spent = 0;
const BUDGET_MS = 4; // camadas "que podem esperar" só entram num quadro que ainda não pintou nada pesado

function frameStart(t: number) {
  if (t !== clockT) {
    clockT = t;
    spent = 0;
  }
}

/**
 * Camada pintada uma vez (em pixels de tela: `d` = densidade) e guardada. Se `optional` e o quadro
 * já gastou o orçamento de pintura, devolve null (pinta no próximo quadro).
 */
function baked(key: string, cw: number, ch: number, d: number, paint: (g: G, c: C) => void, optional = false): C | null {
  const hit = layers.get(key);
  if (hit) {
    layers.delete(key);
    layers.set(key, hit); // mais recente no fim (os antigos saem primeiro)
    return hit;
  }
  if (optional && spent > BUDGET_MS) return null;
  const t0 = performance.now();
  const c = newCanvas(cw * d, ch * d);
  const g = c.getContext("2d")!;
  g.setTransform(d, 0, 0, d, 0, 0);
  paint(g, c);
  rasterNow(c);
  keep(key, c);
  spent += performance.now() - t0;
  return c;
}

function keep(key: string, c: C) {
  layers.set(key, c);
  layerPx += c.width * c.height;
  for (const [k, v] of layers) {
    if (layerPx <= LAYER_PX) break;
    if (k === key) continue;
    layers.delete(k);
    layerPx -= v.width * v.height;
  }
}

/**
 * O navegador adia o desenho de verdade até a camada ser usada; copiar 1 pixel dela para um canvas
 * minúsculo força o trabalho a acontecer AGORA (sem ler pixels de volta), então cada etapa custa no
 * próprio quadro em vez de tudo de uma vez no quadro em que a camada aparece.
 */
let tiny: G | null = null;
function rasterNow(c: C) {
  if (!tiny) tiny = newCanvas(1, 1).getContext("2d")!;
  tiny.drawImage(c, 0, 0, 1, 1, 0, 0, 1, 1);
}

// Camadas grandes pintadas em etapas (uma por quadro), para a troca de cor não engasgar.
const partial = new Map<string, { c: C; g: G; i: number }>();
const lastDone = new Map<string, C>(); // última camada pronta de cada "papel" (reserva enquanto a nova pinta)
let lastScene = "";

/**
 * Camada de fundo em etapas. Se já existe uma reserva do mesmo papel (`role`), pinta só uma etapa
 * por quadro e devolve a reserva até terminar (na troca de cor, a cor nova entra quase transparente,
 * então a reserva não aparece). Sem reserva, pinta tudo de uma vez — a menos que `mayLag` (camada ainda
 * invisível, ex.: a versão "sol alto" no começo da sessão), que pode chegar alguns quadros depois.
 */
function stagedLayer(role: string, key: string, w: number, h: number, d: number, stages: ((g: G, c: C) => void)[], mayLag = false): C | null {
  const scene = role.split("|")[0];
  if (scene !== lastScene) {
    // Outra cena: as reservas da anterior não servem mais (libera memória).
    lastDone.clear();
    partial.clear();
    lastScene = scene;
  }
  const hit = layers.get(key);
  if (hit) {
    layers.delete(key);
    layers.set(key, hit);
    lastDone.set(role, hit);
    return hit;
  }
  const spare = lastDone.get(role);
  const fits = !!spare && spare.width === Math.ceil(w * d) && spare.height === Math.ceil(h * d);
  const canWait = fits || mayLag;
  const fallback = fits ? spare! : null;
  if (canWait && spent > BUDGET_MS) return fallback;
  let p = partial.get(key);
  if (!p) {
    if (partial.size > 4) partial.clear();
    const c = newCanvas(w * d, h * d);
    const g = c.getContext("2d")!;
    g.setTransform(d, 0, 0, d, 0, 0);
    p = { c, g, i: 0 };
    partial.set(key, p);
  }
  do {
    const t0 = performance.now();
    p.g.save();
    stages[p.i](p.g, p.c);
    p.g.restore();
    rasterNow(p.c);
    p.i++;
    spent += performance.now() - t0;
  } while (p.i < stages.length && (!canWait || spent <= BUDGET_MS));
  if (p.i < stages.length) return fallback;
  partial.delete(key);
  keep(key, p.c);
  lastDone.set(role, p.c);
  return p.c;
}

const dens = (ctx: G) => Math.min(1.5, ctx.getTransform().a || 1);
const qh = (hue: number) => Math.round(hue / 2) * 2;

/** Cola uma camada 1:1 com os pixels da tela (rápido). Se a escala não bate, cai no desenho escalado. */
function put(ctx: G, c: C | null, x: number, y: number, d: number, alpha = 1) {
  if (!c || alpha <= 0.004) return;
  const m = ctx.getTransform();
  ctx.globalAlpha = Math.min(1, alpha);
  if (Math.abs(m.a - d) < 1e-3 && Math.abs(m.d - d) < 1e-3 && m.b === 0 && m.c === 0) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(c, Math.round(m.e + x * d), Math.round(m.f + y * d));
    ctx.setTransform(m);
  } else {
    ctx.drawImage(c, x, y, c.width / d, c.height / d);
  }
  ctx.globalAlpha = 1;
}

// ---------- Máscaras de ruído (independentes da cor; feitas uma vez) ----------
const maps = new Map<string, C[]>();
function alphaMaps(key: string, W: number, H: number, n: number, fn: (u: number, v: number, o: Float32Array) => void): C[] {
  let m = maps.get(key);
  if (m) return m;
  const cs: C[] = [];
  const imgs: ImageData[] = [];
  for (let k = 0; k < n; k++) {
    const c = newCanvas(W, H);
    cs.push(c);
    imgs.push(c.getContext("2d")!.createImageData(W, H));
  }
  const o = new Float32Array(n);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      o.fill(0);
      fn((x + 0.5) / W, (y + 0.5) / H, o);
      const i = (y * W + x) * 4;
      for (let k = 0; k < n; k++) {
        const dd = imgs[k].data;
        dd[i] = dd[i + 1] = dd[i + 2] = 255;
        dd[i + 3] = Math.max(0, Math.min(1, o[k])) * 255;
      }
    }
  }
  for (let k = 0; k < n; k++) cs[k].getContext("2d")!.putImageData(imgs[k], 0, 0);
  m = cs;
  maps.set(key, m);
  return m;
}

/** Máscara pintada de uma cor (canvas de rascunho reaproveitado: use na hora). */
let scratchC: C | null = null;
function tinted(mask: C, color: string): C {
  if (!scratchC) scratchC = newCanvas(mask.width, mask.height);
  const c = scratchC;
  if (c.width !== mask.width || c.height !== mask.height) {
    c.width = mask.width;
    c.height = mask.height;
  }
  const g = c.getContext("2d")!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = "copy";
  g.drawImage(mask, 0, 0);
  g.globalCompositeOperation = "source-in";
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = "source-over";
  return c;
}

/** Repete uma textura na horizontal (só na hora de pintar camadas). */
function tileH(g: G, img: C, shift: number, y: number, tw: number, th: number, alpha: number, w: number) {
  if (alpha <= 0.005) return;
  g.globalAlpha = Math.min(1, alpha);
  let x = (((shift % tw) + tw) % tw) - tw;
  for (; x < w; x += tw) g.drawImage(img, x, y, tw, th);
  g.globalAlpha = 1;
}

// ---------- Brilhos macios (sprites pequenos) ----------
const glows = new Map<string, C>();
function glow(hue: number, sat: number, l: number): C {
  const key = `${Math.round(hue / 3) * 3}|${sat}|${l}`;
  let c = glows.get(key);
  if (!c) {
    if (glows.size > 60) glows.clear();
    c = newCanvas(128, 128);
    const g = c.getContext("2d")!;
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (let i = 0; i <= 12; i++) {
      const r = i / 12;
      const a = (0.6 * Math.exp(-r * 6) + 0.4 * (1 - r) * (1 - r)) * (1 - r * r * r);
      gr.addColorStop(r, hsla(Math.round(hue / 3) * 3, sat, l + (100 - l) * 0.45 * Math.exp(-r * 10), a));
    }
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    glows.set(key, c);
  }
  return c;
}
function blob(ctx: G, img: C, x: number, y: number, rx: number, ry: number, alpha: number) {
  if (alpha <= 0.005 || rx <= 0.3 || ry <= 0.3) return;
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.drawImage(img, x - rx, y - ry, rx * 2, ry * 2);
  ctx.globalAlpha = 1;
}

/** Elipse como sub-caminho separado (sem a linha que liga ao ponto anterior). */
function oval(p: Path2D, x: number, y: number, rx: number, ry: number) {
  p.moveTo(x + rx, y);
  p.ellipse(x, y, rx, ry, 0, 0, TAU);
}

const paths = new Map<string, Path2D>();
function cachedPath(key: string, build: (p: Path2D) => void) {
  let p = paths.get(key);
  if (!p) {
    if (paths.size > 60) paths.clear();
    p = new Path2D();
    build(p);
    paths.set(key, p);
  }
  return p;
}

// ===================== Céu de madrugada (comum às três cenas) =====================

function palette(hue: number, r: number) {
  const hH = hueNear(300, hue); // cor escolhida, alcançada pelo lado rosa (nunca pelo verde)
  const pink = hueNear(280, hue - 25);
  const peach = hueNear(hH, 28);
  return { hH, pink, peach, sun: hH + lerp(-6, 14, r) };
}

/** Nuvens finas (mesma receita do "Montanhas"): ilhas recortadas + parte de baixo iluminada. */
function cloudMaps() {
  const strat = (u: number, v: number) => {
    if (v <= 0 || v >= 1) return 0;
    const env = Math.pow(Math.sin(Math.PI * v), 0.9);
    const cover = fbm(u * 3, 0.5, 3, 1, 3, 25);
    const n = fbm(u * 8, v * 4, 8, 4, 5, 21);
    return smooth(0, 0.32, n + env * (0.2 + 0.8 * cover) - 0.92) * (0.55 + 0.45 * n);
  };
  return alphaMaps("clouds", 384, 96, 2, (u, v, o) => {
    const s = strat(u, v);
    o[0] = s;
    o[1] = s > 0.002 ? s * (0.25 + 0.75 * smooth(0.35, 0.85, v)) * (1 - 0.6 * Math.min(1, strat(u, v + 0.06) * 1.5)) : 0;
  });
}

interface Sky {
  hy: number; // linha do horizonte (fim do céu)
  sx: number;
  sy: number;
  r: number; // 0 = madrugada, 0.85 = sol já nascido
  hue: number;
  clouds: [number, number, number, number, number][]; // y, altura, largura do ladrilho, deslocamento, força
}

function paintSky(g: G, w: number, h: number, s: Sky) {
  const { hy, sx, sy, r, hue } = s;
  const P = palette(hue, r);
  const gr = g.createLinearGradient(0, 0, 0, hy);
  gr.addColorStop(0, hsla(lerp(238, 226, r), 34, lerp(4, 10, r), 1));
  gr.addColorStop(0.3, hsla(lerp(252, 240, r), 26, lerp(8, 18, r), 1));
  gr.addColorStop(0.6, hsla(lerp(275, lerp(P.pink, 270, 0.4), r), lerp(24, 30, r), lerp(13, 31, r), 1));
  gr.addColorStop(0.84, hsla(lerp(lerp(300, P.hH, 0.6), lerp(P.hH, P.peach, 0.35), r), lerp(32, 40, r), lerp(21, 39, r), 1));
  gr.addColorStop(1, hsla(lerp(P.hH + 8, lerp(P.hH, P.peach, 0.7), r), lerp(40, 46, r), lerp(29, 47, r), 1));
  g.fillStyle = gr;
  g.fillRect(0, 0, w, hy + 1);

  // Estrelas que somem com o dia.
  if (r < 0.6) {
    const a = 0.75 * (1 - r) * (1 - r);
    for (let i = 0; i < 70; i++) {
      const z = rand(i + 37);
      g.fillStyle = hsla(220, 30, 88, a * (0.2 + 0.6 * z));
      g.beginPath();
      g.arc(rand(i + 11) * w, rand(i + 23) * hy * 0.6, 0.4 + 0.8 * z, 0, TAU);
      g.fill();
    }
  }

  g.save();
  g.beginPath();
  g.rect(0, 0, w, hy + 1);
  g.clip();
  // Nuvens finas, iluminadas por baixo.
  const [mask, under] = cloudMaps();
  const body = hsla(lerp(262, hueNear(262, hue + 330), r), 20, lerp(11, 28, r), 1);
  const lit = hsla(lerp(hueNear(P.hH, P.pink + 10), lerp(P.hH, P.peach, 0.5) + 8, r), 48, lerp(40, 62, r), 1);
  for (const [by, bh, tw, shift, k] of s.clouds) {
    tileH(g, tinted(mask, body), shift * w, h * by, w * tw, h * bh, 0.8 * k, w);
    tileH(g, tinted(under, lit), shift * w, h * by, w * tw, h * bh, (0.18 + 0.34 * r) * k, w);
  }
  // Clarão do horizonte e halo largo do sol (a luz chega antes do sol).
  g.globalCompositeOperation = "lighter";
  const hb = g.createLinearGradient(0, hy - h * 0.16, 0, hy);
  hb.addColorStop(0, hsla(P.peach, 50, 55, 0));
  hb.addColorStop(1, hsla(lerp(P.hH, P.peach, 0.5), 48, 52, 0.06 + 0.07 * r));
  g.fillStyle = hb;
  g.fillRect(0, hy - h * 0.16, w, h * 0.16 + 1);
  g.save();
  g.translate(sx, sy);
  g.scale(1.6, 1);
  const R = Math.max(w, h) * 0.5;
  const hg = g.createRadialGradient(0, 0, 0, 0, 0, R);
  hg.addColorStop(0, hsla(P.sun + 10, 52, 58, 0.15 + 0.07 * r));
  hg.addColorStop(0.1, hsla(P.sun + 8, 50, 54, 0.09 + 0.04 * r));
  hg.addColorStop(0.4, hsla(P.hH + 5, 45, 50, 0.035 + 0.025 * r));
  hg.addColorStop(1, hsla(P.hH, 40, 50, 0));
  g.fillStyle = hg;
  g.fillRect(-R, -R, 2 * R, 2 * R);
  g.restore();
  g.globalCompositeOperation = "source-over";
  g.restore();
}

/** Escurece a faixa de baixo (onde ficam o texto e os botões). */
function uiShade(g: G, w: number, h: number, from = 0.68, a = 0.5) {
  const ug = g.createLinearGradient(0, h * from, 0, h);
  ug.addColorStop(0, "rgba(6,4,14,0)");
  ug.addColorStop(0.45, `rgba(6,4,14,${a * 0.75})`);
  ug.addColorStop(1, `rgba(6,4,14,${a})`);
  g.fillStyle = ug;
  g.fillRect(0, h * from, w, h * (1 - from) + 1);
}

/** Sol: disco com borda mais quente, achatado perto do horizonte. */
function sunDisk(ctx: G, x: number, y: number, R: number, sunHue: number, r: number, squash: number) {
  const dg = ctx.createRadialGradient(x - R * 0.12, y - R * 0.12, 0, x, y, R);
  dg.addColorStop(0, hsla(sunHue + 22, 75, 84, 1));
  dg.addColorStop(0.7, hsla(sunHue + 14, 70, lerp(70, 77, r), 1));
  dg.addColorStop(1, hsla(sunHue + 4, 60, lerp(58, 66, r), 0.9));
  ctx.fillStyle = dg;
  ctx.beginPath();
  ctx.ellipse(x, y, R, R * squash, 0, 0, TAU);
  ctx.fill();
}

/** Halo do sol que respira (pequeno, por quadro; o halo largo já está na camada do céu). */
function sunHalo(ctx: G, x: number, y: number, sr: number, sunHue: number, breath: number, k: number) {
  ctx.globalCompositeOperation = "lighter";
  blob(ctx, glow(sunHue + 6, 55, 58), x, y, sr * (8 + 1.2 * breath), sr * (6.5 + 1 * breath), (0.07 + 0.05 * breath) * (0.6 + 0.4 * k));
  blob(ctx, glow(sunHue + 10, 60, 62), x, y, sr * (3.2 + 0.5 * breath), sr * (3.2 + 0.5 * breath), 0.26 + 0.09 * breath);
  ctx.globalCompositeOperation = "source-over";
}

/** Ave em voo (duas curvas), batendo as asas de vez em quando. */
function bird(ctx: G, x: number, y: number, s: number, flap: number) {
  const up = flap * s * 0.55;
  ctx.moveTo(x - s, y - up);
  ctx.quadraticCurveTo(x - s * 0.45, y - s * 0.35 - up * 0.4, x, y);
  ctx.quadraticCurveTo(x + s * 0.45, y - s * 0.35 - up * 0.4, x + s, y - up);
}
function birds(ctx: G, w: number, t: number, n: number, y0: number, y1: number, seed: number, color: string) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.3;
  ctx.lineCap = "round";
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const sp = 6 + 5 * rand(seed + i);
    const x = ((rand(seed + i * 3) * (w + 120) + t * sp) % (w + 120)) - 60;
    const y = lerp(y0, y1, rand(seed + i * 5)) + Math.sin(t * 0.35 + i * 2) * 5;
    const s = 4 + 3 * rand(seed + i * 7);
    const flapOn = Math.max(0, Math.sin(t * 0.45 + i * 1.7));
    bird(ctx, x, y, s, Math.sin(t * (6 + 2 * rand(seed + i)) + i) * flapOn + 0.25);
  }
  ctx.stroke();
}

/** Progresso do amanhecer: r (0..0.85, como no "Montanhas") e k (0..1). */
function dawn(progress: number) {
  const r = ease(progress * 1.1) * 0.85;
  return { r, k: r / 0.85 };
}

// =====================================================================================
// 1) MAR — sol nascendo sobre o mar calmo
// =====================================================================================

const SEA_CLOUDS: Sky["clouds"] = [
  [0.1, 0.11, 1.5, 0.13, 0.9],
  [0.22, 0.08, 1.2, 0.57, 1],
  [0.33, 0.055, 1.0, 0.21, 1],
  [0.44, 0.035, 0.8, 0.77, 0.75],
];

function seaGeo(w: number, h: number) {
  const mn = Math.min(w, h);
  const sr = mn * 0.05;
  const hy = Math.round(h * 0.585);
  return { hy, sx: w * 0.5, sr, sy0: hy + sr * 0.3, sy1: hy - h * 0.085 };
}

/** Ondulações em perspectiva (claras = refletem o céu; escuras = vales) e o caminho de brilho do sol. */
function seaMaps() {
  return alphaMaps("sea", 320, 240, 3, (u, v, o) => {
    const z = 1 / (v + 0.035);
    const X = (u - 0.5) * z * 1.2;
    const q = (v + 0.035) / 1.035;
    const fh = 22.5 * q * q; // altura de uma onda, em pixels da máscara (evita serrilhado ao longe)
    const c1 = smooth(1, 3.5, fh);
    const c2 = smooth(1, 3.5, fh * 5.5) * (1 - 0.7 * c1);
    let n1 = 0.5;
    let slope = 0;
    if (c1 > 0.01) {
      // Luz direcional: a face da onda virada para nós reflete o céu claro; a de trás fica escura.
      n1 = fbm(X * 2.6, z * 12, 1e6, 1e6, 3, 41);
      slope = fbm(X * 2.6, z * 12 + 0.3, 1e6, 1e6, 3, 41) - n1;
    }
    const n2 = fbm(X * 0.9, z * 2.2, 1e6, 1e6, 3, 47);
    o[0] = c1 * smooth(0.02, 0.13, slope) * (0.55 + 0.6 * n1) + c2 * 0.6 * smooth(0.55, 0.75, n2);
    o[1] = c1 * 0.95 * smooth(-0.01, -0.11, slope) + c2 * 0.5 * smooth(0.45, 0.25, n2);
    const env = Math.exp(-sq((u - 0.5) / (0.025 + 0.25 * v))) * smooth(0, 0.025, v);
    o[2] = env * (c1 * smooth(0.56, 0.8, n1) + (1 - c1) * 0.5 * (0.55 + 0.45 * smooth(0.4, 0.7, n2)));
  });
}

const SH_U0 = 0.14;
const SH_U1 = 0.86;
const SH_V1 = 0.52;
/** Duas máscaras de cintilação no caminho do sol (alternam = a água brilha "viva"). */
function shimmerMap(k: number) {
  // Uma máscara por vez (cada uma fica pronta num quadro diferente).
  return alphaMaps(`seaSh${k}`, 288, 180, 1, (a, b, o) => {
    const u = lerp(SH_U0, SH_U1, a);
    const v = b * SH_V1;
    const z = 1 / (v + 0.035);
    const X = (u - 0.5) * z * 1.2;
    const q = (v + 0.035) / 1.035;
    const c = smooth(1, 3, 18 * q * q);
    const env = Math.exp(-sq((u - 0.5) / (0.02 + 0.22 * v))) * smooth(0, 0.02, v) * (1 - smooth(0.4, SH_V1, v));
    if (env < 0.003) return;
    const nA = c > 0.01 ? fbm(X * 5.5, z * 20, 1e6, 1e6, 3, 51 + k * 6) : 0.5;
    const nF = c < 0.99 ? fbm(X * 1.5, z * 3, 1e6, 1e6, 2, 53 + k * 6) : 0.5;
    o[0] = env * (c * smooth(0.6, 0.8, nA) + (1 - c) * 0.6 * smooth(0.5, 0.7, nF));
  })[0];
}

function paintSeaBack(g: G, w: number, h: number, hue: number, r: number, stage: number) {
  const S = seaGeo(w, h);
  const { hy, sx } = S;
  const sy = lerp(S.sy0, S.sy1, r / 0.85);
  if (stage === 0) return paintSky(g, w, h, { hy, sx, sy, r, hue, clouds: SEA_CLOUDS });
  const P = palette(hue, r);
  const H = h - hy;
  const gr = g.createLinearGradient(0, hy, 0, h);
  gr.addColorStop(0, hsla(lerp(P.hH + 6, lerp(P.hH, P.peach, 0.6), r), lerp(34, 42, r), lerp(24, 43, r), 1));
  gr.addColorStop(0.05, hsla(lerp(290, lerp(P.hH, 280, 0.5), r), 28, lerp(16, 27, r), 1));
  gr.addColorStop(0.25, hsla(lerp(268, 262, r), 26, lerp(10, 16, r), 1));
  gr.addColorStop(0.6, hsla(250, 28, lerp(6, 9, r), 1));
  gr.addColorStop(1, hsla(245, 30, 4, 1));
  g.fillStyle = gr;
  g.fillRect(0, hy, w, H);
  const [lightM, darkM, glitM] = seaMaps();
  g.globalAlpha = 0.65;
  g.drawImage(tinted(darkM, hsla(250, 35, 4, 1)), 0, hy, w, H);
  g.globalAlpha = 0.3 + 0.12 * r;
  g.drawImage(tinted(lightM, hsla(lerp(285, P.hH, 0.5), 32, lerp(32, 52, r), 1)), 0, hy, w, H);
  g.globalAlpha = 1;
  g.globalCompositeOperation = "lighter";
  // Reflexo do clarão do céu, esticado na vertical.
  g.save();
  g.translate(sx, hy);
  g.scale(1, 3.2);
  const R = w * 0.32;
  const rg = g.createRadialGradient(0, 0, 0, 0, 0, R);
  rg.addColorStop(0, hsla(P.sun + 8, 55, 55, 0.16 + 0.12 * r));
  rg.addColorStop(0.4, hsla(P.sun + 5, 50, 50, 0.05 + 0.04 * r));
  rg.addColorStop(1, hsla(P.hH, 45, 50, 0));
  g.fillStyle = rg;
  g.fillRect(-R, 0, 2 * R, R);
  g.restore();
  // Caminho de luz do sol na água.
  g.globalAlpha = 0.2 + 0.38 * r;
  g.drawImage(tinted(glitM, hsla(P.sun + 16, 70, 72, 1)), 0, hy, w, H);
  g.globalAlpha = 1;
  // Linha do horizonte acesa.
  g.fillStyle = hsla(P.peach, 50, 62, 0.1 + 0.08 * r);
  g.fillRect(0, hy - 0.5, w, 1.2);
  g.globalCompositeOperation = "source-over";
  uiShade(g, w, h, 0.68, 0.5);
}

function seaShimmer(w: number, h: number, d: number, k: number) {
  const { hy } = seaGeo(w, h);
  const cw = w * (SH_U1 - SH_U0);
  const ch = h * 0.8 - hy;
  return baked(`seaSh${k}|${w}x${h}@${d}`, cw, ch, d, (g) => {
    g.drawImage(tinted(shimmerMap(k), hsla(36, 80, 76, 1)), 0, 0, cw, ch);
  }, true);
}

function boatSprite(d: number) {
  return baked(`boat@${d}`, 22, 30, d, (g) => {
    g.fillStyle = hsla(262, 25, 12, 1);
    g.beginPath();
    g.moveTo(2, 25);
    g.lineTo(20, 25);
    g.lineTo(17, 28.5);
    g.lineTo(5, 28.5);
    g.closePath();
    g.fill();
    g.fillRect(10.6, 2, 0.9, 23.5);
    g.fillStyle = hsla(268, 18, 22, 1);
    g.beginPath();
    g.moveTo(11.8, 3);
    g.lineTo(18.5, 24);
    g.lineTo(11.8, 24);
    g.closePath();
    g.moveTo(10.3, 5.5);
    g.lineTo(10.3, 24);
    g.lineTo(4, 24);
    g.closePath();
    g.fill();
    // Borda acesa pelo sol (que está à direita do barco).
    g.strokeStyle = hsla(28, 60, 70, 0.55);
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(11.8, 3);
    g.lineTo(18.5, 24);
    g.stroke();
  });
}

/** Bom dia — Mar: o sol nasce sobre o mar calmo; ondulações em perspectiva e caminho de luz na água. */
export function sunriseSea(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  frameStart(t);
  const d = dens(ctx);
  const q = qh(hue);
  const { r, k } = dawn(progress);
  const S = seaGeo(w, h);
  const { hy, sx, sr } = S;
  const sy = lerp(S.sy0, S.sy1, k);
  const P = palette(q, r);

  const E = stagedLayer("sea|E", `seaB0|${q}|${w}x${h}@${d}`, w, h, d, [0, 1].map((st) => (g: G) => paintSeaBack(g, w, h, q, 0, st)));
  const L = stagedLayer("sea|L", `seaB1|${q}|${w}x${h}@${d}`, w, h, d, [0, 1].map((st) => (g: G) => paintSeaBack(g, w, h, q, 0.85, st)), k < 0.05);
  put(ctx, E, 0, 0, d);
  put(ctx, L, 0, 0, d, k);

  // Sol (cortado pelo horizonte).
  sunHalo(ctx, sx, sy, sr, P.sun, breath, k);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, hy);
  ctx.clip();
  sunDisk(ctx, sx, sy, sr * (1 + 0.03 * breath), P.sun, r, lerp(0.86, 1, k));
  ctx.restore();

  // Brilho do sol na água: reflexo logo abaixo, cintilação e faíscas.
  ctx.globalCompositeOperation = "lighter";
  const near = 1 - 0.5 * k; // reflexo mais forte com o sol baixo
  blob(ctx, glow(P.sun + 12, 65, 66), sx, hy + sr * 0.35, sr * 1.8, sr * 0.42, (0.32 + 0.14 * breath) * near);
  blob(ctx, glow(P.sun + 10, 60, 60), sx, hy + h * 0.07, sr * 1.3, h * 0.08, (0.08 + 0.06 * breath) * (0.6 + 0.4 * k));
  const sw = (0.3 + 0.7 * k) * (0.75 + 0.35 * breath);
  const ph = 0.5 + 0.5 * Math.sin(t * 1.7);
  put(ctx, seaShimmer(w, h, d, 0), w * SH_U0 + Math.sin(t * 0.45) * 5, hy, d, sw * (0.2 + 0.4 * ph));
  put(ctx, seaShimmer(w, h, d, 1), w * SH_U0 + Math.sin(t * 0.37 + 2) * 5, hy, d, sw * (0.2 + 0.4 * (1 - ph)));
  const spark = glowSprite(q + 30, 82, 50);
  const yMax = h * 0.78;
  for (let i = 0; i < 40; i++) {
    const phase = t * (0.7 + rand(i) * 1.1) + rand(i + 9) * TAU;
    const cyc = Math.floor(phase / TAU);
    const fl = Math.pow(Math.max(0, Math.sin(phase)), 6);
    if (fl < 0.02) continue;
    const v = Math.pow(rand(i * 7.1 + cyc * 13.3), 1.7) * ((yMax - hy) / (h - hy));
    const gx = (rand(i * 3.3 + cyc * 5.1) + rand(i * 1.7 + cyc * 2.9) + rand(i * 9.1 + cyc) - 1.5) * 0.9;
    const x = sx + gx * (0.025 + 0.25 * v) * w;
    const y = hy + 1 + v * (h - hy);
    light(ctx, spark, x, y, (1.5 + 9 * v) * (0.85 + 0.3 * breath), fl * (0.35 + 0.45 * k) * (0.8 + 0.3 * breath));
  }
  ctx.globalCompositeOperation = "source-over";

  // Veleiro ao longe (deriva devagar) e seu reflexo.
  const boat = boatSprite(d);
  if (boat) {
    const bx = w * (0.17 + 0.05 * progress);
    const bob = Math.sin(t * 0.9) * 0.35;
    put(ctx, boat, bx - 11, hy - 27.5 + bob, d, 0.92);
    ctx.save();
    ctx.translate(bx, hy + 1.2);
    ctx.scale(1, -0.55);
    ctx.globalAlpha = 0.22;
    ctx.drawImage(boat, -11, -27.5 + bob, 22, 30);
    ctx.restore();
    ctx.globalAlpha = 1;
  }
  // Gaivotas.
  birds(ctx, w, t, 3, h * 0.2, h * 0.38, 401, hsla(262, 22, 14, 0.7));
}

// =====================================================================================
// 2) GIRASSÓIS — campo de girassóis ao amanhecer
// =====================================================================================

const FIELD_CLOUDS: Sky["clouds"] = [
  [0.09, 0.12, 1.5, 0.41, 0.9],
  [0.2, 0.085, 1.2, 0.09, 1],
  [0.3, 0.06, 1.0, 0.63, 1],
  [0.4, 0.04, 0.85, 0.33, 0.8],
];

function fieldGeo(w: number, h: number) {
  const mn = Math.min(w, h);
  const sr = mn * 0.05;
  return { sx: w * 0.28, sr, sy0: h * 0.516, sy1: h * 0.44, hy: Math.round(h * 0.545) };
}
/** Colinas ao longe (0 = a mais distante). */
function fieldRidge(w: number, h: number, x: number, i: number) {
  const u = x / w;
  if (i === 0) return h * (0.505 - 0.018 * (0.55 * Math.sin(u * 4.3 + 0.6) + 0.45 * Math.sin(u * 10.1 + 2.3)));
  return h * (0.528 - 0.01 * (0.5 * Math.sin(u * 3.1 + 2.0) + 0.5 * Math.sin(u * 7.7 + 0.4)));
}
function ridgePath(w: number, h: number, i: number) {
  return cachedPath(`fr${i}|${w}x${h}`, (p) => {
    p.moveTo(-2, h * 0.6);
    for (let x = -2; x <= w + 4; x += 3) p.lineTo(x, fieldRidge(w, h, x, i));
    p.lineTo(w + 4, h * 0.6);
    p.closePath();
    if (i === 1) {
      // Árvores redondas e alguns choupos na crista (longe do sol, para não cortá-lo).
      const G = fieldGeo(w, h);
      for (let j = 0; j < 40; j++) {
        const x = rand(j * 3 + 900) * w;
        if (Math.abs(x - G.sx) < G.sr * 3.5) continue;
        const y = fieldRidge(w, h, x, 1);
        const s = (2.5 + 4.5 * rand(j + 950)) * (h / 860);
        if (rand(j + 970) < 0.25) oval(p, x, y - s * 1.6, s * 0.55, s * 2);
        else {
          oval(p, x, y - s * 0.7, s, s * 0.9);
          oval(p, x + s * 0.7, y - s * 0.4, s * 0.7, s * 0.6);
        }
      }
    }
  });
}
/** O campo (da colina mais próxima para baixo, até onde já é escuro). */
function fieldLandPath(w: number, h: number) {
  return cachedPath(`fland|${w}x${h}`, (p) => {
    p.moveTo(-2, h * 0.9);
    for (let x = -2; x <= w + 4; x += 4) p.lineTo(x, fieldRidge(w, h, x, 1) + 1);
    p.lineTo(w + 4, h * 0.9);
    p.closePath();
  });
}
/** Recorte do céu perto do sol (o sol nasce atrás das colinas). */
function fieldSunClip(w: number, h: number) {
  const G = fieldGeo(w, h);
  return cachedPath(`fclip|${w}x${h}`, (p) => {
    const x0 = G.sx - G.sr * 1.6;
    const x1 = G.sx + G.sr * 1.6;
    p.moveTo(x0, 0);
    p.lineTo(x1, 0);
    for (let x = x1; x >= x0 - 0.01; x -= 1.5) p.lineTo(x, Math.min(fieldRidge(w, h, x, 0), fieldRidge(w, h, x, 1)));
    p.closePath();
  });
}

const PETAL_N = 21;
/**
 * Girassol de 3/4, virado para a esquerda (para o sol): costas verdes, duas coroas de pétalas e
 * miolo com sementes em espiral (ângulo de ouro). `lit` < 1 deixa mais na sombra/névoa.
 */
function sunflower(g: G, x: number, y: number, R: number, face: number, rot: number, seeds: number, lit: number, seed: number) {
  const ang = face * 1.15;
  const sx = Math.cos(ang);
  const depth = R * 0.3 * Math.sin(ang);
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  // Costas (sépalas verdes) aparecendo à direita.
  g.fillStyle = hsla(82, 32, 15 * lit + 3, 1);
  g.beginPath();
  g.ellipse(depth * 0.9, R * 0.04, R * 0.5 * sx + depth * 0.55, R * 0.56, 0, 0, TAU);
  g.fill();
  if (seeds > 0) {
    g.fillStyle = hsla(86, 30, 20 * lit + 3, 1);
    g.beginPath();
    for (let i = 0; i < 9; i++) {
      const a = -1.2 + (i / 8) * 2.4;
      const bx = depth * 0.9 + Math.cos(a) * (R * 0.5 * sx + depth * 0.5);
      const by = Math.sin(a) * R * 0.55;
      g.moveTo(bx - R * 0.05, by - R * 0.06);
      g.lineTo(bx + Math.cos(a) * R * 0.2, by + Math.sin(a) * R * 0.14);
      g.lineTo(bx - R * 0.05, by + R * 0.06);
    }
    g.fill();
  }
  g.scale(sx, 1);
  // Luz vindo da esquerda (sol baixo): pétalas da esquerda translúcidas e quentes.
  const lg = (l0: number, l1: number, l2: number) => {
    const gr = g.createLinearGradient(-R, -R * 0.3, R, R * 0.3);
    gr.addColorStop(0, hsla(46, 88, l0 * lit, 1));
    gr.addColorStop(0.5, hsla(42, 82, l1 * lit, 1));
    gr.addColorStop(1, hsla(34, 72, l2 * lit, 1));
    return gr;
  };
  const petals = (n: number, off: number, r0: number, rl: number, wd: number, s: number) => {
    g.beginPath();
    for (let i = 0; i < n; i++) {
      const a = off + (i / n) * TAU + (rand(s + i) - 0.5) * 0.12;
      const r1 = R * (rl + 0.12 * rand(s + i * 3));
      const ww = R * wd * (0.85 + 0.3 * rand(s + i * 5));
      const c = Math.cos(a);
      const si = Math.sin(a);
      const m = (r0 + r1) * 0.5;
      g.moveTo(c * r0, si * r0);
      g.quadraticCurveTo(c * m - si * ww, si * m + c * ww, c * r1, si * r1 + R * 0.04 * rand(s + i * 7));
      g.quadraticCurveTo(c * m + si * ww, si * m - c * ww, c * r0, si * r0);
    }
  };
  petals(PETAL_N, 0.15, R * 0.38, 0.96, 0.15, seed);
  g.fillStyle = lg(50, 40, 26);
  g.fill();
  petals(PETAL_N, 0.15 + Math.PI / PETAL_N, R * 0.4, 0.86, 0.13, seed + 50);
  g.fillStyle = lg(62, 52, 36);
  g.fill();
  if (seeds > 0) {
    g.strokeStyle = hsla(36, 70, 30 * lit, 0.35);
    g.lineWidth = R * 0.012;
    g.stroke();
    // Contraluz nas pontas das pétalas da esquerda.
    g.save();
    g.beginPath();
    g.rect(-R * 1.3, -R * 1.3, R * 0.9, R * 2.6);
    g.clip();
    petals(PETAL_N, 0.15 + Math.PI / PETAL_N, R * 0.4, 0.86, 0.13, seed + 50);
    g.strokeStyle = hsla(46, 90, 74, 0.45 * lit);
    g.lineWidth = R * 0.02;
    g.stroke();
    g.restore();
  }
  // Miolo.
  const dr = R * 0.44;
  const dg = g.createRadialGradient(-dr * 0.25, -dr * 0.2, 0, 0, 0, dr);
  dg.addColorStop(0, hsla(30, 45, 15 * lit, 1));
  dg.addColorStop(0.75, hsla(26, 48, 11 * lit, 1));
  dg.addColorStop(0.92, hsla(32, 55, 20 * lit, 1));
  dg.addColorStop(1, hsla(40, 60, 28 * lit, 1));
  g.fillStyle = dg;
  g.beginPath();
  g.arc(0, 0, dr, 0, TAU);
  g.fill();
  if (seeds > 0) {
    const GA = 2.39996;
    for (let pass = 0; pass < 2; pass++) {
      g.fillStyle = pass === 0 ? hsla(24, 40, 6 * lit, 0.9) : hsla(36, 50, 30 * lit, 0.55);
      g.beginPath();
      for (let i = 1; i < seeds; i++) {
        const fr = Math.sqrt(i / seeds);
        const rr = dr * 0.93 * fr;
        const a = i * GA;
        const s = dr * 0.045 * (0.55 + 0.6 * fr);
        const px = Math.cos(a) * rr - (pass ? s * 0.3 : 0);
        const py = Math.sin(a) * rr - (pass ? s * 0.3 : 0);
        const ss = pass ? s * 0.45 : s;
        g.moveTo(px + ss, py);
        g.arc(px, py, ss, 0, TAU);
      }
      g.fill();
    }
  }
  g.restore();
}

/** Folha em forma de coração alongado, com nervura e borda acesa do lado do sol. */
function leaf(g: G, x: number, y: number, len: number, a: number, l: number, rim: number) {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.beginPath();
  g.moveTo(0, 0);
  g.bezierCurveTo(len * 0.25, -len * 0.42, len * 0.8, -len * 0.3, len, 0);
  g.bezierCurveTo(len * 0.8, len * 0.3, len * 0.25, len * 0.42, 0, 0);
  // Volume: metade de cima um pouco mais clara (folha levemente dobrada na nervura).
  const lg = g.createLinearGradient(0, -len * 0.36, 0, len * 0.36);
  lg.addColorStop(0, hsla(88, 26, l * 1.25, 1));
  lg.addColorStop(0.5, hsla(92, 28, l, 1));
  lg.addColorStop(0.52, hsla(96, 28, l * 0.72, 1));
  lg.addColorStop(1, hsla(100, 26, l * 0.6, 1));
  g.fillStyle = lg;
  g.fill();
  if (rim > 0.01) {
    g.strokeStyle = hsla(46, 62, 50, rim);
    g.lineWidth = Math.max(0.6, len * 0.022);
    g.stroke();
  }
  g.strokeStyle = hsla(95, 26, l * 0.5, 0.75);
  g.lineWidth = Math.max(0.5, len * 0.018);
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(len * 0.5, -len * 0.04, len * 0.92, 0);
  if (len > 28) {
    for (let i = 1; i <= 4; i++) {
      const px = len * (0.14 + i * 0.16);
      const sp = len * (0.2 - i * 0.025);
      g.moveTo(px, -len * 0.02);
      g.quadraticCurveTo(px + sp * 0.4, -sp * 0.5, px + sp * 0.9, -sp * 0.85);
      g.moveTo(px, len * 0.01);
      g.quadraticCurveTo(px + sp * 0.4, sp * 0.5, px + sp * 0.9, sp * 0.85);
    }
  }
  g.stroke();
  g.restore();
}

/** Campo ao longe: fileiras de girassóis minúsculos em perspectiva (independe da cor). */
function farField(w: number, h: number, d: number) {
  const y0 = h * 0.515;
  return baked(`ffield|${w}x${h}@${d}`, w, h * 0.24, d, (g) => {
    g.translate(0, -y0);
    // Paleta pronta (sem montar uma cor por flor): 3 tons × 10 brilhos.
    const gold: string[] = [];
    for (let a = 0; a < 3; a++) for (let b = 0; b < 10; b++) gold.push(hsla(40 + a * 4, 60, 14 + b * 3.4, 1));
    const leafC = hsla(95, 28, 9, 1);
    const eyeC = hsla(28, 40, 13, 1);
    const N = 46;
    for (let j = 0; j < N; j++) {
      const z = Math.pow(j / (N - 1), 1.7);
      const y = h * 0.53 + h * 0.2 * z;
      const s = lerp(0.7, 6.2, z) * (h / 860);
      const step = s * 2.3;
      g.fillStyle = hsla(85, 28, lerp(14, 8, z), 0.85);
      g.fillRect(0, y + s * 0.3, w, s * 1.4);
      for (let x = -rand(j) * step, n = 0; x < w + step; n++) {
        const rr = rand(j * 131 + n * 0.37);
        const yy = y + (rand(j * 17 + n * 1.3) - 0.5) * s * 0.8;
        const ss = s * (0.75 + 0.5 * rr);
        if (ss > 1.8) {
          g.fillStyle = leafC;
          g.beginPath();
          g.ellipse(x + ss * 0.5, yy + ss * 1.3, ss * 1.1, ss * 0.5, 0.3, 0, TAU);
          g.fill();
        }
        // Manchas de luz e sombra suaves pelo campo (não fica com cara de papel de parede).
        const patch = 0.62 + 0.55 * fbm((x / w) * 4, z * 3, 1e6, 1e6, 2, 77);
        const L = lerp(28, 40, rand(j + n * 3.1)) * patch;
        g.fillStyle = gold[Math.min(2, Math.floor(rr * 3)) * 10 + Math.max(0, Math.min(9, Math.round((L - 14) / 3.4)))];
        if (ss < 1.6) {
          g.fillRect(x - ss * 0.6, yy - ss * 0.85, ss * 1.2, ss * 1.7); // longe: um ponto basta
          x += step * (0.75 + 0.5 * rand(j * 7 + n * 0.71));
          continue;
        }
        g.beginPath();
        g.ellipse(x, yy, ss * 0.68, ss, 0, 0, TAU);
        g.fill();
        if (ss > 2.2) {
          g.fillStyle = eyeC;
          g.beginPath();
          g.ellipse(x - ss * 0.12, yy, ss * 0.26, ss * 0.38, 0, 0, TAU);
          g.fill();
        }
        x += step * (0.75 + 0.5 * rand(j * 7 + n * 0.71));
      }
    }
  });
}

function paintFieldBack(g: G, w: number, h: number, hue: number, r: number, d: number, stage: number) {
  const F = fieldGeo(w, h);
  const sy = lerp(F.sy0, F.sy1, r / 0.85);
  if (stage === 0) return paintSky(g, w, h, { hy: F.hy, sx: F.sx, sy, r, hue, clouds: FIELD_CLOUDS });
  const P = palette(hue, r);
  // Colinas ao longe, sumindo no ar.
  const hz = [lerp(292, lerp(P.hH, 275, 0.3), r), lerp(24, 30, r), lerp(22, 42, r)];
  const g0 = g.createLinearGradient(0, h * 0.48, 0, h * 0.54);
  g0.addColorStop(0, hsla(hz[0], hz[1], hz[2], 1));
  g0.addColorStop(1, hsla(hz[0], hz[1], hz[2] + 5, 1));
  g.fillStyle = g0;
  g.fill(ridgePath(w, h, 0));
  const g1 = g.createLinearGradient(0, h * 0.5, 0, h * 0.545);
  g1.addColorStop(0, hsla(lerp(275, hz[0] - 8, 0.6), 20, lerp(15, 29, r), 1));
  g1.addColorStop(1, hsla(lerp(275, hz[0] - 8, 0.6), 18, lerp(18, 33, r), 1));
  g.fillStyle = g1;
  g.fill(ridgePath(w, h, 1));
  // Chão do campo + girassóis ao longe.
  const fg = g.createLinearGradient(0, h * 0.53, 0, h);
  fg.addColorStop(0, hsla(lerp(32, 38, r), lerp(22, 32, r), lerp(16, 26, r), 1));
  fg.addColorStop(0.35, hsla(70, 24, 10, 1));
  fg.addColorStop(1, hsla(100, 25, 5, 1));
  g.fillStyle = fg;
  g.fillRect(0, h * 0.532, w, h * 0.47);
  const ff = farField(w, h, d);
  if (ff) g.drawImage(ff, 0, h * 0.515, ff.width / d, ff.height / d);
  // Névoa da manhã sobre o campo (mais forte ao longe).
  const mz = g.createLinearGradient(0, h * 0.5, 0, h * 0.72);
  const mc = lerp(P.hH, P.peach, 0.5);
  mz.addColorStop(0, hsla(mc, 38, lerp(34, 56, r), 0.62));
  mz.addColorStop(0.25, hsla(mc, 36, lerp(32, 54, r), 0.5));
  mz.addColorStop(0.6, hsla(mc, 32, lerp(30, 50, r), 0.2));
  mz.addColorStop(1, hsla(mc, 30, lerp(30, 50, r), 0));
  g.fillStyle = mz;
  g.fillRect(0, h * 0.5, w, h * 0.22);
  // Luz rasante dourada sobre o campo, do lado do sol.
  g.globalCompositeOperation = "lighter";
  g.save();
  g.translate(F.sx, h * 0.54);
  g.scale(2.2, 0.45);
  const R = w * 0.6;
  const sg = g.createRadialGradient(0, 0, 0, 0, 0, R);
  sg.addColorStop(0, hsla(P.sun + 12, 58, 56, 0.1 + 0.08 * r));
  sg.addColorStop(0.5, hsla(P.sun + 10, 55, 52, 0.03 + 0.03 * r));
  sg.addColorStop(1, hsla(P.sun + 10, 55, 52, 0));
  g.fillStyle = sg;
  g.fillRect(-R, -R, 2 * R, 2 * R);
  g.restore();
  g.globalCompositeOperation = "source-over";
  uiShade(g, w, h, 0.72, 0.4);
}

interface Row { yb: number; R: number; sp: number; stem: number; haze: number; seed: number }
const ROWS: Row[] = [
  { yb: 0.725, R: 0.016, sp: 2.4, stem: 0.04, haze: 0.34, seed: 3 },
  { yb: 0.775, R: 0.025, sp: 2.4, stem: 0.055, haze: 0.18, seed: 7 },
  { yb: 0.835, R: 0.037, sp: 2.5, stem: 0.07, haze: 0.07, seed: 11 },
];
const ROW_M = 8; // margem lateral (o balanço não mostra a borda)
function rowBox(w: number, h: number, i: number) {
  const o = ROWS[i];
  const R = o.R * Math.min(w, h);
  const top = h * (o.yb - o.stem) - R * 1.3;
  const bottom = h * o.yb + h * 0.035;
  return { R, top, bottom, cw: w + ROW_M * 2, ch: bottom - top };
}

/** Uma fileira de girassóis (faixa que balança inteira com a brisa). Independe da cor. */
function rowStrip(w: number, h: number, d: number, i: number) {
  const o = ROWS[i];
  const B = rowBox(w, h, i);
  return baked(`frow${i}|${w}x${h}@${d}`, B.cw, B.ch, d, (g) => {
    g.translate(ROW_M, -B.top);
    const R = B.R;
    const yb = h * o.yb;
    const flowers: [number, number, number, number, number][] = [];
    for (let x = -ROW_M - R * 2, n = 0; x < w + ROW_M + R * 2; n++) {
      const rr = rand(o.seed * 100 + n);
      const Ri = R * (0.8 + 0.4 * rr);
      const yh = yb - h * o.stem * (0.8 + 0.35 * rand(o.seed * 300 + n));
      flowers.push([x, yh, Ri, rr, n]);
      x += R * o.sp * (0.75 + 0.5 * rand(o.seed * 200 + n));
    }
    // Caules e folhas.
    for (const [x, yh, Ri, rr, n] of flowers) {
      const bx = x + (rr - 0.5) * Ri;
      g.strokeStyle = hsla(90, 30, 13, 1);
      g.lineWidth = Math.max(1, Ri * 0.16);
      g.beginPath();
      g.moveTo(x + Ri * 0.2, yh + Ri * 0.4);
      g.quadraticCurveTo(x + Ri * 0.35, (yh + yb) / 2, bx, yb + R);
      g.stroke();
      for (let k = 0; k < 2; k++) {
        const ly = lerp(yh + Ri, yb, 0.35 + 0.35 * k);
        const side = (n + k) % 2 ? 1 : -1;
        leaf(g, x + Ri * 0.3, ly, Ri * (1.2 + 0.5 * rand(n * 3 + k)), side > 0 ? -0.4 : Math.PI + 0.4, 12 + 5 * rand(n + k), side < 0 ? 0.25 : 0);
      }
    }
    // Massa de folhas na base (opaca: esconde o que está atrás).
    for (let x = -ROW_M - R; x < w + ROW_M + R; x += R * 0.7) {
      const a = (rand(x * 0.13 + o.seed) - 0.5) * 1.6 + (rand(x + 3) > 0.5 ? 0 : Math.PI);
      leaf(g, x, yb - R * (0.2 + 0.6 * rand(x * 0.7 + o.seed)), R * (1.3 + 0.8 * rand(x * 0.3)), a, 9 + 5 * rand(x * 1.1), Math.cos(a) < 0 ? 0.2 : 0);
    }
    g.fillStyle = hsla(96, 28, 7, 1);
    g.fillRect(-ROW_M, yb + R * 0.4, w + ROW_M * 2, B.bottom - yb);
    // Cabeças, viradas para o sol (esquerda).
    for (const [x, yh, Ri, rr, n] of flowers) {
      sunflower(g, x, yh, Ri, 0.55 + 0.35 * rr, -0.15 + 0.3 * rand(n * 9 + o.seed), i === 2 ? 70 : 0, 0.85 + 0.15 * rr, n * 13 + o.seed);
    }
    // Névoa da manhã (as fileiras de trás somem um pouco no ar).
    g.globalCompositeOperation = "source-atop";
    const hz = g.createLinearGradient(0, B.top, 0, B.bottom);
    hz.addColorStop(0, hsla(20, 32, 52, o.haze));
    hz.addColorStop(1, hsla(20, 32, 40, o.haze * 0.4));
    g.fillStyle = hz;
    g.fillRect(-ROW_M, B.top, w + ROW_M * 2, B.ch);
    g.globalCompositeOperation = "source-over";
  }, true);
}

interface Hero { x: number; y: number; R: number; face: number; rot: number; seed: number }
function heroes(w: number, h: number): Hero[] {
  const mn = Math.min(w, h);
  return [
    { x: w * 0.8, y: h * 0.598, R: mn * 0.13, face: 0.62, rot: -0.18, seed: 7 },
    { x: w * 0.1, y: h * 0.66, R: mn * 0.1, face: 0.75, rot: -0.1, seed: 19 },
    { x: w * 0.58, y: h * 0.705, R: mn * 0.07, face: 0.55, rot: -0.22, seed: 31 },
  ];
}
function heroSprite(w: number, h: number, d: number, i: number) {
  const H = heroes(w, h)[i];
  const S = H.R * 2.5;
  return baked(`fhero${i}|${w}x${h}@${d}`, S, S, d, (g) => {
    sunflower(g, S / 2, S / 2, H.R, H.face, H.rot, 420, 1, H.seed);
  }, true);
}

/** Primeiro plano (caules dos girassóis grandes e folhagem escura). Independe da cor. */
function fieldFront(w: number, h: number, d: number) {
  const y0 = h * 0.66;
  return baked(`ffront|${w}x${h}@${d}`, w, h - y0, d, (g) => {
    g.translate(0, -y0);
    const HS = heroes(w, h);
    for (const H of HS) {
      const nx = H.x + H.R * 0.15;
      const ny = H.y + H.R * 0.45;
      const bx = H.x + H.R * 0.5;
      g.lineCap = "round";
      g.strokeStyle = hsla(92, 30, 12, 1);
      g.lineWidth = H.R * 0.17;
      g.beginPath();
      g.moveTo(nx, ny);
      g.quadraticCurveTo(nx + H.R * 0.25, (ny + h) / 2, bx, h + 4);
      g.stroke();
      g.strokeStyle = hsla(48, 60, 45, 0.3);
      g.lineWidth = H.R * 0.03;
      g.beginPath();
      g.moveTo(nx - H.R * 0.07, ny + H.R * 0.2);
      g.quadraticCurveTo(nx + H.R * 0.17, (ny + h) / 2, bx - H.R * 0.08, h + 4);
      g.stroke();
      for (let k = 0; k < 3; k++) {
        const ly = lerp(ny + H.R * 0.8, h * 0.9, k / 3);
        const side = (k + H.seed) % 2 ? 1 : -1;
        const len = H.R * (1.4 + 0.5 * rand(H.seed + k));
        leaf(g, lerp(nx, bx, (ly - ny) / (h - ny)) , ly, len, side > 0 ? -0.35 - 0.2 * k : Math.PI + 0.35 + 0.15 * k, 10 + 3 * k, side < 0 ? 0.3 : 0.08);
      }
    }
    // Folhagem do primeiro plano (escura: o texto e os botões ficam por cima).
    // Duas camadas de folhas com o topo irregular; escurecem para baixo.
    for (let layer = 0; layer < 2; layer++) {
      for (let x = -30, n = 0; x < w + 30; n++) {
        const sd = layer * 500 + n;
        const s = h * (0.04 + 0.035 * rand(sd * 3 + 1)) * (1 + layer * 0.4);
        const up = Math.sin((x / w) * 7.3 + layer * 2) * 0.012 + Math.sin((x / w) * 17.1) * 0.006;
        const yy = h * (layer ? 0.875 : 0.825) + h * up + rand(sd * 5) * h * 0.03;
        const right = rand(sd * 11) > 0.5;
        const a = right ? -0.25 - rand(sd * 7) * 0.9 : Math.PI + 0.25 + rand(sd * 7) * 0.9;
        leaf(g, x, yy, s, a, layer ? 4.5 + 2 * rand(sd) : 7 + 3 * rand(sd), !right && !layer ? 0.14 : 0);
        x += s * (0.38 + 0.2 * rand(sd * 13));
      }
      if (layer === 0) {
        const fz = g.createLinearGradient(0, h * 0.82, 0, h * 0.95);
        fz.addColorStop(0, hsla(100, 25, 4, 0));
        fz.addColorStop(1, hsla(105, 25, 3, 0.85));
        g.fillStyle = fz;
        g.fillRect(0, h * 0.82, w, h * 0.13);
      }
    }
    const fz = g.createLinearGradient(0, h * 0.9, 0, h);
    fz.addColorStop(0, hsla(105, 25, 3, 0));
    fz.addColorStop(0.5, hsla(108, 25, 3, 0.9));
    fz.addColorStop(1, hsla(110, 25, 3, 1));
    g.fillStyle = fz;
    g.fillRect(0, h * 0.9, w, h * 0.1 + 1);
  }, true);
}

/** Bom dia — Girassóis: campo ao amanhecer; as flores olham para o sol e balançam com a brisa. */
export function sunriseField(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  frameStart(t);
  const d = dens(ctx);
  const q = qh(hue);
  const { r, k } = dawn(progress);
  const F = fieldGeo(w, h);
  const sy = lerp(F.sy0, F.sy1, k);
  const P = palette(q, r);

  const E = stagedLayer("field|E", `fieldB0|${q}|${w}x${h}@${d}`, w, h, d, [0, 1].map((st) => (g: G) => paintFieldBack(g, w, h, q, 0, d, st)));
  const L = stagedLayer("field|L", `fieldB1|${q}|${w}x${h}@${d}`, w, h, d, [0, 1].map((st) => (g: G) => paintFieldBack(g, w, h, q, 0.85, d, st)), k < 0.05);
  put(ctx, E, 0, 0, d);
  put(ctx, L, 0, 0, d, k);

  sunHalo(ctx, F.sx, sy, F.sr, P.sun, breath, k);
  ctx.save();
  ctx.clip(fieldSunClip(w, h));
  sunDisk(ctx, F.sx, sy, F.sr * (1 + 0.03 * breath), P.sun, r, lerp(0.9, 1, k));
  ctx.restore();

  // Brisa: rajadas lentas; ao inspirar o campo "respira" junto.
  const gust = (ph: number) => 0.65 * Math.sin(t * 0.55 + ph) + 0.35 * Math.sin(t * 1.13 + ph * 1.7);
  for (let i = 0; i < ROWS.length; i++) {
    const B = rowBox(w, h, i);
    const amp = (1 + i * 1.2) * (0.8 + 0.3 * breath);
    put(ctx, rowStrip(w, h, d, i), -ROW_M + gust(i * 0.9) * amp, B.top, d);
  }
  put(ctx, fieldFront(w, h, d), 0, h * 0.66, d);
  const HS = heroes(w, h);
  for (let i = 0; i < HS.length; i++) {
    const H = HS[i];
    const img = heroSprite(w, h, d, i);
    if (!img) continue;
    const S = H.R * 2.5;
    const px = H.x + H.R * 0.15;
    const py = H.y + H.R * 0.9;
    const a = (0.022 + 0.01 * breath) * gust(i * 1.9 + 0.5);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(a);
    ctx.drawImage(img, H.x - S / 2 - px, H.y - S / 2 - py, S, S);
    ctx.restore();
  }
  // Antes do sol, o campo ainda está na penumbra azulada (uma só pintura lisa, barata).
  const dusk = 0.5 * Math.pow(1 - k, 1.2);
  if (dusk > 0.01) {
    ctx.fillStyle = hsla(250, 35, 7, dusk);
    ctx.fill(fieldLandPath(w, h));
  }

  // Pólen e poeira dourada flutuando na luz.
  ctx.globalCompositeOperation = "lighter";
  const mote = glowSprite(q + 25, 78, 60);
  for (let i = 0; i < 26; i++) {
    const sp = 4 + 6 * rand(i + 300);
    const x = ((rand(i + 310) * w + t * sp + Math.sin(t * 0.4 + i) * 10) % (w + 20)) - 10;
    const y = h * (0.42 + 0.34 * rand(i + 320)) - ((t * (1.5 + 2 * rand(i + 330))) % (h * 0.1)) + Math.sin(t * 0.7 + i * 2) * 4;
    const near = Math.exp(-sq((x - F.sx) / (w * 0.45)));
    const tw = 0.5 + 0.5 * Math.sin(t * (1 + rand(i + 340)) + i);
    light(ctx, mote, x, y, (1.6 + 2.6 * rand(i + 350)) * (0.9 + 0.3 * breath), (0.12 + 0.3 * near) * tw * (0.7 + 0.5 * breath));
  }
  ctx.globalCompositeOperation = "source-over";
}

// =====================================================================================
// 3) LAGO — lago espelhado com névoa ao amanhecer
// =====================================================================================

const LAKE_CLOUDS: Sky["clouds"] = [
  [0.1, 0.12, 1.6, 0.27, 0.8],
  [0.23, 0.08, 1.2, 0.71, 0.85],
  [0.35, 0.05, 1.0, 0.45, 0.7],
];

function lakeGeo(w: number, h: number) {
  const mn = Math.min(w, h);
  const sr = mn * 0.045;
  const yw = Math.round(h * 0.505);
  const sx = w * 0.42;
  const gap = Math.max(sr * 3, w * 0.1);
  return { yw, sx, sr, sy0: yw - h * 0.004, sy1: yw - h * 0.1, gapL: sx - gap, gapR: sx + Math.max(sr * 4, w * 0.18) };
}
/** Margem do outro lado (arbustos baixos, longe). */
function farShore(w: number, h: number, x: number) {
  const u = x / w;
  const { yw } = lakeGeo(w, h);
  return yw - h * (0.006 + 0.0035 * (0.5 + 0.5 * Math.sin(u * 37 + 1.3) * Math.sin(u * 11 + 0.4)));
}
function pinePath(p: Path2D, x: number, y: number, th: number) {
  const tiers = 6;
  const wd = th * 0.26;
  const yy = (k: number) => y - th + (th * 0.9 * k) / tiers;
  const ww = (k: number) => wd * (0.3 + (0.7 * k) / tiers);
  p.moveTo(x, y - th);
  for (let k = 1; k <= tiers; k++) {
    p.lineTo(x + ww(k), yy(k));
    if (k < tiers) p.lineTo(x + ww(k) * 0.45, yy(k) - th * 0.012);
  }
  p.lineTo(x + ww(tiers) * 0.3, y);
  p.lineTo(x - ww(tiers) * 0.3, y);
  for (let k = tiers; k >= 1; k--) {
    p.lineTo(x - ww(k), yy(k));
    if (k > 1) p.lineTo(x - ww(k - 1) * 0.45, yy(k - 1) - th * 0.012);
  }
  p.closePath();
}
function farShorePath(w: number, h: number) {
  return cachedPath(`lk1|${w}x${h}`, (p) => {
    const { yw } = lakeGeo(w, h);
    p.moveTo(-2, yw + 1);
    for (let x = -2; x <= w + 3; x += 2) p.lineTo(x, farShore(w, h, x));
    p.lineTo(w + 3, yw + 1);
    p.closePath();
  });
}
function forestPath(w: number, h: number) {
  return cachedPath(`lk2|${w}x${h}`, (p) => {
    const L = lakeGeo(w, h);
    const s = h / 860;
    const side = (x0: number, x1: number, seed: number, rise: number) => {
      for (let x = x0, n = 0; x < x1; n++) {
        const e = Math.min(1, Math.min(x - x0, x1 - x) / (w * 0.12) + 0.25); // mais baixas na ponta
        const th = (22 + 48 * rand(seed + n)) * s * e * rise;
        if (rand(seed + n * 3) < 0.85) pinePath(p, x, L.yw + 1, th);
        else {
          // Copa arredondada feita de vários tufos (com tronco curto).
          const rr = th * 0.2;
          p.moveTo(x - rr * 0.12, L.yw + 1);
          p.lineTo(x - rr * 0.12, L.yw - th * 0.3);
          p.lineTo(x + rr * 0.12, L.yw - th * 0.3);
          p.lineTo(x + rr * 0.12, L.yw + 1);
          p.closePath();
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * TAU + rand(seed + n * 5 + k);
            const dd = rr * (0.55 + 0.3 * rand(seed + n + k * 9));
            oval(p, x + Math.cos(a) * dd, L.yw - th * 0.62 + Math.sin(a) * dd * 1.2, rr * 0.62, rr * 0.55);
          }
          oval(p, x, L.yw - th * 0.62, rr * 0.8, rr * 0.9);
        }
        x += (5 + 8 * rand(seed + n * 7)) * s;
      }
    };
    side(-10, L.gapL, 600, 1.15);
    side(L.gapR, w + 10, 700, 1);
  });
}
function lakeSunClip(w: number, h: number) {
  const L = lakeGeo(w, h);
  return cachedPath(`lkc|${w}x${h}`, (p) => {
    const x0 = L.sx - L.sr * 1.5;
    const x1 = L.sx + L.sr * 1.5;
    p.moveTo(x0, 0);
    p.lineTo(x1, 0);
    for (let x = x1; x >= x0 - 0.01; x -= 1.5) p.lineTo(x, farShore(w, h, x));
    p.closePath();
  });
}
function lakeReflClip(w: number, h: number) {
  const L = lakeGeo(w, h);
  return cachedPath(`lkr|${w}x${h}`, (p) => {
    const x0 = L.sx - L.sr * 2.5;
    const x1 = L.sx + L.sr * 2.5;
    for (let x = x0; x <= x1 + 0.01; x += 1.5) p.lineTo(x, 2 * L.yw - farShore(w, h, x));
    p.lineTo(x1, h * 0.66);
    p.lineTo(x0, h * 0.66);
    p.closePath();
  });
}

/** Píer de madeira em perspectiva (do canto de baixo à direita até o meio do lago). */
function paintPier(g: G, w: number, h: number, r: number) {
  const nr = { y: h * 1.01, x0: w * 0.5, x1: w * 1.14 };
  const fr = { y: h * 0.655, x0: w * 0.655, x1: w * 0.79 };
  const K = (fr.x1 - fr.x0) / (nr.x1 - nr.x0);
  const at = (t: number) => {
    const q = t / (t + (1 - t) * K);
    return { y: lerp(nr.y, fr.y, q), x0: lerp(nr.x0, fr.x0, q), x1: lerp(nr.x1, fr.x1, q), s: 1 / (1 + t * (1 / K - 1)) };
  };
  const th = h * 0.02; // espessura da viga lateral (perto)
  const post = h * 0.07; // altura até a água (perto)
  // Reflexo escuro do píer na água (à esquerda, embaixo da borda).
  g.fillStyle = "rgba(6,4,12,0.45)";
  g.beginPath();
  g.moveTo(nr.x0, nr.y + post);
  g.lineTo(fr.x0, fr.y + post * K + th * K);
  g.lineTo(fr.x0, fr.y + post * K * 2.2);
  g.lineTo(nr.x0, nr.y + post * 2.2);
  g.closePath();
  g.fill();
  // Estacas e seus reflexos.
  for (let j = 0; j <= 6; j++) {
    const p = at(j / 6);
    const pw = 7 * p.s * (h / 860);
    const len = post * p.s;
    g.fillStyle = hsla(22, 18, 7, 1);
    g.fillRect(p.x0 - pw * 0.2, p.y, pw, len);
    g.fillStyle = hsla(25, 25, 30, 0.25 * (0.5 + r));
    g.fillRect(p.x0 - pw * 0.2, p.y, pw * 0.25, len);
    for (let k = 0; k < 6; k++) {
      g.fillStyle = `rgba(8,6,14,${0.35 - k * 0.05})`;
      g.fillRect(p.x0 - pw * 0.2 + (k % 2 ? 1 : -1) * p.s * 1.2, p.y + len + k * len * 0.22, pw, len * 0.18);
    }
  }
  // Viga lateral (borda do deque).
  g.fillStyle = hsla(22, 18, 6, 1);
  g.beginPath();
  g.moveTo(nr.x0, nr.y);
  g.lineTo(fr.x0, fr.y);
  g.lineTo(fr.x0, fr.y + th * K);
  g.lineTo(nr.x0, nr.y + th);
  g.closePath();
  g.fill();
  // Frente do deque na ponta.
  g.fillStyle = hsla(24, 20, 9, 1);
  g.fillRect(fr.x0, fr.y, fr.x1 - fr.x0, th * K);
  // Deque: madeira escura com brilho do céu ao fundo (contraluz).
  const dk = g.createLinearGradient(0, fr.y, 0, nr.y);
  dk.addColorStop(0, hsla(26, 18, lerp(17, 23, r), 1));
  dk.addColorStop(0.3, hsla(24, 18, lerp(10, 13, r), 1));
  dk.addColorStop(1, hsla(22, 18, 5, 1));
  g.fillStyle = dk;
  g.beginPath();
  g.moveTo(nr.x0, nr.y);
  g.lineTo(fr.x0, fr.y);
  g.lineTo(fr.x1, fr.y);
  g.lineTo(nr.x1, nr.y);
  g.closePath();
  g.fill();
  // Cada tábua um pouco diferente (madeira gasta).
  for (let j = 0; j < 30; j++) {
    const a = at(j / 30);
    const b = at((j + 1) / 30);
    const v = rand(j + 60);
    g.fillStyle = v > 0.5 ? `rgba(255,225,190,${(v - 0.5) * 0.07})` : `rgba(0,0,0,${(0.5 - v) * 0.3})`;
    g.beginPath();
    g.moveTo(a.x0, a.y);
    g.lineTo(b.x0, b.y);
    g.lineTo(b.x1, b.y);
    g.lineTo(a.x1, a.y);
    g.closePath();
    g.fill();
  }
  // Veios ao longo das tábuas.
  g.lineWidth = 0.6;
  for (let i = 1; i < 14; i++) {
    const u = i / 14 + (rand(i + 40) - 0.5) * 0.03;
    g.strokeStyle = `rgba(${rand(i) > 0.5 ? "255,230,200,0.05" : "0,0,0,0.18"})`;
    g.beginPath();
    g.moveTo(lerp(nr.x0, nr.x1, u), nr.y);
    g.lineTo(lerp(fr.x0, fr.x1, u), fr.y);
    g.stroke();
  }
  // Juntas entre as tábuas (mais juntas ao longe = perspectiva).
  const N = 30;
  for (let j = 1; j < N; j++) {
    const p = at(j / N);
    g.strokeStyle = "rgba(4,3,8,0.55)";
    g.lineWidth = Math.max(0.5, 1.4 * p.s);
    g.beginPath();
    g.moveTo(p.x0, p.y);
    g.lineTo(p.x1, p.y);
    g.stroke();
    g.strokeStyle = hsla(30, 40, 55, 0.04 + 0.03 * r);
    g.lineWidth = Math.max(0.5, p.s);
    g.beginPath();
    g.moveTo(p.x0, p.y - Math.max(0.8, 1.6 * p.s));
    g.lineTo(p.x1, p.y - Math.max(0.8, 1.6 * p.s));
    g.stroke();
  }
  // Borda da ponta acesa pela luz do amanhecer + pilarete de amarração.
  g.strokeStyle = hsla(32, 55, 66, 0.3 + 0.15 * r);
  g.lineWidth = 0.8;
  g.beginPath();
  g.moveTo(fr.x0, fr.y + 0.3);
  g.lineTo(fr.x1, fr.y + 0.3);
  g.stroke();
  const bs = h / 860;
  g.fillStyle = hsla(22, 18, 8, 1);
  g.fillRect(fr.x0 + 4 * bs, fr.y - 9 * bs, 4 * bs, 10 * bs);
  g.fillRect(fr.x1 - 8 * bs, fr.y - 9 * bs, 4 * bs, 10 * bs);
  g.fillStyle = hsla(30, 45, 55, 0.35);
  g.fillRect(fr.x0 + 4 * bs, fr.y - 9 * bs, 4 * bs, 0.8);
  g.fillRect(fr.x1 - 8 * bs, fr.y - 9 * bs, 4 * bs, 0.8);
}

function paintLakeBack(g: G, w: number, h: number, hue: number, r: number, c: C, d: number, stage: number) {
  if (stage === 2) return paintPier(g, w, h, r);
  const L = lakeGeo(w, h);
  const { yw } = L;
  const sy = lerp(L.sy0, L.sy1, r / 0.85);
  if (stage === 0) return paintSky(g, w, h, { hy: yw, sx: L.sx, sy, r, hue, clouds: LAKE_CLOUDS });
  const P = palette(hue, r);
  // Margem distante (azulada/rosada pelo ar) e a mata mais perto, escura.
  g.fillStyle = hsla(lerp(290, lerp(P.hH, 280, 0.4), r), 24, lerp(20, 37, r), 1);
  g.fill(farShorePath(w, h));
  const tg = g.createLinearGradient(0, yw - h * 0.1, 0, yw);
  tg.addColorStop(0, hsla(lerp(262, 268, r), 20, lerp(9, 15, r), 1));
  tg.addColorStop(1, hsla(lerp(275, lerp(P.hH, 280, 0.5), r), 20, lerp(15, 26, r), 1));
  g.fillStyle = tg;
  g.fill(forestPath(w, h));
  // Espelho: céu e árvores refletidos (com leve borrão vertical, como água parada).
  g.save();
  g.beginPath();
  g.rect(0, yw, w, h - yw);
  g.clip();
  g.translate(0, 2 * yw);
  g.scale(1, -1);
  const srcH = yw * d;
  g.drawImage(c, 0, 0, c.width, srcH, 0, 0, w, yw);
  g.globalAlpha = 0.35;
  g.drawImage(c, 0, 0, c.width, srcH, 0, -1.5, w, yw);
  g.globalAlpha = 0.25;
  g.drawImage(c, 0, 0, c.width, srcH, 0, -3, w, yw);
  g.globalAlpha = 1;
  g.restore();
  // A água escurece de perto (vemos mais o fundo, menos o reflexo).
  const wg = g.createLinearGradient(0, yw, 0, h);
  wg.addColorStop(0, hsla(255, 30, 10, 0.26));
  wg.addColorStop(0.4, hsla(252, 30, 8, 0.46));
  wg.addColorStop(1, hsla(250, 32, 5, 0.7));
  g.fillStyle = wg;
  g.fillRect(0, yw, w, h - yw);
  // Linhas finas de brisa quebrando o espelho (mais largas de perto).
  const lc = hsla(lerp(P.hH, P.peach, 0.5), 40, lerp(45, 62, r), 1);
  for (let j = 0; j < 80; j++) {
    const v = Math.pow((j + rand(j + 500)) / 80, 1.8);
    const y = yw + 2 + (h - yw) * v;
    const len = w * (0.08 + 0.45 * rand(j + 510)) * (0.4 + v);
    const x = rand(j + 520) * w - len * 0.3;
    const lw = 0.5 + 1.6 * v * v;
    g.lineWidth = lw;
    if (rand(j + 530) < 0.55) {
      g.globalCompositeOperation = "lighter";
      g.strokeStyle = lc;
      g.globalAlpha = (0.04 + 0.06 * rand(j + 540)) * (1 - 0.5 * v);
    } else {
      g.globalCompositeOperation = "source-over";
      g.strokeStyle = "rgb(8,6,16)";
      g.globalAlpha = 0.1 + 0.12 * v;
    }
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + len, y);
    g.stroke();
  }
  g.globalAlpha = 1;
  g.globalCompositeOperation = "lighter";
  // Linha d'água acesa e névoa parada sobre a margem.
  g.fillStyle = hsla(P.peach, 50, 62, 0.14 + 0.08 * r);
  g.fillRect(0, yw - 0.5, w, 1.2);
  const mb = g.createLinearGradient(0, yw - h * 0.045, 0, yw + h * 0.05);
  const mc = hsla(lerp(P.hH, P.peach, 0.4), 30, lerp(40, 60, r), 0.1 + 0.06 * r);
  mb.addColorStop(0, hsla(P.hH, 30, 50, 0));
  mb.addColorStop(0.45, mc);
  mb.addColorStop(1, hsla(P.hH, 30, 50, 0));
  g.fillStyle = mb;
  g.fillRect(0, yw - h * 0.045, w, h * 0.095);
  g.globalCompositeOperation = "source-over";
  uiShade(g, w, h, 0.7, 0.45);
}

const MIST = [
  { y: -0.04, hh: 0.065, sp: 3, a: 0.5, seed: 61 },
  { y: -0.005, hh: 0.075, sp: -4.5, a: 0.42, seed: 67 },
  { y: 0.05, hh: 0.1, sp: 7, a: 0.3, seed: 71 },
];
function mistStrip(w: number, h: number, d: number, q: number, i: number) {
  const M = MIST[i];
  return baked(`mist${i}|${q}|${w}x${h}@${d}`, w, h * M.hh, d, (g, c) => {
    const mask = alphaMaps(`mist${i}`, 512, 64, 1, (u, v, o) => {
      const env = Math.pow(Math.sin(Math.PI * v), 2);
      o[0] = env * (0.15 + 0.95 * smooth(0.3, 0.75, fbm(u * 5, v * 2, 5, 2, 4, M.seed)));
    })[0];
    const P = palette(q, 0.5);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(tinted(mask, hsla(lerp(P.hH, P.peach, 0.45), 30, 70, 1)), 0, 0, c.width, c.height);
  }, true);
}

/** Bom dia — Lago: água espelhada, névoa deslizando, píer de madeira; o sol nasce atrás da margem. */
export function sunriseLake(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  frameStart(t);
  const d = dens(ctx);
  const q = qh(hue);
  const { r, k } = dawn(progress);
  const L = lakeGeo(w, h);
  const { yw, sx, sr } = L;
  const sy = lerp(L.sy0, L.sy1, k);
  const P = palette(q, r);

  const E = stagedLayer("lake|E", `lakeB0|${q}|${w}x${h}@${d}`, w, h, d, [0, 1, 2].map((st) => (g: G, c: C) => paintLakeBack(g, w, h, q, 0, c, d, st)));
  const B1 = stagedLayer("lake|L", `lakeB1|${q}|${w}x${h}@${d}`, w, h, d, [0, 1, 2].map((st) => (g: G, c: C) => paintLakeBack(g, w, h, q, 0.85, c, d, st)), k < 0.05);
  put(ctx, E, 0, 0, d);
  put(ctx, B1, 0, 0, d, k);

  sunHalo(ctx, sx, sy, sr, P.sun, breath, k);
  ctx.save();
  ctx.clip(lakeSunClip(w, h));
  sunDisk(ctx, sx, sy, sr * (1 + 0.03 * breath), P.sun, r, lerp(0.9, 1, k));
  ctx.restore();
  // Reflexo do sol no espelho d'água (abaixo do reflexo da margem).
  const ry = 2 * yw - sy;
  ctx.save();
  ctx.clip(lakeReflClip(w, h));
  ctx.globalCompositeOperation = "lighter";
  blob(ctx, glow(P.sun + 12, 62, 64), sx, ry, sr * 1.15, sr * 0.95, 0.42 + 0.12 * breath);
  blob(ctx, glow(P.sun + 10, 58, 58), sx, ry + h * 0.03, sr * 0.95, h * 0.075, (0.18 + 0.08 * breath) * (0.5 + 0.5 * k));
  ctx.restore();
  // Faíscas leves no rastro do sol.
  ctx.globalCompositeOperation = "lighter";
  const spark = glowSprite(q + 30, 80, 50);
  for (let i = 0; i < 10; i++) {
    const phase = t * (0.5 + rand(i + 800) * 0.8) + rand(i + 810) * TAU;
    const cyc = Math.floor(phase / TAU);
    const fl = Math.pow(Math.max(0, Math.sin(phase)), 6);
    if (fl < 0.02) continue;
    const y = ry + sr * 1.2 + rand(i * 3 + cyc * 7.7) * h * 0.1;
    const x = sx + (rand(i * 5 + cyc * 3.1) - 0.5) * sr * 2.2;
    light(ctx, spark, x, y, 2 + 3 * rand(i + cyc), fl * (0.25 + 0.3 * k) * (0.8 + 0.3 * breath));
  }
  ctx.globalCompositeOperation = "source-over";

  // Círculos na água (um peixe vem à tona de vez em quando).
  const age = (t + 4) % 11;
  if (age < 6) {
    ctx.lineWidth = 0.9;
    for (let j = 0; j < 3; j++) {
      const a2 = age - j * 0.7;
      if (a2 <= 0) continue;
      const rx = 3 + a2 * 10;
      ctx.strokeStyle = hsla(P.peach, 40, 70, 0.22 * (1 - age / 6) * (1 - j * 0.25));
      ctx.beginPath();
      ctx.ellipse(w * 0.22, h * 0.6, rx, rx * 0.16, 0, 0, TAU);
      ctx.stroke();
    }
  }

  // Névoa deslizando sobre a água.
  for (let i = 0; i < MIST.length; i++) {
    const M = MIST[i];
    const S = mistStrip(w, h, d, q, i);
    if (!S) continue;
    const off = ((t * M.sp + i * 137) % w + w) % w;
    const y = yw + h * M.y - (h * M.hh) / 2;
    const a = M.a * (0.85 + 0.25 * breath) * (1 - 0.25 * k);
    put(ctx, S, -off, y, d, a);
    put(ctx, S, w - off, y, d, a);
  }
  birds(ctx, w, t, 3, h * 0.16, h * 0.32, 777, hsla(262, 22, 14, 0.65));
}
