/**
 * Boa noite — cenas extras de noite (a pessoa escolhe a cena no Pulso).
 *
 * - Lua no mar: lua cheia sobre o mar calmo, com o caminho de luz brilhando nas ondas.
 * - Chalé na neve: chalé de madeira com as janelas acesas, fumaça na chaminé e neve caindo.
 * - Aurora: aurora boreal ondulando devagar sobre um lago parado, entre montanhas e pinheiros.
 *
 * Desempenho (importante no celular): tudo o que fica parado (céu, estrelas, paisagem, chalé,
 * montanhas, água) é pintado UMA vez numa camada guardada, na resolução exata da tela, e colado
 * pixel a pixel (sem reescalar). A cada quadro só desenhamos pecinhas que se mexem, com sprites
 * prontos: brilhos na água, flocos de neve, fumaça e faixas da aurora. Nada de degradê em tela
 * cheia, `shadowBlur` ou filtros por quadro.
 */
import { clamp01, ease, glowSprite, hsla, lerp, rand, TAU, type Frame } from "./core";
import { fbm, hueNear, lattice, vnoise, mistMask, newCanvas, pine, ridgeH, smooth, soft, stratusMask, type Ridge } from "./body";

type Ctx = CanvasRenderingContext2D;
type Img = HTMLCanvasElement;

// ===================== Ferramentas =====================

/** Densidade das camadas guardadas (pixels por ponto CSS), no máximo 1,5. */
const dens = (ctx: Ctx) => Math.min(1.5, Math.max(0.5, Math.abs(ctx.getTransform().a) || 1));
/**
 * Matiz da noite: a cor escolhida só puxa de leve o azul-anil (fica sempre noite) e cai em
 * apenas DUAS variantes (azul / anil-violeta). Assim as camadas prontas são poucas, e a
 * variante seguinte é preparada aos pouquinhos antes da troca de cor (sem engasgo).
 */
const NH_A = 222;
const NH_B = 246;
const nightHue = (hue: number) => (228 + 0.4 * (hueNear(228, hue) - 228) < 234 ? NH_A : NH_B);
const otherHue = (nh: number) => (nh === NH_A ? NH_B : NH_A);
const frac = (x: number) => x - Math.floor(x);

/**
 * Camadas grandes (do tamanho da tela), por cena/cor/tamanho. A pintura pode ser feita em
 * etapas (função geradora com `yield`): `layer` termina na hora; `warm` adianta só uma etapa.
 */
type Steps = Generator<void, void, unknown>;
type Paint = (g: Ctx, w: number, h: number, c: Img) => Steps | void;
interface Job { c: Img; it: Steps | null }
const layers = new Map<string, Job>();
function job(key: string, cw: number, ch: number, d: number, paint: Paint): Job {
  const k = `${key}|${Math.round(cw)}x${Math.round(ch)}@${d}`;
  let j = layers.get(k);
  if (!j) {
    while (layers.size >= 12) layers.delete(layers.keys().next().value as string);
    const c = newCanvas(Math.ceil(cw * d), Math.ceil(ch * d));
    const g = c.getContext("2d")!;
    g.setTransform(d, 0, 0, d, 0, 0);
    j = { c, it: paint(g, cw, ch, c) || null };
    layers.set(k, j);
  }
  return j;
}
function layer(key: string, cw: number, ch: number, d: number, paint: Paint): Img {
  const j = job(key, cw, ch, d, paint);
  if (j.it) {
    while (!j.it.next().done);
    j.it = null;
  }
  return j.c;
}
/** Adianta uma etapa da camada (para preparar a outra cor sem pesar). Devolve true se já está pronta. */
function warm(key: string, cw: number, ch: number, d: number, paint: Paint): boolean {
  const j = job(key, cw, ch, d, paint);
  if (!j.it) return true;
  if (j.it.next().done) j.it = null;
  return false;
}
/** Prepara, uma etapa por quadro, a primeira camada ainda não pronta da lista. */
function prewarm(...jobs: (() => boolean)[]) {
  for (const f of jobs) if (!f()) return;
}

/** Texturas pequenas e máscaras (independentes do tamanho da tela). */
const keep = new Map<string, Img>();
function once(key: string, w: number, h: number, paint: (g: Ctx, w: number, h: number) => void): Img {
  let c = keep.get(key);
  if (!c) {
    while (keep.size >= 60) keep.delete(keep.keys().next().value as string);
    c = newCanvas(w, h);
    paint(c.getContext("2d")!, c.width, c.height);
    keep.set(key, c);
  }
  return c;
}
/** Máscara branca com transparência dada por `fn(u, v)`. */
function mask(key: string, w: number, h: number, fn: (u: number, v: number) => number) {
  return once(`m|${key}`, w, h, (g, W, H) => {
    const img = g.createImageData(W, H);
    const dd = img.data;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        dd[i] = dd[i + 1] = dd[i + 2] = 255;
        dd[i + 3] = clamp01(fn((x + 0.5) / W, (y + 0.5) / H)) * 255;
      }
    }
    g.putImageData(img, 0, 0);
  });
}
/** Máscara pintada com uma cor (guardada). */
function paintMask(m: Img, color: string) {
  return once(`t|${m.width}x${m.height}|${keyOf(m)}|${color}`, m.width, m.height, (g, W, H) => {
    g.drawImage(m, 0, 0);
    g.globalCompositeOperation = "source-in";
    g.fillStyle = color;
    g.fillRect(0, 0, W, H);
  });
}
const ids = new WeakMap<Img, number>();
let nextId = 1;
function keyOf(c: Img) {
  let id = ids.get(c);
  if (!id) ids.set(c, (id = nextId++));
  return id;
}

/** Cola uma camada guardada pixel a pixel (rápido); se a escala não bater, reescala. */
function put(ctx: Ctx, img: Img, x: number, y: number, d: number, alpha = 1) {
  if (alpha <= 0.003) return;
  ctx.globalAlpha = Math.min(1, alpha);
  const T = ctx.getTransform();
  if (Math.abs(T.a - d) < 1e-3 && T.b === 0 && T.c === 0) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(img, Math.round(x * T.a + T.e), Math.round(y * T.d + T.f));
    ctx.setTransform(T);
  } else ctx.drawImage(img, x, y, img.width / d, img.height / d);
  ctx.globalAlpha = 1;
}
/** Faixa que se repete na horizontal (nuvens deslizando), colada pixel a pixel. */
function strip(ctx: Ctx, img: Img, shift: number, y: number, d: number, alpha: number, w: number) {
  const tw = img.width / d;
  for (let x = frac(shift / tw) * tw - tw; x < w; x += tw) put(ctx, img, x, y, d, alpha);
}
/** Sprite centrado com raios separados (elipses). */
function spr(ctx: Ctx, img: Img, x: number, y: number, rx: number, ry: number, alpha: number) {
  if (alpha <= 0.004 || rx <= 0.2 || ry <= 0.2) return;
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.drawImage(img, x - rx, y - ry, rx * 2, ry * 2);
}
/** Elipse macia redonda (brilho, floco, reflexo), pequena. */
function dot(key: string, size: number, inner: string, mid: string, sy = 1) {
  return once(`dot|${key}`, size, Math.max(2, Math.round(size * sy)), (g, W, H) => {
    g.scale(1, H / W);
    const gr = g.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, W / 2);
    gr.addColorStop(0, inner);
    gr.addColorStop(0.35, mid);
    gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, W, W);
  });
}
/** Estrelas pintadas na camada (muitas fraquinhas, poucas fortes, cores de verdade). */
function* bakeStars(g: Ctx, n: number, x0: number, y0: number, x1: number, y1: number, seed: number, fade: (x: number, y: number) => number, hue: number): Steps {
  for (let i = 0; i < n; i++) {
    if (i % 150 === 149) yield;
    const x = lerp(x0, x1, rand(i * 3 + 1 + seed));
    const y = lerp(y0, y1, rand(i * 3 + 2 + seed));
    const b = Math.pow(rand(i * 3 + 3 + seed), 3.2);
    const a = (0.14 + 0.72 * b) * fade(x, y);
    if (a < 0.03) continue;
    const tk = rand(i * 7 + 4 + seed);
    const sh = tk < 0.25 ? 38 : tk < 0.65 ? 215 : hue + 20;
    g.globalCompositeOperation = "source-over";
    g.fillStyle = hsla(sh, tk < 0.65 ? 50 : 30, 88, a);
    g.beginPath();
    g.arc(x, y, 0.35 + b * 1.05, 0, TAU);
    g.fill();
    if (b > 0.55) {
      g.globalCompositeOperation = "lighter";
      g.globalAlpha = 0.4 * b * fade(x, y);
      const rr = 3 + 6 * b;
      g.drawImage(glowSprite(sh, 75, 60), x - rr, y - rr, rr * 2, rr * 2);
      g.globalAlpha = 1;
    }
  }
  g.globalCompositeOperation = "source-over";
}
/** Estrelas que acendem e apagam devagar (poucas, por quadro). */
function twinkle(ctx: Ctx, w: number, y0: number, y1: number, t: number, hue: number, n: number, alpha: number, seed: number) {
  const sp = glowSprite(hue + 30, 82, 25);
  for (let i = 0; i < n; i++) {
    const period = 6 + rand(i + seed) * 9;
    const k = 0.5 + 0.5 * Math.sin((t / period) * TAU + rand(i + seed + 1) * TAU);
    const g = k * k * k;
    const r = (1.6 + rand(i + seed + 2) * 1.6) * (0.8 + 0.5 * g);
    spr(ctx, sp, rand(i + seed + 3) * w, lerp(y0, y1, rand(i + seed + 4)), r, r, (0.08 + 0.6 * g) * alpha);
  }
}
/** Escurece por cima, aos poucos (convite ao sono). */
function dim(f: Frame, k: number) {
  if (k <= 0.003) return;
  f.ctx.globalAlpha = 1;
  f.ctx.globalCompositeOperation = "source-over";
  f.ctx.fillStyle = `rgba(0,0,0,${k})`;
  f.ctx.fillRect(0, 0, f.w, f.h);
}
/** Vinheta e faixa de baixo mais escura (texto branco da interface), pintadas na camada. */
function bakeFinish(g: Ctx, w: number, h: number, bottom = 0.5) {
  const vg = g.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.35, w / 2, h * 0.45, Math.hypot(w, h) * 0.62);
  vg.addColorStop(0, "rgba(0,0,0,0)");
  vg.addColorStop(1, "rgba(0,0,0,0.45)");
  g.fillStyle = vg;
  g.fillRect(0, 0, w, h);
  const bg = g.createLinearGradient(0, h * 0.7, 0, h);
  bg.addColorStop(0, "rgba(0,0,0,0)");
  bg.addColorStop(0.45, `rgba(0,0,0,${bottom * 0.7})`);
  bg.addColorStop(1, `rgba(0,0,0,${bottom})`);
  g.fillStyle = bg;
  g.fillRect(0, h * 0.7, w, h * 0.3);
  const tg = g.createLinearGradient(0, 0, 0, h * 0.14);
  tg.addColorStop(0, "rgba(0,0,0,0.35)");
  tg.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = tg;
  g.fillRect(0, 0, w, h * 0.14);
}

// ===================== Lua no mar =====================

const SEA_HY = 0.585; // horizonte
const SEA_MX = 0.6; // lua (fração da largura)
const SEA_MY = 0.29;
const seaMoonR = (w: number, h: number) => Math.min(w, h) * 0.066;

/** Lua cheia: esfera com mares escuros, crateras claras e borda levemente mais escura. */
function fullMoon() {
  return once("fullMoon", 256, 256, (g, W, H) => {
    const img = g.createImageData(W, H);
    const dd = img.data;
    const R = 124;
    const craters: [number, number, number][] = [];
    for (let i = 0; i < 14; i++) craters.push([rand(i + 1950) * 1.6 - 0.8, rand(i + 1960) * 1.6 - 0.8, 0.03 + rand(i + 1970) * 0.08]);
    for (let py = 0; py < H; py++) {
      for (let px = 0; px < W; px++) {
        const x = (px + 0.5 - 128) / R;
        const y = (py + 0.5 - 128) / R;
        const rr = x * x + y * y;
        const edge = clamp01((1 - Math.sqrt(rr)) * R);
        if (edge <= 0) continue;
        const z = Math.sqrt(Math.max(0, 1 - rr));
        let alb = 0.82 + 0.18 * fbm(px / 26, py / 26, 10, 10, 4, 191);
        alb -= 0.3 * smooth(0.48, 0.62, fbm(px / 70 + 3, py / 70, 4, 4, 3, 193)); // mares
        for (const [cx, cy, cr] of craters) {
          const q = Math.hypot(x - cx, y - cy) / cr;
          if (q < 1.4) alb += q < 1 ? -0.06 * (1 - q * q) : 0.14 * (1.4 - q) * 2.5 * (q - 1);
        }
        const b = alb * (0.72 + 0.28 * Math.pow(z, 0.5));
        const i = (py * W + px) * 4;
        dd[i] = 238 * b;
        dd[i + 1] = 234 * b;
        dd[i + 2] = 222 * b;
        dd[i + 3] = edge * 255;
      }
    }
    g.putImageData(img, 0, 0);
  });
}

/** Máscaras do mar (perspectiva): reflexo do céu nas cristas e o brilho da lua nas ondas. */
let seaM: { sheen: Img; glit: Img } | null = null;
function seaMasks() {
  if (seaM) return seaM;
  const W = 448;
  const H = 256;
  const sheen = newCanvas(W, H);
  const glit = newCanvas(W, H);
  const gs = sheen.getContext("2d")!;
  const gg = glit.getContext("2d")!;
  const a = gs.createImageData(W, H);
  const b = gg.createImageData(W, H);
  const P = 1e6;
  const T = lattice();
  for (let py = 0; py < H; py++) {
    const v = (py + 0.5) / H;
    const z = 1 / (v + 0.035);
    const near = smooth(0, 0.18, v);
    const sig = 0.018 + 0.13 * v;
    for (let px = 0; px < W; px++) {
      const u = (px + 0.5) / W;
      const X = (u - 0.5) * z * 1.7;
      // ondulação longa (marulho) + marolas finas
      const s0 = fbm(X * 0.35, z * 1.5, P, P, 3, 211);
      const s1 = fbm(X * 0.35, z * 1.5 + 0.06, P, P, 3, 211);
      const r0 = vnoise(T, X * 1.6 + 7, z * 5, P, P, 217);
      const r1 = vnoise(T, X * 1.6 + 7, z * 5 + 0.05, P, P, 217);
      const slope = (s1 - s0) * 9 + (r1 - r0) * 5;
      const i = (py * W + px) * 4;
      a.data[i] = a.data[i + 1] = a.data[i + 2] = 255;
      a.data[i + 3] = 255 * clamp01(smooth(0.48, 0.95, 0.5 + slope) * (0.3 + 0.7 * (1 - v)) * (0.35 + 0.65 * near));
      const du = (u - SEA_MX) / sig;
      const path = Math.exp(-du * du * 0.5);
      const spark = smooth(0.55, 0.9, 0.5 + slope * 1.4);
      const core = Math.exp(-du * du * 2.5) * Math.pow(1 - v, 3) * 0.55;
      b.data[i] = b.data[i + 1] = b.data[i + 2] = 255;
      b.data[i + 3] = 255 * clamp01(path * (spark * (0.5 + 0.5 * near) + 0.08) * (1 - 0.85 * v) + core);
    }
  }
  gs.putImageData(a, 0, 0);
  gg.putImageData(b, 0, 0);
  seaM = { sheen, glit };
  return seaM;
}

const seaBase = (w: number, h: number, nh: number, d: number) => layer(`sea|${nh}`, w, h, d, seaPaint(nh));
const seaWarm = (w: number, h: number, nh: number, d: number) => () => warm(`sea|${nh}`, w, h, d, seaPaint(nh));
function seaPaint(nh: number): Paint {
  return function* (g, w, h) {
    const hy = h * SEA_HY;
    const mx = w * SEA_MX;
    const my = h * SEA_MY;
    const mr = seaMoonR(w, h);
    const sk = g.createLinearGradient(0, 0, 0, hy);
    sk.addColorStop(0, hsla(nh + 10, 45, 2.5, 1));
    sk.addColorStop(0.45, hsla(nh + 5, 40, 5.5, 1));
    sk.addColorStop(0.82, hsla(nh, 32, 10, 1));
    sk.addColorStop(1, hsla(nh - 6, 26, 15, 1));
    g.fillStyle = sk;
    g.fillRect(0, 0, w, hy + 1);
    // Halo da lua no ar úmido.
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = 0.24;
    const halo = soft(nh + 15, 28, 52);
    const hr = w * 0.8;
    g.drawImage(halo, mx - hr, my - hr, hr * 2, hr * 2);
    g.globalAlpha = 0.32;
    const halo2 = soft(nh + 25, 18, 72);
    g.drawImage(halo2, mx - mr * 3.2, my - mr * 3.2, mr * 6.4, mr * 6.4);
    g.globalAlpha = 1;
    yield;
    // Estrelas (somem perto da lua e na névoa do horizonte).
    yield* bakeStars(g, 560, 0, 0, w, hy * 0.97, 0, (x, y) =>
      smooth(mr * 2.2, w * 0.55, Math.hypot(x - mx, y - my)) * (1 - 0.85 * smooth(hy * 0.72, hy, y)), nh);
    // Lua.
    g.drawImage(fullMoon(), mx - mr * 1.032, my - mr * 1.032, mr * 2.064, mr * 2.064);
    // Banco de nuvens baixo no horizonte (escuro, com a borda de cima prateada).
    const st = stratusMask();
    const lit = paintMask(st, hsla(nh + 15, 20, 38, 1));
    const body = paintMask(st, hsla(nh + 4, 24, 9, 1));
    for (const [by, bh, al, sh] of [[0.505, 0.07, 0.7, 120], [0.54, 0.05, 0.85, 380]] as const) {
      const tw = w * 1.3;
      for (let x = -((sh % tw) + tw) % tw; x < w; x += tw) {
        g.globalAlpha = al * 0.55;
        g.drawImage(lit, x, h * by - 2, tw, h * bh);
        g.globalAlpha = al;
        g.drawImage(body, x, h * by, tw, h * bh);
      }
    }
    g.globalAlpha = 1;
    yield;
    // Mar.
    const sea = g.createLinearGradient(0, hy, 0, h);
    sea.addColorStop(0, hsla(nh - 4, 24, 12, 1));
    sea.addColorStop(0.25, hsla(nh, 30, 7, 1));
    sea.addColorStop(1, hsla(nh + 4, 40, 2.5, 1));
    g.fillStyle = sea;
    g.fillRect(0, hy, w, h - hy);
    const M = seaMasks();
    g.globalAlpha = 0.5;
    g.drawImage(paintMask(M.sheen, hsla(nh - 4, 22, 30, 1)), 0, hy, w, h - hy);
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = 0.7;
    g.drawImage(paintMask(M.glit, hsla(nh + 30, 16, 74, 1)), 0, hy, w, h - hy);
    // Brilho contínuo do caminho de luz e a névoa clara na linha do horizonte.
    g.globalAlpha = 0.12;
    const pg = soft(nh + 25, 18, 70);
    g.drawImage(pg, mx - w * 0.12, hy - (h - hy) * 0.15, w * 0.24, (h - hy) * 0.9);
    g.globalAlpha = 0.3;
    g.drawImage(soft(nh + 10, 20, 50), -w * 0.2, hy - h * 0.02, w * 1.4, h * 0.04);
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
    g.fillStyle = hsla(nh, 20, 22, 0.35);
    g.fillRect(0, hy - 0.5, w, 1);
    yield;
    bakeFinish(g, w, h, 0.55);
  };
}
/** Faixa de nuvens soltas iluminadas pela lua (repete na horizontal). */
const seaClouds = (w: number, h: number, nh: number, d: number) =>
  layer(`seaCl|${nh}`, Math.round(w * 1.5), Math.round(h * 0.12), d, seaCloudPaint(nh));
const seaCloudsWarm = (w: number, h: number, nh: number, d: number) => () =>
  warm(`seaCl|${nh}`, Math.round(w * 1.5), Math.round(h * 0.12), d, seaCloudPaint(nh));
function seaCloudPaint(nh: number): Paint {
  return (g, W, H) => {
    const st = stratusMask();
    g.globalAlpha = 0.5;
    g.drawImage(paintMask(st, hsla(nh + 15, 22, 46, 1)), 0, -H * 0.03, W, H);
    g.globalAlpha = 0.9;
    g.drawImage(paintMask(st, hsla(nh + 6, 26, 8, 1)), 0, H * 0.03, W, H * 0.97);
  };
}

/** Lua no mar: lua cheia sobre o mar calmo; o caminho de luz cintila nas ondas. */
export function nightSea(f: Frame) {
  const { ctx, w, h, t, breath, progress } = f;
  const nh = nightHue(f.hue);
  const d = dens(ctx);
  const calm = ease(progress);
  const slow = t * (1 - 0.25 * progress);
  put(ctx, seaBase(w, h, nh, d), 0, 0, d);
  // Nuvens passando devagar (uma delas cruza a lua).
  const cl = seaClouds(w, h, nh, d);
  strip(ctx, cl, slow * 2.4 + 90, h * 0.17, d, 0.7, w);
  strip(ctx, cl, slow * 1.5 + 520, h * 0.36, d, 0.5, w);

  const hy = h * SEA_HY;
  const mx = w * SEA_MX;
  const my = h * SEA_MY;
  const mr = seaMoonR(w, h);
  ctx.globalCompositeOperation = "lighter";
  twinkle(ctx, w, h * 0.13, hy * 0.85, t, nh, 12, 1 - 0.4 * calm, 3100);
  // A lua "respira": o brilho em volta cresce ao inspirar.
  spr(ctx, soft(nh + 25, 22, 72), mx, my, mr * (2.6 + 0.7 * breath), mr * (2.6 + 0.7 * breath), (0.1 + 0.16 * breath) * (1 - 0.4 * calm));
  // Cintilar do caminho de luz: brilhos curtos nas cristas que vêm devagar até nós.
  const gs = dot(`glint${nh}`, 32, hsla(nh + 35, 30, 94, 1), hsla(nh + 25, 30, 76, 0.45), 0.25);
  const sh = h - hy;
  const amp = (0.72 + 0.38 * breath) * (1 - 0.35 * calm);
  for (let i = 0; i < 150; i++) {
    const v = Math.pow(rand(i * 7 + 1), 1.5);
    const y = hy + 1.5 + v * sh * 0.92;
    const z = 1 / (v + 0.035);
    const spread = (0.018 + 0.12 * v) * w;
    const g3 = rand(i * 7 + 2) + rand(i * 7 + 3) + rand(i * 7 + 4) - 1.5;
    const x = mx + g3 * spread * 1.4 + Math.sin(t * 0.35 + i) * 1.5 * (0.3 + v);
    const k = Math.sin(slow * (0.6 + rand(i * 7 + 5) * 1.1) + rand(i * 7 + 6) * TAU);
    if (k <= 0) continue;
    const swell = 0.5 + 0.5 * Math.sin(z * 1.7 - slow * 0.9);
    const a = k * k * k * swell * Math.exp(-g3 * g3 * 1.1) * (1 - 0.8 * smooth(0.7, 0.92, y / h)) * amp;
    spr(ctx, gs, x, y, 1.5 + 9 * v, 0.6 + 1.3 * v, a);
  }
  // Faixas largas de brilho (as ondas longas passando pelo caminho de luz).
  const sheen = soft(nh + 25, 18, 70);
  for (let i = 0; i < 6; i++) {
    const v = Math.pow(frac(i / 6 + slow * 0.012), 1.6);
    const y = hy + 2 + v * sh * 0.85;
    const a = (0.05 + 0.04 * breath) * Math.sin(Math.PI * frac(i / 6 + slow * 0.012)) * (1 - 0.7 * smooth(0.7, 0.9, y / h));
    spr(ctx, sheen, mx + Math.sin(i * 2.3 + t * 0.1) * 6, y, (0.04 + 0.16 * v) * w, 1 + 4 * v, a);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  dim(f, 0.4 * calm);
  const o = otherHue(nh);
  prewarm(seaWarm(w, h, o, d), seaCloudsWarm(w, h, o, d));
}

// ===================== Chalé na neve =====================

interface Pt { x: number; y: number }
/** Medidas do chalé (vista de 3/4: frente com o oitão + parede lateral fugindo para a direita). */
function cabinGeo(w: number, h: number) {
  const cw = Math.min(w * 0.5, h * 0.26);
  const cx = w * 0.43;
  const gy = h * 0.685;
  const x0 = cx - cw / 2;
  const x1 = cx + cw / 2;
  const top = gy - cw * 0.48;
  const P: Pt = { x: cx, y: top - cw * 0.43 };
  const VP: Pt = { x: cx + cw * 3.4, y: h * 0.5 };
  const q = 0.21;
  const back = (p: Pt, k = q): Pt => ({ x: p.x + (VP.x - p.x) * k, y: p.y + (VP.y - p.y) * k });
  const over = cw * 0.09;
  const El: Pt = { x: x0 - over, y: top + cw * 0.055 };
  const Er: Pt = { x: x1 + over, y: top + cw * 0.055 };
  // Chaminé no telhado da direita.
  const cb = back({ x: lerp(P.x, Er.x, 0.42), y: lerp(P.y, Er.y, 0.42) }, q * 0.55);
  const chim = { x: cb.x, y: cb.y, w: cw * 0.1, top: cb.y - cw * 0.3 };
  const winL = { x: x0 + cw * 0.1, y: top + cw * 0.12, w: cw * 0.28, h: cw * 0.2 };
  const door = { x: x0 + cw * 0.58, y: gy - cw * 0.36, w: cw * 0.22, h: cw * 0.36 };
  const lamp = { x: door.x + door.w + cw * 0.07, y: door.y + cw * 0.05 };
  const attic = { x: cx, y: top - cw * 0.16, r: cw * 0.055 };
  return { cw, cx, gy, x0, x1, top, P, VP, q, back, El, Er, chim, winL, door, lamp, attic };
}

/** Abeto coberto de neve: andares de galhos escuros com neve em cima de cada um. */
function snowPine(g: Ctx, x: number, y: number, th: number, dark: string, snow: string, seed: number) {
  const tiers = 7;
  const wd = th * 0.23;
  g.fillStyle = dark;
  g.fillRect(x - th * 0.018, y - th * 0.12, th * 0.036, th * 0.12 + 2);
  for (let k = tiers - 1; k >= 0; k--) {
    const k1 = (k + 1) / tiers;
    const ty = y - th + (th * 0.88 * k) / tiers - (k ? th * 0.03 : 0);
    const by = y - th + th * 0.88 * k1 + th * 0.035;
    const half = wd * (0.18 + 0.82 * k1) * (0.85 + 0.3 * rand(seed + k * 1.7));
    const tip = th * 0.022;
    const hh = by - ty;
    g.fillStyle = dark;
    g.beginPath();
    g.moveTo(x, ty);
    g.quadraticCurveTo(x + half * 0.4, ty + hh * 0.55, x + half, by + tip);
    g.lineTo(x + half * 0.62, by - tip * 0.6);
    g.lineTo(x + half * 0.35, by + tip * 0.5);
    g.lineTo(x + half * 0.05, by - tip * 0.5);
    g.lineTo(x - half * 0.3, by + tip * 0.6);
    g.lineTo(x - half * 0.6, by - tip * 0.5);
    g.lineTo(x - half, by + tip);
    g.quadraticCurveTo(x - half * 0.4, ty + hh * 0.55, x, ty);
    g.fill();
    // Neve em cima do andar (mais grossa no meio de cada lado).
    const sth = hh * (0.16 + 0.1 * rand(seed + k * 3.1));
    const ey = by - hh * 0.02;
    g.fillStyle = snow;
    g.beginPath();
    g.moveTo(x - half * 0.92, ey + tip * 0.6);
    g.quadraticCurveTo(x - half * 0.4, ty + hh * 0.5, x, ty - th * 0.006);
    g.quadraticCurveTo(x + half * 0.4, ty + hh * 0.5, x + half * 0.92, ey + tip * 0.6);
    g.quadraticCurveTo(x + half * 0.7, ey + sth * 0.4, x + half * 0.55, ey - hh * 0.12 + sth * 0.3);
    g.quadraticCurveTo(x + half * 0.3, ty + hh * 0.55 + sth * 1.3, x, ty + sth * 1.1);
    g.quadraticCurveTo(x - half * 0.3, ty + hh * 0.55 + sth * 1.3, x - half * 0.55, ey - hh * 0.12 + sth * 0.3);
    g.quadraticCurveTo(x - half * 0.7, ey + sth * 0.4, x - half * 0.92, ey + tip * 0.6);
    g.fill();
  }
}

const CAB_FAR: Ridge = { base: 0.535, amp: 0.06, seed: 131, freq: 1.5, sharp: 0.35 };
const CAB_MID: Ridge = { base: 0.625, amp: 0.035, seed: 137, freq: 1.1, sharp: 0.05 };
const ridgeAt = (w: number, h: number, r: Ridge, x: number) => h * r.base - h * r.amp * ridgeH(x / w, r);

/** Vidro de janela aceso: luz quente, cortinas, travessas e neve no parapeito. */
function windowLit(g: Ctx, x: number, y: number, ww: number, wh: number, snow: string) {
  const fr = ww * 0.09;
  g.fillStyle = "hsl(24, 30%, 5%)";
  g.fillRect(x - fr, y - fr, ww + fr * 2, wh + fr * 2);
  const gl = g.createRadialGradient(x + ww * 0.5, y + wh * 0.6, 0, x + ww * 0.5, y + wh * 0.6, ww * 0.75);
  gl.addColorStop(0, "hsl(40, 95%, 66%)");
  gl.addColorStop(0.6, "hsl(32, 88%, 50%)");
  gl.addColorStop(1, "hsl(24, 80%, 34%)");
  g.fillStyle = gl;
  g.fillRect(x, y, ww, wh);
  g.fillStyle = "hsla(18, 60%, 22%, 0.55)"; // cortinas
  g.fillRect(x, y, ww * 0.17, wh);
  g.fillRect(x + ww * 0.83, y, ww * 0.17, wh);
  g.fillStyle = "hsl(24, 30%, 6%)";
  g.fillRect(x + ww / 2 - fr * 0.4, y, fr * 0.8, wh);
  g.fillRect(x, y + wh / 2 - fr * 0.4, ww, fr * 0.8);
  // neve no parapeito e em cima da moldura
  g.fillStyle = snow;
  g.beginPath();
  g.moveTo(x - fr * 1.6, y + wh + fr);
  g.quadraticCurveTo(x + ww * 0.5, y + wh - fr * 0.6, x + ww + fr * 1.6, y + wh + fr);
  g.lineTo(x + ww + fr * 1.6, y + wh + fr * 1.8);
  g.lineTo(x - fr * 1.6, y + wh + fr * 1.8);
  g.fill();
  g.beginPath();
  g.moveTo(x - fr * 1.3, y - fr);
  g.quadraticCurveTo(x + ww * 0.5, y - fr * 3, x + ww + fr * 1.3, y - fr);
  g.fill();
}

const cabinBase = (w: number, h: number, nh: number, d: number) => layer(`cab|${nh}`, w, h, d, cabinPaint(nh));
const cabinWarm = (w: number, h: number, nh: number, d: number) => () => warm(`cab|${nh}`, w, h, d, cabinPaint(nh));
function cabinPaint(nh: number): Paint {
  return function* (g, w, h) {
    const C = cabinGeo(w, h);
    const { cw, gy, x0, x1, top, P, back, El, Er } = C;
    // Céu.
    const sk = g.createLinearGradient(0, 0, 0, h * 0.62);
    sk.addColorStop(0, hsla(nh + 12, 45, 2.5, 1));
    sk.addColorStop(0.5, hsla(nh + 5, 38, 6.5, 1));
    sk.addColorStop(1, hsla(nh - 4, 30, 13, 1));
    g.fillStyle = sk;
    g.fillRect(0, 0, w, h * 0.62);
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = 0.16;
    g.drawImage(soft(nh - 10, 30, 40), -w * 0.3, h * 0.38, w * 1.6, h * 0.22);
    g.globalAlpha = 1;
    yield* bakeStars(g, 520, 0, 0, w, h * 0.56, 40, (_x, y) => 1 - 0.85 * smooth(h * 0.36, h * 0.54, y), nh);
    // Morros nevados ao longe, com mata fina e névoa.
    const fg = g.createLinearGradient(0, h * (CAB_FAR.base - CAB_FAR.amp), 0, h * CAB_FAR.base);
    fg.addColorStop(0, hsla(nh - 4, 18, 17, 1));
    fg.addColorStop(1, hsla(nh, 20, 12, 1));
    g.fillStyle = fg;
    const far = new Path2D();
    far.moveTo(0, h);
    for (let x = 0; x <= w + 4; x += 4) far.lineTo(x, ridgeAt(w, h, CAB_FAR, x));
    far.lineTo(w + 4, h);
    g.fill(far);
    const trees = new Path2D();
    for (let i = 0; i < 90; i++) {
      const x = ((i + rand(i + 1300)) / 90) * w;
      if (rand(i + 1310) < 0.25) continue;
      const th = h * (0.008 + 0.014 * rand(i + 1320));
      pine(trees, x, ridgeAt(w, h, CAB_FAR, x) + th * 0.3, th);
    }
    g.fillStyle = hsla(nh - 10, 22, 9, 0.9);
    g.fill(trees);
    const mist = paintMask(mistMask(), hsla(nh - 4, 20, 26, 1));
    g.globalAlpha = 0.3;
    g.drawImage(mist, -w * 0.1, h * (CAB_FAR.base - 0.03), w * 1.3, h * 0.06);
    g.globalAlpha = 1;
    yield;
    // Encosta nevada do meio e o bosque atrás do chalé.
    const mid = new Path2D();
    mid.moveTo(0, h);
    for (let x = 0; x <= w + 4; x += 4) mid.lineTo(x, ridgeAt(w, h, CAB_MID, x));
    mid.lineTo(w + 4, h);
    const mg = g.createLinearGradient(0, h * 0.58, 0, h);
    mg.addColorStop(0, hsla(nh - 6, 22, 24, 1));
    mg.addColorStop(0.35, hsla(nh - 2, 25, 16, 1));
    mg.addColorStop(1, hsla(nh + 2, 30, 6, 1));
    g.fillStyle = mg;
    g.fill(mid);
    const pineDark = hsla(nh - 45, 22, 6, 1);
    const pineSnow = hsla(nh - 6, 18, 40, 1);
    const midTrees: [number, number][] = [];
    for (let i = 0; i < 26; i++) {
      const x = ((i + 0.5 + (rand(i + 1400) - 0.5) * 0.8) / 26) * w;
      if (Math.abs(x - C.cx) < cw * 0.35 || rand(i + 1401) < 0.15) continue;
      midTrees.push([x, h * (0.06 + 0.07 * rand(i + 1402))]);
    }
    for (const [x, th] of midTrees.sort((a, b) => a[1] - b[1])) {
      snowPine(g, x, ridgeAt(w, h, CAB_MID, x) + th * 0.08, th, hsla(nh - 40, 18, 9, 1), hsla(nh - 6, 16, 33, 1), x);
    }
    // Pinheiros maiores dos lados do chalé (atrás dele).
    snowPine(g, x0 - cw * 0.32, gy - cw * 0.02, h * 0.24, pineDark, pineSnow, 11);
    snowPine(g, x0 - cw * 0.72, gy + cw * 0.05, h * 0.19, pineDark, pineSnow, 12);
    snowPine(g, x1 + cw * 0.78, gy - cw * 0.06, h * 0.2, pineDark, pineSnow, 13);
    yield;
    // ---------- Chalé ----------
    const logDark = "hsl(22, 30%, 4%)";
    const wood = (l: number) => `hsl(24, 30%, ${l}%)`;
    const n = 8;
    const lh = (gy - top) / n;
    // Parede lateral (em sombra), toras seguindo a perspectiva.
    const bTop = back({ x: x1, y: top });
    const bBot = back({ x: x1, y: gy });
    for (let i = 0; i < n; i++) {
      const ya = top + i * lh;
      const yb = ya + lh;
      const a1 = back({ x: x1, y: ya });
      const b1 = back({ x: x1, y: yb });
      const lg = g.createLinearGradient(0, ya, 0, yb);
      lg.addColorStop(0, wood(5));
      lg.addColorStop(0.45, wood(9));
      lg.addColorStop(1, wood(3.5));
      g.fillStyle = lg;
      g.beginPath();
      g.moveTo(x1, ya);
      g.lineTo(a1.x, a1.y);
      g.lineTo(b1.x, b1.y);
      g.lineTo(x1, yb);
      g.fill();
    }
    // Janela lateral (em perspectiva).
    const sw = (k: number, yy: number) => {
      const p = { x: x1 + (bTop.x - x1) * k, y: lerp(top, bTop.y, k) };
      const pb = { x: x1 + (bBot.x - x1) * k, y: lerp(gy, bBot.y, k) };
      return { x: p.x, y: lerp(p.y, pb.y, yy) };
    };
    const s0 = sw(0.36, 0.26);
    const s1 = sw(0.72, 0.26);
    const s2 = sw(0.72, 0.62);
    const s3 = sw(0.36, 0.62);
    g.fillStyle = logDark;
    g.beginPath();
    g.moveTo(s0.x - 3, s0.y - 3);
    g.lineTo(s1.x + 3, s1.y - 3);
    g.lineTo(s2.x + 3, s2.y + 3);
    g.lineTo(s3.x - 3, s3.y + 3);
    g.fill();
    const sg = g.createLinearGradient(s0.x, 0, s1.x, 0);
    sg.addColorStop(0, "hsl(34, 90%, 54%)");
    sg.addColorStop(1, "hsl(26, 80%, 38%)");
    g.fillStyle = sg;
    g.beginPath();
    g.moveTo(s0.x, s0.y);
    g.lineTo(s1.x, s1.y);
    g.lineTo(s2.x, s2.y);
    g.lineTo(s3.x, s3.y);
    g.fill();
    g.strokeStyle = logDark;
    g.lineWidth = cw * 0.018;
    const sm0 = sw(0.54, 0.26);
    const sm1 = sw(0.54, 0.62);
    g.beginPath();
    g.moveTo(sm0.x, sm0.y);
    g.lineTo(sm1.x, sm1.y);
    g.stroke();
    // Frente: toras horizontais.
    for (let i = 0; i < n; i++) {
      const ya = top + i * lh;
      const lg = g.createLinearGradient(0, ya, 0, ya + lh);
      lg.addColorStop(0, wood(7));
      lg.addColorStop(0.4, wood(14));
      lg.addColorStop(0.75, wood(10));
      lg.addColorStop(1, wood(4));
      g.fillStyle = lg;
      g.fillRect(x0 - cw * 0.03, ya, cw * 1.03, lh + 0.5);
      g.fillStyle = "rgba(0,0,0,0.18)";
      for (let j = 0; j < 4; j++) {
        const xx = x0 + cw * rand(i * 9 + j + 1500);
        g.fillRect(xx, ya + lh * 0.3, cw * (0.05 + 0.1 * rand(i * 9 + j + 1510)), Math.max(0.6, lh * 0.08));
      }
    }
    // Pontas das toras no canto (círculos com anéis).
    for (let i = 0; i < n; i++) {
      const yy = top + (i + 0.5) * lh;
      for (const ex of [x0 - cw * 0.03, x1 + cw * 0.01]) {
        g.fillStyle = "hsl(30, 26%, 16%)";
        g.beginPath();
        g.ellipse(ex, yy, lh * 0.42, lh * 0.46, 0, 0, TAU);
        g.fill();
        g.strokeStyle = "hsla(28, 30%, 8%, 0.8)";
        g.lineWidth = Math.max(0.5, lh * 0.06);
        g.beginPath();
        g.ellipse(ex, yy, lh * 0.24, lh * 0.27, 0, 0, TAU);
        g.stroke();
      }
    }
    // Oitão (triângulo de cima), tábuas verticais.
    g.save();
    g.beginPath();
    g.moveTo(P.x, P.y);
    g.lineTo(x1, top);
    g.lineTo(x0, top);
    g.closePath();
    g.clip();
    const bw = cw / 12;
    for (let i = 0; i < 12; i++) {
      g.fillStyle = wood(8 + 4 * rand(i + 1600));
      g.fillRect(x0 + i * bw, P.y, bw - 0.6, top - P.y);
    }
    g.restore();
    // Janelinha redonda do sótão (luz mais fraca).
    const at = C.attic;
    g.fillStyle = logDark;
    g.beginPath();
    g.arc(at.x, at.y, at.r * 1.25, 0, TAU);
    g.fill();
    const ag = g.createRadialGradient(at.x, at.y, 0, at.x, at.y, at.r);
    ag.addColorStop(0, "hsl(36, 85%, 52%)");
    ag.addColorStop(1, "hsl(24, 75%, 30%)");
    g.fillStyle = ag;
    g.beginPath();
    g.arc(at.x, at.y, at.r, 0, TAU);
    g.fill();
    g.fillStyle = logDark;
    g.fillRect(at.x - at.r, at.y - at.r * 0.08, at.r * 2, at.r * 0.16);
    g.fillRect(at.x - at.r * 0.08, at.y - at.r, at.r * 0.16, at.r * 2);
    yield;
    // Telhado: plano da direita todo coberto de neve (iluminado pela lua).
    const Pb = back(P);
    const Erb = back(Er);
    const rg = g.createLinearGradient(P.x, P.y, Er.x, Er.y + cw * 0.05);
    rg.addColorStop(0, hsla(nh - 8, 22, 50, 1));
    rg.addColorStop(1, hsla(nh - 2, 24, 34, 1));
    g.fillStyle = rg;
    g.beginPath();
    g.moveTo(P.x, P.y);
    g.lineTo(Pb.x, Pb.y);
    g.lineTo(Erb.x, Erb.y);
    g.lineTo(Er.x, Er.y);
    g.closePath();
    g.fill();
    // Chaminé de pedra com neve em cima.
    const ch = C.chim;
    const cg = g.createLinearGradient(ch.x - ch.w / 2, 0, ch.x + ch.w / 2, 0);
    cg.addColorStop(0, "hsl(25, 10%, 15%)");
    cg.addColorStop(1, "hsl(25, 10%, 8%)");
    g.fillStyle = cg;
    g.fillRect(ch.x - ch.w / 2, ch.top, ch.w, ch.y - ch.top + cw * 0.03);
    g.fillStyle = "rgba(0,0,0,0.35)";
    for (let i = 0; i < 9; i++) {
      const yy = ch.top + (i + 0.5) * ((ch.y - ch.top) / 9);
      g.fillRect(ch.x - ch.w / 2, yy, ch.w, 0.7);
      g.fillRect(ch.x - ch.w / 2 + ch.w * (i % 2 ? 0.3 : 0.65), yy, 0.7, (ch.y - ch.top) / 9);
    }
    g.fillStyle = hsla(nh - 8, 20, 52, 1);
    g.beginPath();
    g.ellipse(ch.x, ch.top, ch.w * 0.62, ch.w * 0.2, 0, 0, TAU);
    g.fill();
    // Neve acumulada no pé da chaminé.
    g.fillStyle = hsla(nh - 6, 22, 44, 1);
    g.beginPath();
    g.ellipse(ch.x, ch.y, ch.w * 0.9, ch.w * 0.28, -0.25, 0, TAU);
    g.fill();
    // Beiral: tábua escura + camada grossa de neve na frente do telhado, com ondulações.
    const th = cw * 0.075;
    const slab = (A: Pt, B: Pt) => {
      g.fillStyle = logDark;
      g.beginPath();
      g.moveTo(A.x, A.y);
      g.lineTo(B.x, B.y);
      g.lineTo(B.x, B.y + th * 0.9);
      g.lineTo(A.x, A.y + th * 0.9);
      g.fill();
      const sg2 = g.createLinearGradient(0, A.y - th * 0.4, 0, A.y + th * 0.5);
      sg2.addColorStop(0, hsla(nh - 8, 22, 58, 1));
      sg2.addColorStop(1, hsla(nh - 2, 22, 34, 1));
      g.fillStyle = sg2;
      g.beginPath();
      g.moveTo(A.x, A.y - th * 0.45);
      g.lineTo(B.x, B.y - th * 0.45);
      const N = 9;
      for (let k = N; k >= 0; k--) {
        const u = k / N;
        const px = lerp(A.x, B.x, u);
        const py = lerp(A.y, B.y, u) + th * (0.25 + 0.25 * rand(k + A.x * 0.37));
        g.lineTo(px, py);
      }
      g.closePath();
      g.fill();
    };
    slab(P, Er);
    slab(P, El);
    // Pingentes de gelo.
    g.fillStyle = hsla(nh - 6, 25, 50, 0.6);
    for (let i = 0; i < 14; i++) {
      const u = 0.15 + 0.85 * rand(i + 1700);
      const left = i % 2 === 0;
      const A = left ? El : Er;
      const px = lerp(P.x, A.x, u);
      const py = lerp(P.y, A.y, u) + th * 0.85;
      const ln = cw * (0.015 + 0.05 * rand(i + 1710));
      g.beginPath();
      g.moveTo(px - 1.2, py);
      g.lineTo(px + 1.2, py);
      g.lineTo(px, py + ln);
      g.fill();
    }
    yield;
    // Janela da frente, porta e lampião.
    const snowC = hsla(nh - 6, 22, 52, 1);
    windowLit(g, C.winL.x, C.winL.y, C.winL.w, C.winL.h, snowC);
    const dr = C.door;
    g.fillStyle = logDark;
    g.fillRect(dr.x - cw * 0.02, dr.y - cw * 0.02, dr.w + cw * 0.04, dr.h + cw * 0.02);
    for (let i = 0; i < 4; i++) {
      g.fillStyle = wood(12 + 3 * rand(i + 1800));
      g.fillRect(dr.x + (i * dr.w) / 4, dr.y, dr.w / 4 - 0.6, dr.h);
    }
    const dg = g.createLinearGradient(dr.x, 0, dr.x + dr.w, 0); // luz do lampião na porta
    dg.addColorStop(0, "rgba(255,170,80,0)");
    dg.addColorStop(1, "rgba(255,170,80,0.22)");
    g.fillStyle = dg;
    g.fillRect(dr.x, dr.y, dr.w, dr.h);
    g.fillStyle = "hsl(40, 60%, 40%)";
    g.beginPath();
    g.arc(dr.x + dr.w * 0.8, dr.y + dr.h * 0.55, cw * 0.009, 0, TAU);
    g.fill();
    // Lampião
    const lp = C.lamp;
    g.fillStyle = logDark;
    g.fillRect(lp.x - cw * 0.018, lp.y - cw * 0.035, cw * 0.036, cw * 0.06);
    g.fillStyle = "hsl(42, 95%, 70%)";
    g.fillRect(lp.x - cw * 0.012, lp.y - cw * 0.025, cw * 0.024, cw * 0.04);
    // Montes de neve encostados nas paredes.
    const drift = new Path2D();
    drift.moveTo(x0 - cw * 0.25, gy + cw * 0.06);
    for (let k = 0; k <= 12; k++) {
      const u = k / 12;
      const px = lerp(x0 - cw * 0.25, x1, u);
      if (px > dr.x - 2 && px < dr.x + dr.w + 2) {
        drift.lineTo(px, gy - cw * 0.012);
        continue;
      }
      drift.lineTo(px, gy - cw * (0.03 + 0.05 * Math.sin(u * Math.PI) * (0.6 + 0.6 * rand(k + 1900))));
    }
    for (let k = 1; k <= 6; k++) {
      const p = back({ x: x1, y: gy - cw * (0.04 + 0.03 * rand(k + 1910)) }, (C.q * k) / 6);
      drift.lineTo(p.x, p.y);
    }
    drift.lineTo(bBot.x + cw * 0.2, bBot.y + cw * 0.04);
    drift.lineTo(x1 + cw * 0.5, gy + cw * 0.12);
    drift.lineTo(x0 - cw * 0.25, gy + cw * 0.12);
    const dg2 = g.createLinearGradient(0, gy - cw * 0.08, 0, gy + cw * 0.1);
    dg2.addColorStop(0, hsla(nh - 6, 22, 40, 1));
    dg2.addColorStop(1, hsla(nh - 2, 25, 20, 1));
    g.fillStyle = dg2;
    g.fill(drift);
    // Pegadas da porta até perto de nós.
    g.fillStyle = hsla(nh, 30, 8, 0.35);
    for (let i = 0; i < 16; i++) {
      const u = i / 15;
      const px = lerp(dr.x + dr.w / 2, w * 0.66, u * u) + (i % 2 ? 1 : -1) * cw * 0.025 * (0.5 + u);
      const py = lerp(gy + cw * 0.04, h * 0.84, u);
      g.beginPath();
      g.ellipse(px, py, cw * (0.012 + 0.03 * u), cw * (0.006 + 0.012 * u), 0, 0, TAU);
      g.fill();
    }
    // Brilho das janelas no ar e poças de luz quente na neve.
    g.globalCompositeOperation = "lighter";
    const warm = soft(32, 85, 52);
    const W1 = C.winL;
    const glowAt = (x: number, y: number, rx: number, ry: number, a: number) => {
      g.globalAlpha = a;
      g.drawImage(warm, x - rx, y - ry, rx * 2, ry * 2);
    };
    glowAt(W1.x + W1.w / 2, W1.y + W1.h / 2, W1.w * 1.3, W1.w * 1.1, 0.35);
    glowAt((s0.x + s1.x) / 2, (s0.y + s3.y) / 2, cw * 0.3, cw * 0.25, 0.3);
    glowAt(at.x, at.y, at.r * 4, at.r * 4, 0.25);
    glowAt(lp.x, lp.y, cw * 0.22, cw * 0.22, 0.4);
    glowAt(W1.x + W1.w / 2, gy + cw * 0.1, cw * 0.36, cw * 0.06, 0.32);
    glowAt(lp.x - cw * 0.05, gy + cw * 0.08, cw * 0.3, cw * 0.06, 0.3);
    glowAt((s2.x + s3.x) / 2 + cw * 0.12, bBot.y + cw * 0.12, cw * 0.38, cw * 0.07, 0.25);
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
    yield;
    // Neve da frente (um pouco mais alta) e brilhinhos de gelo no chão.
    const fr = new Path2D();
    fr.moveTo(0, h);
    for (let x = 0; x <= w + 4; x += 6) fr.lineTo(x, h * (0.83 + 0.012 * Math.sin((x / w) * 5.2 + 1) + 0.006 * Math.sin((x / w) * 13)));
    fr.lineTo(w + 4, h);
    const frg = g.createLinearGradient(0, h * 0.82, 0, h);
    frg.addColorStop(0, hsla(nh - 4, 24, 14, 1));
    frg.addColorStop(1, hsla(nh + 2, 30, 4, 1));
    g.fillStyle = frg;
    g.fill(fr);
    for (let i = 0; i < 260; i++) {
      const x = rand(i + 2000) * w;
      const y = h * (0.64 + 0.3 * rand(i + 2001));
      const a = (0.1 + 0.4 * Math.pow(rand(i + 2002), 3)) * (1 - smooth(0.78, 0.95, y / h) * 0.8);
      g.fillStyle = hsla(nh - 10, 40, 80, a);
      g.fillRect(x, y, 0.8, 0.8);
    }
    // Ondulações da neve: lados que pegam a luz da lua e sombras suaves.
    g.globalCompositeOperation = "lighter";
    const drs = soft(nh - 6, 22, 40);
    for (let i = 0; i < 7; i++) {
      const x = w * (0.1 + 0.8 * rand(i + 2050));
      const y = h * (0.7 + 0.1 * rand(i + 2051));
      g.globalAlpha = 0.07;
      g.drawImage(drs, x - w * 0.25, y - h * 0.012, w * 0.5, h * 0.024);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
    yield;
    // Abetos grandes bem perto, enquadrando a cena (escuros, contra a luz).
    const nearDark = hsla(nh - 45, 25, 3.5, 1);
    const nearSnow = hsla(nh - 6, 16, 22, 1);
    snowPine(g, -w * 0.03, h * 1.02, h * 0.62, nearDark, nearSnow, 21);
    snowPine(g, w * 1.02, h * 1.03, h * 0.52, nearDark, nearSnow, 22);
    snowPine(g, w * 0.9, h * 1.05, h * 0.3, nearDark, nearSnow, 23);
    yield;
    bakeFinish(g, w, h, 0.45);
  };
}

/** Chalé na neve: janelas acesas, fumaça na chaminé e neve caindo de mansinho. */
export function nightCabin(f: Frame) {
  const { ctx, w, h, t, breath, progress } = f;
  const nh = nightHue(f.hue);
  const d = dens(ctx);
  const calm = ease(progress);
  const slow = t * (1 - 0.2 * progress);
  put(ctx, cabinBase(w, h, nh, d), 0, 0, d);
  const C = cabinGeo(w, h);
  const cw = C.cw;
  ctx.globalCompositeOperation = "lighter";
  twinkle(ctx, w, h * 0.13, h * 0.42, t, nh, 12, 1 - 0.4 * calm, 3300);
  // Luz de dentro: respira junto e tremula de leve (lareira).
  const fl = 0.92 + 0.05 * Math.sin(t * 5.3) + 0.03 * Math.sin(t * 8.7 + 1);
  const L = (0.6 + 0.4 * breath) * fl;
  const warm = soft(34, 85, 55);
  const W1 = C.winL;
  spr(ctx, warm, W1.x + W1.w / 2, W1.y + W1.h / 2, W1.w * 0.9, W1.w * 0.75, 0.16 * L);
  spr(ctx, warm, W1.x + W1.w / 2, C.gy + cw * 0.1, cw * 0.3, cw * 0.05, 0.14 * L);
  spr(ctx, warm, C.lamp.x, C.lamp.y, cw * (0.12 + 0.03 * breath), cw * (0.12 + 0.03 * breath), 0.25 * fl);
  spr(ctx, warm, C.attic.x, C.attic.y, C.attic.r * 2.5, C.attic.r * 2.5, 0.12 * L);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  // Fumaça subindo da chaminé e indo com o vento.
  const smoke = paintMask(mask("smoke", 96, 96, (u, v) => {
    const r = Math.hypot(u - 0.5, v - 0.5) * 2;
    return (1 - smooth(0.25, 1, r)) * (0.35 + 0.9 * fbm(u * 4, v * 4, 4, 4, 4, 141));
  }), hsla(nh - 6, 12, 52, 1));
  for (let i = 0; i < 7; i++) {
    const a = frac(slow * 0.06 + i / 7);
    const x = C.chim.x + a * a * w * 0.28 + Math.sin(a * 5 + i) * cw * 0.03;
    const y = C.chim.top - a * h * 0.2;
    const r = cw * (0.04 + 0.28 * a);
    spr(ctx, smoke, x, y, r, r * 0.85, 0.42 * Math.pow(Math.sin(Math.PI * Math.min(1, a * 1.3)), 1.2) * (1 - 0.3 * calm) * (1 - a * 0.4));
  }
  // Neve caindo em três distâncias (as de perto, maiores e desfocadas).
  const flake = dot("flake", 16, "rgba(235,242,255,1)", "rgba(225,235,255,0.6)");
  const flakeB = dot("flakeB", 32, "rgba(225,235,255,0.55)", "rgba(220,230,255,0.25)");
  const fall = slow * (1 - 0.15 * calm);
  const layersN: [number, number, number, number, number, Img][] = [
    // quantidade, raio min, raio extra, velocidade (px/s), opacidade, sprite
    [60, 0.7, 0.7, 16, 0.55, flake],
    [32, 1.4, 1.2, 30, 0.6, flake],
    [9, 4, 5, 52, 0.22, flakeB],
  ];
  let seed = 0;
  for (const [n, r0, r1, sp, al, img] of layersN) {
    for (let i = 0; i < n; i++, seed++) {
      const s = seed * 5 + 4000;
      const v = sp * (0.8 + 0.4 * rand(s));
      const y = frac(rand(s + 1) + (fall * v) / (h + 20)) * (h + 20) - 10;
      const x = frac(rand(s + 2) + (fall * v * 0.12) / w) * w + Math.sin(t * (0.4 + rand(s + 3) * 0.5) + s) * (4 + r0 * 3);
      const r = r0 + r1 * rand(s + 4);
      const a = al * (1 - 0.5 * smooth(0.76, 0.92, y / h)) * (1 - 0.3 * calm);
      spr(ctx, img, x, y, r, r, a);
    }
  }
  ctx.globalAlpha = 1;
  dim(f, 0.38 * calm);
  prewarm(cabinWarm(w, h, otherHue(nh), d));
}

// ===================== Aurora =====================

const AU_WY = 0.525; // linha d'água
const AU_TH = 0.3; // altura da textura da aurora (fração da altura)
const AU_FG = 0.48; // até onde sobem os pinheiros da margem de cá
const AU_SHORE = 0.782; // até onde o reflexo aparece (a margem de cá começa logo abaixo)
const AU_RX0 = 0.1; // o reflexo some suavemente perto dos pinheiros dos lados
const AU_RX1 = 0.9;
const AU_MT1: Ridge = { base: 0.525, amp: 0.1, seed: 151, freq: 2.1, sharp: 0.85 };
const AU_MT2: Ridge = { base: 0.527, amp: 0.04, seed: 157, freq: 2.3, sharp: 0.4 };
const MT_Y0 = 0.41;
const auG = (nh: number) => Math.round(142 + 0.25 * (nh - 228)); // verde da aurora
const shoreY = (w: number, h: number, x: number) => h * (0.8 + 0.01 * Math.sin((x / w) * 7.3) + 0.007 * Math.sin((x / w) * 17 + 1));

/** Altura de uma serra ao longo da largura (0..1, normalizada: picos sem "platôs" cortados). */
function ridgeLine(W: number, r: Ridge, peaks: [number, number, number][] = []) {
  const T = lattice();
  const out = new Float32Array(W + 2);
  let lo = Infinity;
  let hi = -Infinity;
  for (let x = 0; x < W + 2; x++) {
    const u = (x - 0.5) / W;
    let sum = 0;
    let amp = 0.5;
    let n = 0;
    let fq = r.freq;
    for (let o = 0; o < 5; o++) {
      let v = vnoise(T, u * fq + r.seed * 3.1, r.seed * 1.7 + o * 5.3, 1e6, 1e6, r.seed + o);
      v = lerp(v, 1 - Math.abs(2 * v - 1), r.sharp);
      sum += amp * v;
      n += amp;
      amp *= 0.5;
      fq *= 2.03;
    }
    const det = sum / n;
    let env = 0;
    for (const [pu, ph, pw] of peaks) env = Math.max(env, ph * Math.exp(-((u - pu) * (u - pu)) / (pw * pw)) * (1 - 1.6 * Math.abs(u - pu)));
    out[x] = peaks.length ? env * (0.55 + 0.45 * det) + 0.25 * det : det;
    lo = Math.min(lo, out[x]);
    hi = Math.max(hi, out[x]);
  }
  for (let x = 0; x < W + 2; x++) out[x] = (out[x] - lo) / (hi - lo);
  return out; // índice x+1 = coluna x
}

/** Máscaras da serra (rocha, neve iluminada de um lado, serra da frente). Feitas uma vez. */
let mtM: { rock: Img; snow: Img; rock2: Img } | null = null;
function mountainMasks() {
  if (mtM) return mtM;
  const W = 640;
  const H = 220;
  const span = AU_WY - MT_Y0;
  const px = span / H;
  const top1 = new Float32Array(W);
  const rh1 = new Float32Array(W);
  const top2 = new Float32Array(W);
  const slope = new Float32Array(W);
  const r1 = ridgeLine(W, AU_MT1, [[0.12, 0.7, 0.16], [0.58, 1, 0.2], [0.95, 0.75, 0.14]]);
  const r2 = ridgeLine(W, AU_MT2);
  for (let x = 0; x < W; x++) {
    rh1[x] = r1[x + 1];
    top1[x] = AU_MT1.base - AU_MT1.amp * rh1[x];
    top2[x] = AU_MT2.base - AU_MT2.amp * r2[x + 1];
    slope[x] = (r1[x + 2] - r1[x]) * (W / 2);
  }
  const mk = () => newCanvas(W, H);
  const rock = mk();
  const snow = mk();
  const rock2 = mk();
  const A = rock.getContext("2d")!.createImageData(W, H);
  const B = snow.getContext("2d")!.createImageData(W, H);
  const C = rock2.getContext("2d")!.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    const yv = MT_Y0 + v * span;
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const i = (y * W + x) * 4;
      A.data[i] = A.data[i + 1] = A.data[i + 2] = 255;
      B.data[i] = B.data[i + 1] = B.data[i + 2] = 255;
      C.data[i] = C.data[i + 1] = C.data[i + 2] = 255;
      const dd = yv - top1[x];
      const a1 = clamp01(dd / px + 0.5);
      A.data[i + 3] = 255 * a1;
      C.data[i + 3] = 255 * clamp01((yv - top2[x]) / px + 0.5);
      if (dd > -px && rh1[x] > 0.45) {
        const n = fbm(u * 24, v * 6, 24, 6, 3, 161);
        const gully = smooth(0.3, 0.65, fbm(u * 70, v * 8, 70, 8, 2, 163));
        const line = AU_MT1.amp * (0.1 + 0.45 * n) * rh1[x];
        const lit = 0.25 + 0.75 * smooth(-3, 3, slope[x]);
        B.data[i + 3] = 255 * clamp01(smooth(0.45, 0.8, rh1[x]) * (1 - smooth(line * 0.4, line, dd)) * (0.3 + 0.7 * gully) * lit * a1);
      }
    }
  }
  rock.getContext("2d")!.putImageData(A, 0, 0);
  snow.getContext("2d")!.putImageData(B, 0, 0);
  rock2.getContext("2d")!.putImageData(C, 0, 0);
  mtM = { rock, snow, rock2 };
  return mtM;
}

/** Máscaras da cortina da aurora: parte verde (de baixo) e parte violeta (de cima). Repete na horizontal. */
let auM: { green: Img; violet: Img } | null = null;
function auroraMasks() {
  if (auM) return auM;
  const W = 512;
  const H = 200;
  const green = newCanvas(W, H);
  const violet = newCanvas(W, H);
  const a = green.getContext("2d")!.createImageData(W, H);
  const b = violet.getContext("2d")!.createImageData(W, H);
  const edge = new Float32Array(W);
  const lenA = new Float32Array(W);
  const bright = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    const u = x / W;
    edge[x] = 0.84 + 0.06 * (fbm(u * 6, 0.3, 6, 1, 3, 171) - 0.5);
    lenA[x] = 0.16 + 0.45 * fbm(u * 10, 0.7, 10, 1, 3, 173);
    const ray = Math.pow(fbm(u * 64, 0.5, 64, 1, 3, 175), 1.6);
    const fold = fbm(u * 4, 0.2, 4, 1, 3, 177);
    bright[x] = (0.35 + 0.65 * smooth(0.2, 0.8, fold)) * (0.6 + 0.7 * ray);
  }
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const hgt = edge[x] - v; // altura acima da borda de baixo
      let I = hgt >= 0 ? Math.exp(-hgt / lenA[x]) * smooth(-0.02, 0.025, hgt) : Math.exp(hgt / 0.03) * 0.3;
      I *= bright[x] * (0.75 + 0.35 * fbm(u * 90, v * 2.5, 90, 3, 2, 179));
      const i = (y * W + x) * 4;
      a.data[i] = a.data[i + 1] = a.data[i + 2] = 255;
      a.data[i + 3] = 255 * clamp01(I * (1 - smooth(0.12, 0.45, hgt)) * 1.1);
      b.data[i] = b.data[i + 1] = b.data[i + 2] = 255;
      b.data[i + 3] = 255 * clamp01(I * smooth(0.12, 0.5, hgt) * 1.2 * smooth(0, 0.3, v));
    }
  }
  green.getContext("2d")!.putImageData(a, 0, 0);
  violet.getContext("2d")!.putImageData(b, 0, 0);
  auM = { green, violet };
  return auM;
}

/** Textura colorida da aurora (duas voltas lado a lado, para deslizar sem emenda). */
const auTexSize = (w: number, h: number) => [Math.round(w * 1.15), Math.round(h * AU_TH)] as const;
function auroraTexPaint(nh: number, tw: number, th: number): Paint {
  return (g) => {
    const M = auroraMasks();
    const gc = paintMask(M.green, hsla(auG(nh), 72, 48, 1));
    const vc = paintMask(M.violet, hsla(nh + 50, 50, 46, 1));
    g.globalCompositeOperation = "lighter";
    for (const x of [0, tw]) {
      g.drawImage(gc, x, 0, tw, th);
      g.globalAlpha = 0.6;
      g.drawImage(vc, x, 0, tw, th);
      g.globalAlpha = 1;
    }
  };
}
const auroraTex = (w: number, h: number, nh: number, d: number) => {
  const [tw, th] = auTexSize(w, h);
  return layer(`auTex|${nh}`, tw * 2, th, d, auroraTexPaint(nh, tw, th));
};
const auroraTexWarm = (w: number, h: number, nh: number, d: number) => () => {
  const [tw, th] = auTexSize(w, h);
  return warm(`auTex|${nh}`, tw * 2, th, d, auroraTexPaint(nh, tw, th));
};

const auroraBase = (w: number, h: number, nh: number, d: number) => layer(`au|${nh}`, w, h, d, auroraPaint(nh, d));
const auroraWarm = (w: number, h: number, nh: number, d: number) => () => warm(`au|${nh}`, w, h, d, auroraPaint(nh, d));
function auroraPaint(nh: number, d: number): Paint {
  return function* (g, w, h, c) {
    const wy = h * AU_WY;
    const sk = g.createLinearGradient(0, 0, 0, wy);
    sk.addColorStop(0, hsla(nh + 10, 45, 2.5, 1));
    sk.addColorStop(0.5, hsla(nh + 2, 40, 5, 1));
    sk.addColorStop(1, hsla(nh - 15, 30, 9, 1));
    g.fillStyle = sk;
    g.fillRect(0, 0, w, wy + 1);
    // Brilho difuso da aurora no céu e no horizonte.
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = 0.12;
    g.drawImage(soft(auG(nh), 50, 38), -w * 0.3, h * 0.16, w * 1.6, h * 0.34);
    g.globalAlpha = 0.08;
    g.drawImage(soft(auG(nh) + 10, 40, 30), -w * 0.3, h * 0.4, w * 1.6, h * 0.14);
    g.globalAlpha = 1;
    yield;
    yield* bakeStars(g, 620, 0, 0, w, wy * 0.98, 80, (_x, y) => 1 - 0.75 * smooth(h * 0.36, wy, y), nh);
    // Cortina de trás, fraquinha e parada (a da frente é a que ondula, a cada quadro).
    const tex = auroraTex(w, h, nh, d);
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = 0.3;
    g.drawImage(tex, Math.round(tex.width * 0.2), 0, Math.round(w * d), tex.height, 0, h * 0.075, w, tex.height / d);
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
    yield;
    // Serras: rocha escura, neve no alto levemente esverdeada pela aurora, névoa no pé.
    const M = mountainMasks();
    yield;
    const my0 = h * MT_Y0;
    const mh = wy - my0;
    g.drawImage(paintMask(M.rock, hsla(nh, 22, 7.5, 1)), 0, my0, w, mh);
    g.globalAlpha = 0.55;
    g.drawImage(paintMask(M.snow, hsla(auG(nh) + 40, 12, 32, 1)), 0, my0, w, mh);
    g.globalAlpha = 0.3;
    g.drawImage(paintMask(mistMask(), hsla(nh - 10, 20, 16, 1)), -w * 0.1, wy - h * 0.04, w * 1.3, h * 0.045);
    g.globalAlpha = 1;
    g.drawImage(paintMask(M.rock2, hsla(nh, 30, 4, 1)), 0, my0, w, mh);
    // Mata fina na margem de lá.
    const trees = new Path2D();
    for (let i = 0; i < 110; i++) {
      const x = ((i + rand(i + 2300)) / 110) * w;
      if (rand(i + 2310) < 0.2) continue;
      pine(trees, x, wy + 0.5, h * (0.006 + 0.014 * Math.pow(rand(i + 2320), 1.5)));
    }
    g.fillStyle = hsla(nh, 30, 3.5, 1);
    g.fill(trees);
    yield;
    // Lago: espelho do que está acima (duas cópias quase juntas amaciam o reflexo).
    const tmp = newCanvas(c.width, Math.ceil(wy * d));
    tmp.getContext("2d")!.drawImage(c, 0, 0);
    g.save();
    g.setTransform(d, 0, 0, -d, 0, 2 * wy * d);
    const srcY = Math.max(0, (2 * wy - h) * d);
    const srcH = tmp.height - srcY;
    g.drawImage(tmp, 0, srcY, c.width, srcH, 0, srcY / d, w, srcH / d);
    g.globalAlpha = 0.45;
    g.drawImage(tmp, 0, srcY, c.width, srcH, 0, srcY / d - 1.5, w, srcH / d);
    g.restore();
    const wg = g.createLinearGradient(0, wy, 0, h);
    wg.addColorStop(0, hsla(nh, 25, 10, 0.3));
    wg.addColorStop(0.4, hsla(nh, 30, 5, 0.6));
    wg.addColorStop(1, hsla(nh, 30, 3, 0.9));
    g.fillStyle = wg;
    g.fillRect(0, wy, w, h - wy);
    // Riscos finos de água parada.
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < 40; i++) {
      const y = wy + 2 + Math.pow(rand(i + 2400), 1.3) * (h * 0.78 - wy);
      const len = w * (0.05 + 0.25 * rand(i + 2401));
      g.fillStyle = hsla(auG(nh) + 20, 20, 40, 0.03 + 0.04 * rand(i + 2402));
      g.fillRect(rand(i + 2403) * w - len / 2, y, len, 0.7);
    }
    g.globalCompositeOperation = "source-over";
    g.fillStyle = hsla(nh - 20, 22, 22, 0.3);
    g.fillRect(0, wy + 0.5, w, 0.8);
    yield;
    paintShore(g, w, h, nh);
    bakeFinish(g, w, h, 0.35);
  };
}

/** Margem de cá: chão escuro com pedras e pinheiros nos lados (na camada parada). */
function paintShore(g: Ctx, w: number, h: number, nh: number) {
  {
    const y0 = h * AU_FG;
    const sh = new Path2D();
    sh.moveTo(0, h);
    for (let x = 0; x <= w + 4; x += 4) sh.lineTo(x, shoreY(w, h, x));
    sh.lineTo(w + 4, h);
    g.fillStyle = hsla(nh, 25, 3.5, 1);
    g.fill(sh);
    // Pedras baixas na beira, com a borda de cima tocada pela luz da aurora.
    for (let i = 0; i < 6; i++) {
      const x = w * (0.22 + 0.56 * rand(i + 2500));
      const y = shoreY(w, h, x) + 1.5;
      const rx = w * (0.02 + 0.04 * rand(i + 2501));
      const ry = rx * (0.22 + 0.12 * rand(i + 2502));
      g.fillStyle = hsla(auG(nh) + 30, 16, 12, 0.7);
      g.beginPath();
      g.ellipse(x, y - 0.7, rx, ry, 0, Math.PI, TAU);
      g.fill();
      g.fillStyle = hsla(nh, 22, 3.5, 1);
      g.beginPath();
      g.ellipse(x, y + 0.3, rx * 0.98, ry * 0.95, 0, Math.PI, TAU);
      g.fill();
    }
    // Pinheiros escuros nos dois lados.
    const tr = new Path2D();
    const side: [number, number][] = [
      [-0.03, 0.3], [0.05, 0.24], [0.12, 0.16], [0.18, 0.09],
      [1.02, 0.29], [0.94, 0.22], [0.87, 0.13], [0.81, 0.07],
    ];
    for (const [xf, hf] of side) {
      const x = w * xf;
      const base = shoreY(w, h, x) + h * 0.03;
      pine(tr, x, base, Math.min(h * hf, base - y0 - 2));
    }
    g.fillStyle = hsla(nh - 30, 25, 2.5, 1);
    g.fill(tr);
    const bg = g.createLinearGradient(0, h * 0.8, 0, h);
    bg.addColorStop(0, "rgba(0,0,0,0)");
    bg.addColorStop(1, "rgba(0,0,0,0.5)");
    g.fillStyle = bg;
    g.fillRect(0, h * 0.8, w, h * 0.2);
  }
}

/** Aurora: cortinas de luz ondulando devagar sobre o lago parado, refletidas na água. */
export function nightAurora(f: Frame) {
  const { ctx, w, h, t, breath, progress } = f;
  const nh = nightHue(f.hue);
  const d = dens(ctx);
  const calm = ease(progress);
  const slow = t * (1 - 0.3 * progress);
  put(ctx, auroraBase(w, h, nh, d), 0, 0, d);
  ctx.globalCompositeOperation = "lighter";
  twinkle(ctx, w, h * 0.13, h * 0.42, t, nh, 10, 1 - 0.4 * calm, 3500);

  // Faixas da aurora: a textura é colada em fatias verticais, cada uma numa altura (a onda).
  const tex = auroraTex(w, h, nh, d);
  const T = ctx.getTransform();
  const a = T.a;
  const tileD = tex.width / 2; // uma volta, em pixels da textura
  const thD = tex.height;
  const destH = Math.round((thD * a) / d);
  const wy = h * AU_WY;
  const glow = (0.6 + 0.4 * breath) * (1 - 0.4 * calm);
  const ampK = 1 - 0.45 * calm;
  const ribbons = [
    // topo, inclinação, amplitude, ondas, velocidade, fase, deslize, brilho, fatia, fatia do reflexo, início na textura
    // (a cortina de trás, fraquinha e parada, já vem pintada na camada do céu)
    { y: 0.118, tilt: -0.015, amp: 0.016, k: 1.7, sp: 0.09, ph: 0, drift: 5, al: 0.85, sw: 20, rsw: 42, off: 0 },
  ];
  // Poucas fatias largas: cada drawImage tem custo fixo, e a onda é suave (degraus de ~2px somem no brilho).
  type Rib = (typeof ribbons)[number];
  const yAt = (R: Rib, u: number) => {
    const wave = Math.sin(u * R.k * Math.PI + slow * R.sp * 6 + R.ph) * R.amp
      + Math.sin(u * R.k * 2.3 * Math.PI - slow * R.sp * 4 + R.ph * 1.7) * R.amp * 0.3;
    return h * (R.y + R.tilt * (u - 0.5) + wave * ampK) - breath * h * 0.006;
  };
  const alAt = (R: Rib, u: number) => Math.min(1, R.al * glow * (0.78 + 0.22 * Math.sin(u * 5.5 + slow * 0.25 + R.ph)));
  const sxAt = (R: Rib, x: number) => Math.floor(frac((x + slow * R.drift) / (tileD / d) + R.off) * tileD);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // Cópia 1:1 (inclusive a espelhada): sem suavização, o navegador usa o caminho rápido.
  const exact = Math.abs(a - d) < 1e-3;
  if (exact) ctx.imageSmoothingEnabled = false;
  for (const R of ribbons) {
    for (let x = 0; x < w; x += R.sw) {
      const u = (x + R.sw / 2) / w;
      const dx = Math.round(x * a + T.e);
      const swD = Math.round((x + R.sw) * a + T.e) - dx;
      ctx.globalAlpha = alAt(R, u);
      ctx.drawImage(tex, sxAt(R, x), 0, Math.max(1, Math.round((swD * d) / a)), thD, dx, Math.round(yAt(R, u) * a + T.f), swD, destH);
    }
    // Reflexo no lago: espelhado na linha d'água, mais fraco e mais largo; só a parte que aparece.
    ctx.setTransform(1, 0, 0, -1, 0, Math.round(2 * wy * a + T.f));
    for (let x = Math.floor((w * AU_RX0) / R.rsw) * R.rsw; x < w * AU_RX1; x += R.rsw) {
      const u = (x + R.rsw / 2) / w;
      const yC = yAt(R, u);
      const visH = h * AU_SHORE - (2 * wy - (yC + thD / d));
      if (visH <= 0) continue;
      const cut = Math.min(thD, Math.ceil(visH * d));
      const cutD = Math.round((cut * a) / d);
      const dx = Math.round(x * a + T.e);
      const swD = Math.round((x + R.rsw) * a + T.e) - dx;
      ctx.globalAlpha = alAt(R, u) * 0.3 * smooth(0.1, 0.26, u) * smooth(0.9, 0.74, u);
      ctx.drawImage(tex, sxAt(R, x), thD - cut, Math.max(1, Math.round((swD * d) / a)), cut,
        dx, Math.round(yC * a + T.f) + destH - cutD, swD, cutD);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.setTransform(T);
  // Brilho da aurora deslizando na água.
  const gl = dot(`auGl${nh}`, 32, hsla(auG(nh) + 10, 60, 70, 1), hsla(auG(nh), 60, 50, 0.4), 0.2);
  for (let i = 0; i < 10; i++) {
    const z = rand(i + 2600);
    const y = wy + 6 + z * (h * AU_SHORE - wy - 12);
    const x = w * (AU_RX0 + 0.1 + frac(rand(i + 2601) + slow * (0.004 + 0.006 * z)) * (AU_RX1 - AU_RX0 - 0.2));
    spr(ctx, gl, x, y, 20 + 50 * z, 0.8 + 1.2 * z, (0.04 + 0.05 * breath) * (1 - 0.4 * calm));
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  dim(f, 0.4 * calm);
  const o = otherHue(nh);
  prewarm(auroraTexWarm(w, h, o, d), auroraWarm(w, h, o, d));
}
