/**
 * Base dos Pulsos (Canvas 2D): tipos e ferramentas de desenho compartilhadas.
 *
 * Cada Pulso é uma função pura de desenho: recebe o tempo, a "respiração" (0 = vazio,
 * 1 = cheio) e o progresso da sessão (0..1), e redesenha o quadro inteiro. Sem estado entre
 * quadros, então pausar e retomar funcionam sem engasgos.
 *
 * Desempenho: brilhos usam "sprites" (gradientes radiais pré-desenhados) somados com
 * `globalCompositeOperation = "lighter"`, em vez de `shadowBlur`, que pesa no celular.
 */

export interface Frame {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  t: number; // segundos desde o início
  total: number; // duração total da sessão (s)
  progress: number; // 0..1
  breath: number; // 0..1 no instante t
  breathAt: (t: number) => number; // respiração em qualquer instante (para rastros)
  hue: number; // cor escolhida
}

export type Draw = (f: Frame) => void;

export const TAU = Math.PI * 2;
export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const ease = (x: number) => -(Math.cos(Math.PI * clamp01(x)) - 1) / 2;
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Pseudo-aleatório determinístico (mesmo n → mesmo valor). */
export const rand = (n: number) => {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};

export const hsla = (h: number, s: number, l: number, a: number) => `hsla(${h}, ${s}%, ${l}%, ${a})`;

// ---------- Sprites de brilho (cache) ----------
const sprites = new Map<string, HTMLCanvasElement>();

/** Bolinha de luz com borda macia; desenhada uma vez e reaproveitada. */
export function glowSprite(hue: number, lightness = 70, sat = 90): HTMLCanvasElement {
  const key = `${Math.round(hue / 4) * 4}|${lightness}|${sat}`;
  let s = sprites.get(key);
  if (!s) {
    s = document.createElement("canvas");
    s.width = s.height = 64;
    const g = s.getContext("2d")!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, hsla(hue, sat, Math.min(96, lightness + 22), 1));
    grad.addColorStop(0.18, hsla(hue, sat, lightness, 0.85));
    grad.addColorStop(0.45, hsla(hue, sat, lightness - 10, 0.22));
    grad.addColorStop(1, hsla(hue, sat, lightness - 20, 0));
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    if (sprites.size > 500) sprites.clear();
    sprites.set(key, s);
  }
  return s;
}

export function light(ctx: CanvasRenderingContext2D, sprite: HTMLCanvasElement, x: number, y: number, r: number, alpha = 1) {
  if (alpha <= 0.01 || r <= 0.5) return;
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.drawImage(sprite, x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = 1;
}

/** Traço com brilho: várias passadas largas e transparentes por baixo de uma fina. */
export function glowStroke(ctx: CanvasRenderingContext2D, path: () => void, hue: number, width: number, alpha = 1, sat = 90) {
  const passes: [number, number, number][] = [
    [width * 6, 0.05, 55],
    [width * 3, 0.1, 62],
    [width * 1.6, 0.35, 70],
    [width * 0.7, 0.9, 88],
  ];
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const [lw, a, l] of passes) {
    ctx.lineWidth = lw;
    ctx.strokeStyle = hsla(hue, sat, l, a * alpha);
    path();
    ctx.stroke();
  }
}

/** Fundo que respira + nebulosas + (opcional) poeira de luz. */
export function ambient(f: Frame, cx = f.w / 2, cy = f.h * 0.42, { dust = true, sat = 45, glowA = 1 } = {}) {
  const { ctx, w, h, t, breath, hue } = f;
  const m = Math.max(w, h);

  const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, m * 0.75);
  bg.addColorStop(0, hsla(hue, sat, 11 + 5 * breath, 1));
  bg.addColorStop(0.55, hsla(hue + 20, sat - 5, 6, 1));
  bg.addColorStop(1, hsla(hue + 30, sat - 10, 3, 1));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 3; i++) {
    const nx = w * (0.5 + 0.38 * Math.sin(t * 0.031 * (i + 1) + i * 2.1));
    const ny = h * (0.42 + 0.3 * Math.cos(t * 0.027 * (i + 1.3) + i));
    const r = m * (0.35 + 0.1 * i) * (0.9 + 0.15 * breath);
    const g = ctx.createRadialGradient(nx, ny, 0, nx, ny, r);
    g.addColorStop(0, hsla(hue + (i - 1) * 35, sat + 25, 45, (0.07 + 0.05 * breath) * glowA));
    g.addColorStop(1, hsla(hue + (i - 1) * 35, sat + 25, 45, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  if (dust) {
    for (let i = 0; i < 42; i++) {
      const depth = 0.3 + rand(i + 7) * 0.7;
      const x = (rand(i) * w + Math.sin(t * 0.2 + i) * 18 * depth + w) % w;
      const y = (((rand(i + 3) * h - t * (5 + 14 * depth)) % h) + h) % h;
      const tw = 0.55 + 0.45 * Math.sin(t * (0.6 + rand(i + 1)) + i);
      const r = (2 + depth * 9) * (0.85 + 0.3 * breath);
      light(ctx, glowSprite(hue + Math.round((rand(i + 5) - 0.5) * 5) * 10, 70, 70), x, y, r, 0.12 + 0.28 * depth * tw);
    }
  }
  ctx.globalCompositeOperation = "source-over";
}

/** Céu em degradê vertical (topo → base). */
export function sky(f: Frame, stops: [number, string][]) {
  const g = f.ctx.createLinearGradient(0, 0, 0, f.h);
  for (const [o, c] of stops) g.addColorStop(o, c);
  f.ctx.fillStyle = g;
  f.ctx.fillRect(0, 0, f.w, f.h);
}

/** Estrelas fixas piscando devagar. */
export function stars(f: Frame, count: number, maxY: number, alpha = 0.8, seed = 0) {
  const { ctx, w, t, hue } = f;
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < count; i++) {
    const tw = 0.4 + 0.6 * Math.abs(Math.sin(t * (0.3 + rand(i + seed) * 0.7) + i));
    light(ctx, glowSprite(hue + 30, 85, 25), rand(i + 100 + seed) * w, rand(i + 200 + seed) * maxY,
      1.4 + rand(i + 300 + seed) * 2.8, tw * alpha);
  }
  ctx.globalCompositeOperation = "source-over";
}

/** Silhueta de colinas (ondas somadas) preenchida até o chão. */
export function hills(f: Frame, base: number, amp: number, len: number, phase: number, color: string) {
  const { ctx, w, h } = f;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w + 10; x += 10) {
    ctx.lineTo(x, h * base - Math.sin((x / (w * len)) * TAU + phase) * h * amp
      - Math.sin((x / (w * len * 0.4)) * TAU + phase * 1.7) * h * amp * 0.3);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
}

export function vignette(f: Frame, strength = 0.55) {
  const { ctx, w, h } = f;
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}
