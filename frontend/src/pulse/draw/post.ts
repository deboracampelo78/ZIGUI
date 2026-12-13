/**
 * Pós-processamento "de cinema", aplicado por cima de TODOS os Pulsos depois do desenho:
 *
 * - Bloom: as partes claras "vazam" luz, como numa lente de câmera. Feito barato: a imagem é
 *   reduzida (o que já borra), clareada e somada de volta em duas escalas (halo curto + longo).
 * - Profundidade de campo: poucos discos grandes e desfocados passando NA FRENTE da cena
 *   (bokeh), em paralaxe lenta, dão a sensação de câmera com foco no meio.
 * - Granulação de filme: ruído fino e animado tira o aspecto de "desenho liso".
 * - Vinheta de lente suave.
 *
 * Tudo é opcional por Pulso (ver `PostFx`), e o custo é baixo: canvases pequenos e reaproveitados.
 */
import { glowSprite, rand, type Frame } from "./core";

export interface PostFx {
  bloom?: number; // 0..1.5 (padrão 0.8)
  bokeh?: number; // 0..1 (padrão 0.6); 0 desliga
  grain?: number; // 0..1 (padrão 0.5)
  vignette?: number; // 0..1 (padrão 0.45)
}

const small = { a: null as HTMLCanvasElement | null, b: null as HTMLCanvasElement | null };
let noise: HTMLCanvasElement | null = null;
let filterOk: boolean | null = null;

function canvasOf(slot: "a" | "b", w: number, h: number): HTMLCanvasElement {
  let c = small[slot];
  if (!c) c = small[slot] = document.createElement("canvas");
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return c;
}

function supportsFilter(ctx: CanvasRenderingContext2D) {
  if (filterOk === null) filterOk = typeof ctx.filter === "string";
  return filterOk;
}

/** Ruído monocromático 256×256, gerado uma vez. */
function noiseTile(): HTMLCanvasElement {
  if (noise) return noise;
  noise = document.createElement("canvas");
  noise.width = noise.height = 256;
  const g = noise.getContext("2d")!;
  const img = g.createImageData(256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return noise;
}

/** Soma a versão borrada e clareada da imagem por cima (brilho de lente). */
function bloom(ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, w: number, h: number, amount: number) {
  if (amount <= 0) return;
  const canFilter = supportsFilter(ctx);
  // Duas escalas: 1/6 (halo curto) e 1/18 (halo largo). Reduzir já borra; o filtro ajuda onde existe.
  const passes: [slot: "a" | "b", div: number, alpha: number, blur: number][] = [
    ["a", 6, 0.55, 2],
    ["b", 18, 0.45, 3],
  ];
  for (const [slot, div, alpha, blur] of passes) {
    const sw = Math.max(8, Math.round(w / div));
    const sh = Math.max(8, Math.round(h / div));
    const c = canvasOf(slot, sw, sh);
    const g = c.getContext("2d")!;
    g.globalCompositeOperation = "copy";
    g.filter = canFilter ? `brightness(0.85) contrast(1.9) saturate(1.25) blur(${blur}px)` : "none";
    g.imageSmoothingEnabled = true;
    g.drawImage(source, 0, 0, sw, sh);
    g.filter = "none";
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = Math.min(1, alpha * amount);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(c, 0, 0, source.width, source.height);
    ctx.restore();
  }
}

/** Discos grandes desfocados na frente da cena (profundidade de campo). */
function bokeh(f: Frame, amount: number) {
  if (amount <= 0) return;
  const { ctx, w, h, t, breath, hue } = f;
  const m = Math.max(w, h);
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 7; i++) {
    const depth = 0.6 + rand(i + 900) * 0.4; // perto da câmera = maior e mais rápido
    const x = (((rand(i + 910) * 1.4 - 0.2) * w + Math.sin(t * 0.05 * depth + i) * w * 0.08 + t * 4 * depth) % (w * 1.3)) - w * 0.15;
    const y = rand(i + 920) * h + Math.cos(t * 0.04 * depth + i * 2) * h * 0.05;
    const r = m * (0.05 + 0.07 * depth) * (0.95 + 0.1 * breath);
    const tw = 0.6 + 0.4 * Math.sin(t * (0.2 + rand(i) * 0.3) + i);
    ctx.globalAlpha = 1;
    const sprite = glowSprite(hue + Math.round((rand(i + 930) - 0.5) * 6) * 10, 62, 55);
    ctx.globalAlpha = Math.min(1, 0.05 * amount * tw * (0.6 + 0.6 * breath));
    ctx.drawImage(sprite, x - r, y - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
}

function grain(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number) {
  if (amount <= 0) return;
  const tile = noiseTile();
  const ox = Math.floor(Math.random() * 256);
  const oy = Math.floor(Math.random() * 256);
  ctx.save();
  ctx.globalCompositeOperation = "overlay";
  ctx.globalAlpha = 0.09 * amount;
  const pattern = ctx.createPattern(tile, "repeat");
  if (pattern) {
    ctx.translate(-ox, -oy);
    ctx.fillStyle = pattern;
    ctx.fillRect(ox, oy, w, h);
  }
  ctx.restore();
}

function lensVignette(f: Frame, amount: number) {
  if (amount <= 0) return;
  const { ctx, w, h } = f;
  const g = ctx.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.3, w / 2, h * 0.45, Math.hypot(w, h) * 0.62);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(0.7, `rgba(0,0,0,${0.18 * amount})`);
  g.addColorStop(1, `rgba(0,0,0,${0.7 * amount})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** Aplica os efeitos. `f.ctx` já está em coordenadas CSS (transform = dpr). */
export function postProcess(f: Frame, canvas: HTMLCanvasElement, fx: PostFx = {}) {
  const { bloom: b = 0.8, bokeh: k = 0.6, grain: gr = 0.5, vignette: v = 0.45 } = fx;
  bloom(f.ctx, canvas, f.w, f.h, b);
  bokeh(f, k);
  lensVignette(f, v);
  grain(f.ctx, f.w, f.h, gr);
}
