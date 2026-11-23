/** Pulsos do grupo "Acalmar". */
import {
  ambient, ease, glowSprite, glowStroke, hsla, lerp, light, rand, TAU, vignette, type Frame,
} from "./core";

/** Mente acelerada — Fio: cometa que começa rápido e vai desacelerando. */
export function thread(f: Frame) {
  const { ctx, w, h, t, breath, hue, total } = f;
  const cx = w / 2;
  const cy = h * 0.42;
  ambient(f, cx, cy);
  const s = Math.min(w, h * 0.8) * 0.38 * (0.62 + 0.38 * breath);
  const d = t * 0.05;
  const at = (u: number): [number, number] => [cx + Math.sin(3 * u + d) * s, cy + Math.sin(2 * u) * s * 0.8];
  // Velocidade cai de v0 para v1 ao longo da sessão; a posição é a integral disso.
  const v0 = 0.75;
  const v1 = 0.18;
  const T = Math.max(1, total);
  const tc = Math.min(t, T);
  const head = v0 * tc + ((v1 - v0) * tc * tc) / (2 * T) + Math.max(0, t - T) * v1;
  const speed = lerp(v0, v1, Math.min(1, t / T));

  ctx.globalCompositeOperation = "lighter";
  ctx.strokeStyle = hsla(hue, 70, 60, 0.1);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let u = 0; u <= TAU + 0.02; u += 0.02) {
    const [x, y] = at(u);
    if (u) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  }
  ctx.stroke();

  const len = 1.2 + speed * 2.4; // rastro mais longo quando rápido
  for (let i = 0; i < 90; i++) {
    const k = i / 90;
    const [x, y] = at(head - len + k * len);
    light(ctx, glowSprite(hue - 40 + Math.round(k * 5) * 10, 70), x, y, 2 + k * 9, k * k * 0.5);
  }
  const [hx, hy] = at(head);
  light(ctx, glowSprite(hue + 10, 75), hx, hy, 40 + 20 * breath, 0.6);
  light(ctx, glowSprite(hue + 10, 90, 50), hx, hy, 10 + 4 * breath, 1);
  ctx.globalCompositeOperation = "source-over";
  vignette(f);
}

/** Ansiedade — Maré: céu estrelado, lua e ondas que vão ficando lisas. */
export function tide(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  const mx = w * 0.68;
  const my = h * 0.2;
  ambient(f, mx, my);
  const surface = h * (0.78 - 0.24 * breath);
  const calm = 1 - 0.75 * ease(progress);

  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 70; i++) {
    const tw = 0.4 + 0.6 * Math.abs(Math.sin(t * (0.4 + rand(i) * 0.8) + i));
    light(ctx, glowSprite(hue + 30, 85, 30), rand(i + 100) * w, rand(i + 200) * surface * 0.95, 1.5 + rand(i + 300) * 3, tw * 0.8);
  }
  light(ctx, glowSprite(hue + 30, 70, 40), mx, my, 120 + 70 * breath, 0.35 + 0.25 * breath);
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = hsla(hue + 30, 40, 86, 0.95);
  ctx.beginPath();
  ctx.arc(mx, my, 22 + 4 * breath, 0, TAU);
  ctx.fill();

  for (let i = 0; i < 6; i++) {
    const level = surface + i * h * 0.045;
    const amp = h * 0.016 * (1 + i * 0.4) * (0.6 + 0.4 * breath) * calm;
    const len = w * (0.5 + i * 0.13);
    const speed = (0.25 + i * 0.08) * (0.5 + 0.5 * calm);
    const dir = i % 2 ? 1 : -1;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w + 10; x += 10) {
      ctx.lineTo(x, level + Math.sin((x / len) * TAU + t * speed * dir + i) * amp
        + Math.sin((x / (len * 0.37)) * TAU - t * speed * 1.7) * amp * 0.3);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, level - amp, 0, h);
    g.addColorStop(0, hsla(hue - i * 7, 50, 46 - i * 5, 0.32 + i * 0.08));
    g.addColorStop(1, hsla(hue - i * 7 + 20, 45, 8, 0.9));
    ctx.fillStyle = g;
    ctx.fill();
  }

  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 26; i++) {
    const y = surface + 6 + (i * (h - surface)) / 26;
    const x = mx + Math.sin(t * 1.4 + i * 0.9) * (10 + i * 4) * 0.6 * calm;
    const len = (24 + rand(i) * 40) * (1 - i / 34);
    const a = (0.55 - i / 50) * (0.6 + 0.4 * Math.sin(t * 2 + i));
    ctx.fillStyle = hsla(hue + 30, 60, 80, Math.max(0, a) * (0.5 + 0.5 * breath));
    ctx.fillRect(x - len / 2, y, len, 1.6);
  }
  ctx.globalCompositeOperation = "source-over";
  vignette(f);
}

/** Pânico — Âncora: centro firme, chão e ondas lentas, quase sem estímulo. */
export function anchor(f: Frame) {
  const { ctx, w, h, t, breath, hue } = f;
  const cx = w / 2;
  const cy = h * 0.42;
  ambient(f, cx, cy, { dust: false, sat: 30, glowA: 0.6 });
  const m = Math.min(w, h * 0.8);

  const gy = cy + m * 0.48;
  const ground = ctx.createLinearGradient(0, gy, 0, h);
  ground.addColorStop(0, hsla(hue, 30, 14, 0.9));
  ground.addColorStop(1, hsla(hue, 30, 5, 1));
  ctx.fillStyle = ground;
  ctx.fillRect(0, gy, w, h - gy);
  const line = ctx.createLinearGradient(0, 0, w, 0);
  line.addColorStop(0, hsla(hue, 40, 70, 0));
  line.addColorStop(0.5, hsla(hue, 40, 70, 0.45));
  line.addColorStop(1, hsla(hue, 40, 70, 0));
  ctx.fillStyle = line;
  ctx.fillRect(0, gy, w, 1.5);

  for (let k = 0; k < 4; k++) {
    const age = ((t + k * 3) % 12) / 12;
    ctx.strokeStyle = hsla(hue, 40, 75, (1 - age) * 0.22);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, m * (0.12 + age * 0.4), 0, TAU);
    ctx.stroke();
  }

  const ring = m * (0.16 + 0.17 * breath);
  glowStroke(ctx, () => {
    ctx.beginPath();
    ctx.arc(cx, cy, ring, 0, TAU);
  }, hue, 2, 0.75, 45);
  ctx.globalCompositeOperation = "lighter";
  light(ctx, glowSprite(hue, 72, 40), cx, cy, m * 0.2, 0.35);
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = hsla(hue, 35, 82, 0.95);
  ctx.beginPath();
  ctx.arc(cx, cy, m * (0.07 + 0.008 * breath), 0, TAU);
  ctx.fill();
  vignette(f, 0.45);
}

/** Sobrecarga — Constelação: estrelas bagunçadas que se organizam em órbitas. */
export function constellation(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  const cx = w / 2;
  const cy = h * 0.42;
  ambient(f, cx, cy);
  const m = Math.min(w, h * 0.85);
  const order = ease(progress * 1.4);
  const n = 72;
  const pts: [number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const ring = i % 4;
    const r = m * (0.08 + ring * 0.095) * (0.55 + 0.6 * breath) + Math.sin(t * 0.9 + i) * 5;
    const a = rand(i) * TAU + t * (0.035 + ring * 0.015) * (ring % 2 ? 1 : -1);
    const sx = rand(i + 400) * w + Math.sin(t * 0.7 + i * 2) * 30;
    const sy = rand(i + 500) * h * 0.85 + Math.cos(t * 0.6 + i) * 30;
    pts.push([lerp(sx, cx + Math.cos(a) * r, order), lerp(sy, cy + Math.sin(a) * r * 0.82, order), i]);
  }
  const maxD = m * (0.1 + 0.06 * order);
  ctx.globalCompositeOperation = "lighter";
  ctx.lineWidth = 1;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dx = pts[i][0] - pts[j][0];
      const dy = pts[i][1] - pts[j][1];
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < maxD) {
        ctx.strokeStyle = hsla(hue + (i % 4) * 15, 80, 70, (1 - d / maxD) * 0.2);
        ctx.beginPath();
        ctx.moveTo(pts[i][0], pts[i][1]);
        ctx.lineTo(pts[j][0], pts[j][1]);
        ctx.stroke();
      }
    }
  }
  for (const [x, y, i] of pts) {
    const tw = 0.45 + 0.55 * Math.abs(Math.sin(t * 1.1 + i * 1.7));
    light(ctx, glowSprite(hue + (i % 4) * 15, 72), x, y, i % 9 === 0 ? 13 : 6, tw * 0.75);
  }
  light(ctx, glowSprite(hue + 20, 70), cx, cy, (60 + 40 * breath) * order, 0.15);
  ctx.globalCompositeOperation = "source-over";
  vignette(f);
}

/** Irritação — Brasa: faíscas quentes que esfriam até a cor escolhida. */
export function ember(f: Frame) {
  const { ctx, w, h, t, breath, progress } = f;
  const cool = ease(progress * 1.2);
  const hue = lerp(8, f.hue, cool); // começa vermelho e esfria até a cor escolhida
  ambient({ ...f, hue }, w / 2, h * 0.9);

  ctx.globalCompositeOperation = "lighter";
  const heat = ctx.createLinearGradient(0, h, 0, h * 0.45);
  heat.addColorStop(0, hsla(hue, 90, 50, (0.35 - 0.2 * cool) * (0.6 + 0.4 * breath)));
  heat.addColorStop(1, hsla(hue, 90, 50, 0));
  ctx.fillStyle = heat;
  ctx.fillRect(0, h * 0.45, w, h * 0.55);

  const speed = lerp(1.0, 0.45, cool);
  for (let i = 0; i < 90; i++) {
    const life = (t * speed * (0.12 + rand(i) * 0.1) + rand(i + 1)) % 1;
    const x = rand(i + 2) * w + Math.sin(t * 0.8 + i) * 30 * life + Math.sin(life * 9 + i) * 10 * (1 - cool);
    const y = h * (1.02 - life * 1.05);
    const size = (2 + rand(i + 3) * 6) * (1 - life * 0.6);
    const flicker = 0.6 + 0.4 * Math.sin(t * 6 * (1 - cool) + i * 3);
    light(ctx, glowSprite(hue + (rand(i + 4) - 0.5) * 30, 68), x, y, size * 2.2, (1 - life) * flicker * 0.9);
  }
  ctx.globalCompositeOperation = "source-over";
  vignette(f);
}

/** Preciso respirar — Bolha: uma esfera furta-cor que enche e esvazia. */
export function bubble(f: Frame) {
  const { ctx, w, h, t, breath, hue } = f;
  const cx = w / 2;
  const cy = h * 0.42;
  ambient(f, cx, cy);
  const m = Math.min(w, h * 0.8);
  const r = m * (0.16 + 0.2 * breath);

  // Corpo translúcido.
  const body = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r);
  body.addColorStop(0, hsla(hue + 20, 80, 85, 0.14));
  body.addColorStop(0.7, hsla(hue, 70, 60, 0.08));
  body.addColorStop(1, hsla(hue - 20, 80, 70, 0.3));
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fill();

  // Borda furta-cor girando devagar.
  ctx.globalCompositeOperation = "lighter";
  const rim = typeof ctx.createConicGradient === "function" ? ctx.createConicGradient(t * 0.25, cx, cy) : null;
  if (rim) {
    for (let i = 0; i <= 6; i++) rim.addColorStop(i / 6, hsla(hue + i * 60, 85, 70, 0.55));
    ctx.strokeStyle = rim;
  } else {
    ctx.strokeStyle = hsla(hue, 85, 70, 0.55);
  }
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.stroke();
  ctx.lineWidth = 10;
  ctx.globalAlpha = 0.15;
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Reflexos de luz.
  ctx.fillStyle = hsla(0, 0, 100, 0.35);
  ctx.beginPath();
  ctx.ellipse(cx - r * 0.38, cy - r * 0.42, r * 0.18, r * 0.08, -0.7, 0, TAU);
  ctx.fill();
  light(ctx, glowSprite(hue + 30, 90, 30), cx + r * 0.42, cy + r * 0.4, r * 0.08, 0.6);

  // Bolhinhas subindo.
  for (let i = 0; i < 16; i++) {
    const life = (t * (0.05 + rand(i) * 0.05) + rand(i + 1)) % 1;
    const bx = rand(i + 2) * w + Math.sin(t + i) * 12;
    const by = h * (1.05 - life * 1.1);
    const br = 3 + rand(i + 3) * 9;
    ctx.strokeStyle = hsla(hue + rand(i) * 80, 80, 75, (1 - life) * 0.45);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, TAU);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = "source-over";
  vignette(f);
}
