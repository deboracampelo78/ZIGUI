/** Pulsos do grupo "Sentimentos". */
import {
  ambient, clamp01, ease, glowSprite, glowStroke, hills, hsla, lerp, light, rand, sky, stars, TAU, vignette,
  type Frame,
} from "./core";

/** Desânimo — Flor: um broto que vai desabrochando ao longo do minuto. */
export function bloom(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  const cx = w / 2;
  const cy = h * 0.42;
  ambient(f, cx, cy);
  const R = Math.min(w, h * 0.8) * 0.4;
  const grow = 0.45 + 0.55 * ease(progress * 1.3);

  ctx.globalCompositeOperation = "lighter";
  const layers = [
    { n: 12, len: 1.0, wid: 0.22, rot: t * 0.03, hueShift: 30, a: 0.16, from: 0.35 },
    { n: 8, len: 0.78, wid: 0.32, rot: -t * 0.045 + 0.2, hueShift: 0, a: 0.22, from: 0.1 },
    { n: 6, len: 0.5, wid: 0.42, rot: t * 0.06 + 0.5, hueShift: -25, a: 0.3, from: 0 },
  ];
  const open = (0.35 + 0.65 * breath) * grow;
  for (const L of layers) {
    const appear = ease((progress - L.from) / 0.3);
    if (appear <= 0.01) continue;
    for (let i = 0; i < L.n; i++) {
      const len = R * L.len * open * (0.6 + 0.4 * appear);
      const wid = len * L.wid;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(L.rot + (i / L.n) * TAU);
      const g = ctx.createLinearGradient(0, 0, len, 0);
      g.addColorStop(0, hsla(hue + L.hueShift, 85, 70, L.a * 1.4 * appear));
      g.addColorStop(1, hsla(hue + L.hueShift + 20, 85, 55, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(len * 0.3, -wid, len * 0.75, -wid * 0.8, len, 0);
      ctx.bezierCurveTo(len * 0.75, wid * 0.8, len * 0.3, wid, 0, 0);
      ctx.fill();
      ctx.strokeStyle = hsla(hue + L.hueShift, 90, 80, L.a * 0.9 * appear);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
  }
  const spikes = 36;
  const crown = R * (0.55 + 0.5 * breath) * grow;
  glowStroke(ctx, () => {
    ctx.beginPath();
    for (let i = 0; i <= spikes * 2; i++) {
      const a = -t * 0.02 + (i / (spikes * 2)) * TAU;
      const r = i % 2 ? crown * 0.94 : crown;
      if (i) ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      else ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
  }, hue + 15, 0.8, 0.5);
  for (let i = 0; i < 24; i++) {
    const life = (t * 0.25 + rand(i)) % 1;
    const a = rand(i + 50) * TAU + t * 0.05;
    const r = life * R * 1.1 * grow;
    light(ctx, glowSprite(hue + 40, 78), cx + Math.cos(a) * r, cy + Math.sin(a) * r - life * 20, 3 + 4 * (1 - life),
      (1 - life) * 0.8);
  }
  light(ctx, glowSprite(hue + 30, 80), cx, cy, (40 + 30 * breath) * (0.7 + 0.3 * grow), 0.8);
  ctx.globalCompositeOperation = "source-over";
  vignette(f);
}

/** Saudades — Lanternas: lanternas de papel subindo devagar no céu noturno. */
export function lanterns(f: Frame) {
  const { ctx, w, h, t, breath, hue } = f;
  sky(f, [
    [0, hsla(250, 45, 5, 1)],
    [0.65, hsla(275, 40, 12, 1)],
    [1, hsla(hue, 50, 14, 1)],
  ]);
  stars({ ...f, hue: 220 }, 50, h * 0.6, 0.5);
  // Brilho quente no horizonte.
  const g = ctx.createRadialGradient(w / 2, h, 0, w / 2, h, h * 0.6);
  g.addColorStop(0, hsla(hue, 80, 45, 0.3));
  g.addColorStop(1, hsla(hue, 80, 45, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  const every = 1.8;
  const life = 16;
  const newest = Math.floor(t / every) + 6; // já começa com algumas no céu
  const list: [number, number, number, number][] = [];
  for (let n = newest; n > newest - Math.ceil(life / every); n--) {
    const age = t + 6 * every - n * every;
    if (age < 0 || age > life) continue;
    const k = age / life;
    const depth = 0.35 + rand(n) * 0.65;
    const x = rand(n + 1) * w + Math.sin(age * 0.5 + n) * 18 * depth;
    const y = h * (1.05 - k * 1.15 * (0.6 + 0.4 * depth));
    list.push([x, y, depth, 1 - Math.max(0, (k - 0.75) / 0.25)]);
  }
  list.sort((a, b) => a[2] - b[2]); // as mais distantes primeiro
  for (const [x, y, depth, fade] of list) {
    const s = 10 + depth * 20;
    ctx.globalCompositeOperation = "lighter";
    light(ctx, glowSprite(hue, 65, 90), x, y, s * (3 + breath), 0.35 * fade);
    ctx.globalCompositeOperation = "source-over";
    const body = ctx.createLinearGradient(x, y - s, x, y + s);
    body.addColorStop(0, hsla(hue + 10, 85, 70, 0.95 * fade));
    body.addColorStop(1, hsla(hue - 5, 90, 50, 0.95 * fade));
    ctx.fillStyle = body;
    ctx.beginPath(); // corpo levemente trapezoidal
    ctx.moveTo(x - s * 0.55, y - s * 0.8);
    ctx.lineTo(x + s * 0.55, y - s * 0.8);
    ctx.quadraticCurveTo(x + s * 0.7, y, x + s * 0.42, y + s * 0.75);
    ctx.lineTo(x - s * 0.42, y + s * 0.75);
    ctx.quadraticCurveTo(x - s * 0.7, y, x - s * 0.55, y - s * 0.8);
    ctx.fill();
    ctx.fillStyle = hsla(hue + 20, 100, 88, (0.6 + 0.4 * breath) * fade); // chama
    ctx.beginPath();
    ctx.ellipse(x, y + s * 0.55, s * 0.16, s * 0.12, 0, 0, TAU);
    ctx.fill();
  }
  hills(f, 0.93, 0.02, 1.3, 0.8, hsla(260, 30, 4, 1));
  vignette(f, 0.5);
}

/** Preciso de carinho — Abraço: um coração que pulsa, envolvido por dois braços de luz. */
export function embrace(f: Frame) {
  const { ctx, w, h, t, breath, hue } = f;
  const cx = w / 2;
  const cy = h * 0.42;
  ambient(f, cx, cy);
  const m = Math.min(w, h * 0.8);
  const s = m * (0.012 + 0.0035 * breath);

  // Coração (curva paramétrica clássica).
  const heart = () => {
    ctx.beginPath();
    for (let i = 0; i <= 120; i++) {
      const a = (i / 120) * TAU;
      const x = 16 * Math.sin(a) ** 3;
      const y = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
      if (i) ctx.lineTo(cx + x * s, cy - y * s);
      else ctx.moveTo(cx + x * s, cy - y * s);
    }
    ctx.closePath();
  };
  ctx.globalCompositeOperation = "lighter";
  light(ctx, glowSprite(hue, 65, 85), cx, cy, m * (0.3 + 0.08 * breath), 0.35);
  heart();
  const fill = ctx.createRadialGradient(cx, cy - s * 4, 0, cx, cy, s * 18);
  fill.addColorStop(0, hsla(hue + 10, 90, 75, 0.8));
  fill.addColorStop(1, hsla(hue - 10, 85, 50, 0.35));
  ctx.fillStyle = fill;
  ctx.fill();
  glowStroke(ctx, heart, hue + 5, 1.2, 0.6);

  // Dois braços que se fecham ao inspirar.
  const R = m * 0.34;
  const close = 0.35 + 0.6 * breath;
  for (const side of [-1, 1]) {
    glowStroke(ctx, () => {
      ctx.beginPath();
      const start = Math.PI / 2 + side * 0.25;
      const end = start + side * Math.PI * close;
      ctx.arc(cx, cy, R, start, end, side < 0);
    }, hue + 20, 2.2, 0.7);
  }

  // Coraçõezinhos subindo.
  for (let i = 0; i < 12; i++) {
    const life = (t * (0.06 + rand(i) * 0.04) + rand(i + 1)) % 1;
    light(ctx, glowSprite(hue + rand(i) * 30, 75), cx + (rand(i + 2) - 0.5) * w * 0.8 + Math.sin(t + i) * 10,
      h * (1 - life), 4 + rand(i + 3) * 6, (1 - life) * 0.6);
  }
  ctx.globalCompositeOperation = "source-over";
  vignette(f);
}

/** Gratidão — Vaga-lumes: um campo ao anoitecer, com vaga-lumes surgindo um a um. */
export function fireflies(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  sky(f, [
    [0, hsla(230, 40, 6, 1)],
    [0.7, hsla(200, 35, 12, 1)],
    [1, hsla(150, 30, 8, 1)],
  ]);
  stars({ ...f, hue: 210 }, 30, h * 0.45, 0.45);
  hills(f, 0.8, 0.03, 1.2, 1, hsla(150, 30, 6, 1));

  // Capim balançando.
  ctx.strokeStyle = hsla(140, 30, 9, 1);
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 90; i++) {
    const x = rand(i) * w;
    const gh = h * (0.08 + rand(i + 1) * 0.12);
    const sway = Math.sin(t * 0.8 + i) * 8;
    ctx.beginPath();
    ctx.moveTo(x, h);
    ctx.quadraticCurveTo(x + sway * 0.3, h - gh * 0.6, x + sway, h - gh);
    ctx.stroke();
  }

  // Vaga-lumes: aparecem aos poucos (de 6 a 50).
  const count = Math.round(lerp(6, 50, ease(progress * 1.2)));
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < count; i++) {
    const appear = clamp01((progress * 50 - i + 6) / 3);
    const x = w * (0.08 + rand(i + 10) * 0.84) + Math.sin(t * (0.3 + rand(i) * 0.3) + i) * 30;
    const y = h * (0.35 + rand(i + 20) * 0.55) + Math.cos(t * (0.25 + rand(i + 1) * 0.3) + i * 2) * 20;
    const blink = Math.max(0, Math.sin(t * (0.8 + rand(i + 2) * 0.6) + i * 4));
    const a = (0.25 + 0.75 * blink) * (0.6 + 0.4 * breath) * appear;
    light(ctx, glowSprite(hue, 70, 90), x, y, 18 + 8 * breath, a * 0.45);
    light(ctx, glowSprite(hue + 10, 85, 80), x, y, 4, a);
  }
  ctx.globalCompositeOperation = "source-over";
  vignette(f, 0.5);
}

/** Me animar — Fogos: fogos coloridos estourando, cada vez mais. */
export function fireworks(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  sky(f, [
    [0, hsla(250, 45, 5, 1)],
    [1, hsla(hue, 40, 10, 1)],
  ]);
  stars({ ...f, hue: 220 }, 40, h * 0.7, 0.4);

  const rocket = 0.8; // subida
  const burst = 2.6; // duração da explosão
  ctx.globalCompositeOperation = "lighter";
  // Mais fogos com o passar do tempo: intervalo cai de 1.6s para 0.7s.
  const interval = lerp(1.6, 0.7, ease(progress));
  const newest = Math.floor(t / interval);
  for (let n = newest; n > newest - 6 && n >= 0; n--) {
    const age = t - n * interval;
    if (age > rocket + burst) continue;
    const x = w * (0.15 + rand(n) * 0.7);
    const y = h * (0.15 + rand(n + 1) * 0.35);
    const c = hue + Math.round((rand(n + 2) - 0.5) * 6) * 25; // variação colorida em torno da cor escolhida
    if (age < rocket) {
      const k = age / rocket;
      const ry = lerp(h, y, ease(k));
      light(ctx, glowSprite(c, 80, 60), x, ry, 4, 1);
      for (let i = 1; i < 10; i++) light(ctx, glowSprite(c, 70, 60), x, ry + i * 7, 3, (1 - i / 10) * 0.5);
      continue;
    }
    const a = age - rocket;
    const k = a / burst;
    const radius = Math.min(w, h) * (0.12 + rand(n + 3) * 0.1) * (0.85 + 0.3 * breath) * ease(Math.min(1, a * 1.6));
    // Duas camadas de faíscas (externa e interna), com rastro até o centro: explosão "cheia".
    for (const [layer, parts, scale] of [[0, 40, 1], [1, 24, 0.55]] as const) {
      for (let i = 0; i < parts; i++) {
        const ang = (i / parts) * TAU + rand(n + 4 + layer);
        const rr = radius * scale * (0.9 + rand(n * 7 + i) * 0.2);
        const px = x + Math.cos(ang) * rr;
        const py = y + Math.sin(ang) * rr + k * k * 40; // gravidade
        const fade = (1 - k) * (0.7 + 0.3 * Math.sin(t * 20 + i));
        const cc = c + layer * 40 + (i % 3) * 12;
        light(ctx, glowSprite(cc, 72), px, py, 3.5 + 3 * (1 - k), fade);
        for (let j = 1; j <= 3; j++) {
          light(ctx, glowSprite(cc, 65), lerp(x, px, 1 - j * 0.18), lerp(y, py, 1 - j * 0.18), 2.2, fade * (0.5 - j * 0.12));
        }
      }
    }
    light(ctx, glowSprite(c, 70, 80), x, y, radius * 1.2, (1 - k) * 0.12);
  }
  ctx.globalCompositeOperation = "source-over";
  hills(f, 0.94, 0.015, 1.4, 0, hsla(250, 30, 4, 1));
  vignette(f, 0.45);
}

/** Preciso de coragem — Montanha: um ponto de luz sobe a trilha em zigue-zague até o cume. */
export function mountain(f: Frame) {
  const { ctx, w, h, breath, hue, progress } = f;
  const climb = ease(progress * 1.05);
  sky(f, [
    [0, hsla(235, 45, lerp(5, 12, climb), 1)],
    [0.6, hsla(lerp(260, hue + 360, climb), 45, lerp(10, 26, climb), 1)],
    [1, hsla(hue, 60, lerp(14, 40, climb), 1)],
  ]);
  stars({ ...f, hue: 220 }, 50, h * 0.5, 0.7 * (1 - climb * 0.8));

  const peakX = w / 2;
  const peakY = h * 0.2;
  const baseY = h * 0.92;
  const half = Math.max(w * 0.7, h * 0.45);
  // Montanhas ao fundo.
  hills(f, 0.8, 0.06, 0.7, 1.4, hsla(240, 25, 9, 1));
  // Montanha principal.
  const mg = ctx.createLinearGradient(0, peakY, 0, baseY);
  mg.addColorStop(0, hsla(hue, 25, lerp(22, 38, climb), 1));
  mg.addColorStop(0.25, hsla(240, 20, 14, 1));
  mg.addColorStop(1, hsla(240, 25, 6, 1));
  ctx.fillStyle = mg;
  ctx.beginPath();
  ctx.moveTo(peakX - half, h);
  ctx.lineTo(peakX - half * 0.3, h * 0.55);
  ctx.lineTo(peakX - half * 0.12, h * 0.42);
  ctx.lineTo(peakX, peakY);
  ctx.lineTo(peakX + half * 0.16, h * 0.38);
  ctx.lineTo(peakX + half * 0.34, h * 0.5);
  ctx.lineTo(peakX + half, h);
  ctx.closePath();
  ctx.fill();

  // Trilha em zigue-zague (base → cume).
  const turns = 7;
  const point = (k: number): [number, number] => {
    const y = lerp(baseY, peakY + h * 0.02, k);
    const width = lerp(half * 0.5, 0, k);
    const zig = ((k * turns) % 1) * 2 - 1; // -1..1 em dente de serra
    const tri = 1 - Math.abs(zig) * 2; // onda triangular
    return [peakX + tri * width * 0.5, y];
  };
  const trail = () => {
    ctx.beginPath();
    for (let i = 0; i <= 200; i++) {
      const [x, y] = point(i / 200);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
  };
  ctx.setLineDash([3, 7]);
  ctx.strokeStyle = hsla(hue, 40, 70, 0.25);
  ctx.lineWidth = 1.5;
  trail();
  ctx.stroke();
  ctx.setLineDash([]);
  // Caminho já percorrido, brilhando.
  glowStroke(ctx, () => {
    ctx.beginPath();
    const steps = Math.max(2, Math.round(200 * climb));
    for (let i = 0; i <= steps; i++) {
      const [x, y] = point((i / steps) * climb);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
  }, hue, 1.4, 0.8);

  ctx.globalCompositeOperation = "lighter";
  // Estrela no cume: acende mais conforme você se aproxima.
  light(ctx, glowSprite(hue + 20, 75, 80), peakX, peakY - 6, 30 + 60 * climb + 15 * breath, 0.25 + 0.6 * climb);
  light(ctx, glowSprite(hue + 20, 90, 60), peakX, peakY - 6, 5 + 4 * climb, 0.6 + 0.4 * climb);
  // Você, subindo.
  const [x, y] = point(climb);
  light(ctx, glowSprite(hue, 75), x, y, 24 + 14 * breath, 0.6);
  light(ctx, glowSprite(hue, 90, 60), x, y, 6 + 2 * breath, 1);
  ctx.globalCompositeOperation = "source-over";
  vignette(f, 0.45);
}
