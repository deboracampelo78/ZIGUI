/** Pulsos do grupo "Foco & mente". */
import {
  ambient, clamp01, ease, glowSprite, glowStroke, hsla, lerp, light, rand, TAU, vignette, type Frame,
} from "./core";

/** Mudança de tarefa — Neon: uma fita de luz que atravessa e "limpa" a tela. */
export function neon(f: Frame) {
  const { ctx, w, h, t, hue, breath, breathAt } = f;
  ambient(f);
  const top = h * 0.24;
  const bottom = h * 0.6;
  const yAt = (s: number) => bottom - (bottom - top) * breathAt(s);
  const px = Math.max(w, 360) / 14;
  const dotX = w * 0.42;
  const xOf = (s: number) => dotX + (s - t) * px;
  const from = Math.max(0, t - dotX / px);
  const to = t + (w - dotX) / px;
  const path = (a: number, b: number, offset: number) => () => {
    ctx.beginPath();
    ctx.moveTo(xOf(a), yAt(a) + offset);
    for (let s = a + 0.08; s < b; s += 0.08) ctx.lineTo(xOf(s), yAt(s) + offset);
    ctx.lineTo(xOf(b), yAt(b) + offset);
  };

  ctx.globalCompositeOperation = "lighter";
  for (let s = Math.ceil(t * 2) / 2; s < to; s += 0.5) light(ctx, glowSprite(hue, 70), xOf(s), yAt(s), 5, 0.35);
  if (t - from > 0.1) {
    for (const [offset, width, a] of [[-18, 1.2, 0.35], [18, 1.2, 0.35], [-9, 2, 0.55], [9, 2, 0.55], [0, 3, 1]] as const) {
      glowStroke(ctx, path(from, t, offset * (0.3 + 0.7 * breath)), hue + offset * 1.5, width, a);
    }
  }
  for (let i = 0; i < 30; i++) {
    const born = Math.floor(t * 6) / 6 - i / 6;
    if (born < 0) continue;
    const age = t - born;
    const seed = Math.round(born * 6);
    light(ctx, glowSprite(hue + Math.round(rand(seed + 1) * 6 - 3) * 10, 72), xOf(born) - age * 8,
      yAt(born) + (rand(seed) - 0.5) * 50 * age - age * 6, 3 + rand(seed + 2) * 5, Math.max(0, 1 - age / 5) * 0.9);
  }
  const y = yAt(t);
  light(ctx, glowSprite(hue, 75), dotX, y, 46 + breath * 26, 0.55);
  light(ctx, glowSprite(hue, 85, 60), dotX, y, 14 + breath * 6, 1);
  ctx.globalCompositeOperation = "source-over";
  vignette(f);
}

/** Preciso de foco — Foco: anéis convergindo até um ponto que fica cada vez mais nítido. */
export function lens(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  const cx = w / 2;
  const cy = h * 0.42;
  ambient(f, cx, cy, { dust: false });
  const R = Math.max(w, h) * 0.75;
  const sharp = ease(progress * 1.2);

  // Anéis viajando para dentro (efeito túnel), cada vez mais devagar.
  const n = 14;
  for (let k = 0; k < n; k++) {
    const pos = 1 - ((k / n + t * lerp(0.06, 0.025, sharp)) % 1);
    const r = R * pos * pos * (0.9 + 0.1 * breath);
    if (r < 8) continue;
    ctx.strokeStyle = hsla(hue + k * 3, 70, 70, (1 - pos) * 0.35 * (0.5 + 0.5 * breath));
    ctx.lineWidth = 1 + (1 - pos) * 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.stroke();
  }

  // Mira fina que aparece conforme o foco aumenta.
  const arm = Math.min(w, h) * 0.08;
  ctx.strokeStyle = hsla(hue, 60, 80, 0.5 * sharp);
  ctx.lineWidth = 1.2;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * arm * 0.45, cy + dy * arm * 0.45);
    ctx.lineTo(cx + dx * arm, cy + dy * arm);
    ctx.stroke();
  }

  // Ponto: começa desfocado (grande e suave) e termina nítido.
  ctx.globalCompositeOperation = "lighter";
  light(ctx, glowSprite(hue, 65, 70), cx, cy, lerp(120, 40, sharp) * (0.9 + 0.2 * breath), lerp(0.5, 0.35, sharp));
  light(ctx, glowSprite(hue + 10, 90, 50), cx, cy, lerp(30, 7, sharp), lerp(0.4, 1, sharp));
  ctx.globalCompositeOperation = "source-over";
  vignette(f, 0.6);
}

/** Quero ideias — Caleidoscópio: formas espelhadas que nunca se repetem. */
export function kaleidoscope(f: Frame) {
  const { ctx, w, h, t, breath, hue } = f;
  const cx = w / 2;
  const cy = h * 0.42;
  ambient(f, cx, cy, { dust: false, glowA: 0.6 });
  const R = Math.min(w, h * 0.85) * 0.45 * (0.8 + 0.25 * breath);
  const segs = 10;

  ctx.globalCompositeOperation = "lighter";
  for (let s = 0; s < segs; s++) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((s / segs) * TAU + t * 0.04);
    if (s % 2) ctx.scale(1, -1); // espelho
    for (let i = 0; i < 6; i++) {
      const d = R * (0.15 + 0.8 * (0.5 + 0.5 * Math.sin(t * (0.13 + i * 0.03) + i * 1.3)));
      const a = 0.28 * Math.sin(t * (0.11 + i * 0.02) + i);
      const x = Math.cos(a) * d;
      const y = Math.sin(a) * d * 0.5;
      const size = R * (0.07 + 0.08 * (0.5 + 0.5 * Math.sin(t * 0.3 + i * 2)));
      const c = hue + i * 28 + t * 4;
      if (i % 2) {
        // Triângulo.
        ctx.fillStyle = hsla(c, 85, 64, 0.42);
        ctx.beginPath();
        for (let k = 0; k < 3; k++) {
          const ang = (k / 3) * TAU + t * 0.2 + i;
          if (k) ctx.lineTo(x + Math.cos(ang) * size, y + Math.sin(ang) * size);
          else ctx.moveTo(x + Math.cos(ang) * size, y + Math.sin(ang) * size);
        }
        ctx.closePath();
        ctx.fill();
      } else {
        light(ctx, glowSprite(c, 72), x, y, size * 2, 0.75);
      }
    }
    ctx.restore();
  }
  // Moldura circular.
  glowStroke(ctx, () => {
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.05, 0, TAU);
  }, hue, 0.8, 0.35);
  light(ctx, glowSprite(hue + 40, 85), cx, cy, 12 + 8 * breath, 0.8);
  ctx.globalCompositeOperation = "source-over";
  vignette(f);
}

/** Preciso decidir — Clareza: água turva que vai assentando até ficar cristalina. */
export function clarity(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  const cx = w / 2;
  const cy = h * 0.42;
  const clear = ease(progress * 1.15);
  ambient(f, cx, cy, { dust: false, sat: 35 });

  // Sedimentos: rodopiam no começo e assentam no fundo aos poucos.
  const floor = h * 0.9;
  for (let i = 0; i < 160; i++) {
    const delay = rand(i) * 0.45;
    const settle = ease((progress - delay) / 0.5);
    const ang = rand(i + 1) * TAU + t * (0.25 + rand(i + 2) * 0.3) * (1 - settle);
    const rad = Math.min(w, h) * (0.1 + rand(i + 3) * 0.45);
    const swirlX = cx + Math.cos(ang) * rad;
    const swirlY = cy + Math.sin(ang) * rad * 0.8;
    const x = lerp(swirlX, rand(i + 4) * w, settle);
    const y = lerp(swirlY, floor + rand(i + 5) * h * 0.08, settle);
    ctx.fillStyle = hsla(lerp(30, hue, 0.3), 25, lerp(45, 30, settle), lerp(0.55, 0.35, settle));
    ctx.beginPath();
    ctx.arc(x, y, 1 + rand(i + 6) * 2.5, 0, TAU);
    ctx.fill();
  }
  // Turbidez que some.
  ctx.fillStyle = hsla(35, 25, 30, 0.28 * (1 - clear));
  ctx.fillRect(0, 0, w, h);

  // No lugar da turbidez, uma luz limpa no centro.
  ctx.globalCompositeOperation = "lighter";
  light(ctx, glowSprite(hue, 70, 60), cx, cy, Math.min(w, h) * (0.15 + 0.12 * breath) * (0.4 + 0.6 * clear), 0.15 + 0.45 * clear);
  light(ctx, glowSprite(hue + 10, 90, 40), cx, cy, 6 + 4 * clear, 0.3 + 0.7 * clear);
  // Raios de luz descendo na água limpa.
  for (let i = 0; i < 5; i++) {
    const x = w * (0.2 + i * 0.15) + Math.sin(t * 0.2 + i) * 20;
    const g = ctx.createLinearGradient(x, 0, x + 60, h);
    g.addColorStop(0, hsla(hue, 60, 80, 0.06 * clear));
    g.addColorStop(1, hsla(hue, 60, 80, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x - 20, 0);
    ctx.lineTo(x + 20, 0);
    ctx.lineTo(x + 90, h);
    ctx.lineTo(x + 30, h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalCompositeOperation = "source-over";
  vignette(f);
}

/** Quero meditar — Mandala sagrada: a "flor da vida" se desenhando aos poucos. */
export function mandala(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  const cx = w / 2;
  const cy = h * 0.42;
  ambient(f, cx, cy);
  const r = Math.min(w, h * 0.8) * 0.13 * (0.92 + 0.12 * breath);

  // Flor da vida clássica: 1 + 6 + 12 círculos em grade hexagonal.
  const centers: [number, number][] = [[0, 0]];
  for (let ring = 1; ring <= 2; ring++) {
    for (let side = 0; side < 6; side++) {
      for (let k = 0; k < ring; k++) {
        const a0 = (side / 6) * TAU;
        const a1 = ((side + 1) / 6) * TAU;
        const x = lerp(Math.cos(a0), Math.cos(a1), k / ring) * ring;
        const y = lerp(Math.sin(a0), Math.sin(a1), k / ring) * ring;
        centers.push([x, y]);
      }
    }
  }
  const shown = lerp(1, centers.length, ease(progress * 1.1));
  const rot = t * 0.02;

  ctx.globalCompositeOperation = "lighter";
  centers.forEach(([x, y], i) => {
    const appear = clamp01(shown - i);
    if (appear <= 0) return;
    const px = cx + (x * Math.cos(rot) - y * Math.sin(rot)) * r;
    const py = cy + (x * Math.sin(rot) + y * Math.cos(rot)) * r;
    ctx.strokeStyle = hsla(hue + Math.hypot(x, y) * 12, 70, 72, (0.25 + 0.3 * breath) * appear);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, TAU * appear);
    ctx.stroke();
  });
  // Círculos externos que contêm a flor.
  for (const [k, a] of [[3, 0.4], [3.15, 0.2]] as const) {
    glowStroke(ctx, () => {
      ctx.beginPath();
      ctx.arc(cx, cy, r * k, 0, TAU);
    }, hue + 20, 0.7, a * (0.4 + 0.6 * progress));
  }
  light(ctx, glowSprite(hue + 20, 80), cx, cy, r * (1.2 + 0.6 * breath), 0.5);
  ctx.globalCompositeOperation = "source-over";
  vignette(f);
}
