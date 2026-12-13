/** Pulsos do grupo "Corpo". */
import {
  ambient, clamp01, ease, glowSprite, glowStroke, hills, hsla, lerp, light, rand, sky, stars, TAU, vignette, type Frame,
} from "./core";

/** Bom dia — Nascer do sol: o sol sobe e o céu passa da madrugada ao dourado. */
export function sunrise(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  const rise = ease(progress * 1.15);
  const sunX = w / 2;
  const sunY = lerp(h * 0.74, h * 0.34, rise);

  // Matiz vai do violeta ao tom escolhido passando pelo rosa (nunca pelo verde).
  sky(f, [
    [0, hsla(lerp(235, 215, rise), 45, lerp(6, 16, rise), 1)],
    [0.55, hsla(lerp(260, hue + 370, rise), 50, lerp(12, 34, rise), 1)],
    [0.8, hsla(hue, 75, lerp(22, 55, rise), 1)],
    [1, hsla(hue - 10, 70, lerp(16, 40, rise), 1)],
  ]);
  stars({ ...f, hue: 200 }, 50, h * 0.5, 0.8 * (1 - rise));

  ctx.globalCompositeOperation = "lighter";
  ctx.save();
  ctx.translate(sunX, sunY);
  ctx.rotate(t * 0.02);
  const rayLen = Math.max(w, h) * 0.8;
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * TAU;
    const g = ctx.createLinearGradient(0, 0, Math.cos(a) * rayLen, Math.sin(a) * rayLen);
    g.addColorStop(0, hsla(hue + 10, 90, 75, (0.025 + 0.045 * breath) * (0.4 + 0.6 * rise)));
    g.addColorStop(1, hsla(hue + 10, 90, 75, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, rayLen, a - 0.06, a + 0.06);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  const sr = Math.min(w, h) * 0.09;
  light(ctx, glowSprite(hue + 10, 70, 90), sunX, sunY, sr * (4.5 + 2 * breath), 0.5 + 0.2 * rise);
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = hsla(hue + 15, 95, 82, 1);
  ctx.beginPath();
  ctx.arc(sunX, sunY, sr * (1 + 0.06 * breath), 0, TAU);
  ctx.fill();

  hills(f, 0.78, 0.05, 0.9, 0, hsla(lerp(250, hue + 340, rise * 0.6), 30, lerp(8, 20, rise), 0.85));
  hills(f, 0.86, 0.04, 0.6, 2, hsla(lerp(250, hue + 340, rise * 0.6), 30, lerp(5, 12, rise), 1));
  vignette(f, 0.35);
}

/** Contorno de cápsula (retângulo com pontas arredondadas). */
function capsulePath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  const r = w / 2;
  ctx.beginPath();
  ctx.moveTo(x, y + r);
  ctx.arc(x + r, y + r, r, Math.PI, 0);
  ctx.lineTo(x + w, y + h - r);
  ctx.arc(x + r, y + h - r, r, 0, Math.PI);
  ctx.closePath();
}

/**
 * Cansaço — Recarga: uma cápsula de luz que vai enchendo a cada respiração. Ao inspirar o
 * líquido sobe e brilha; bolhinhas sobem por dentro; no fim fica "carregada" e solta faíscas.
 */
export function recharge(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  ambient(f, w / 2, h * 0.42, { dust: true, sat: 40, glowA: 0.8 });

  const mn = Math.min(w, h * 0.78);
  const cw = mn * 0.26;
  const ch = mn * 0.58;
  const x = w / 2 - cw / 2;
  const y = h * 0.42 - ch / 2;
  const charge = lerp(0.1, 1, ease(progress * 1.08)); // nível da sessão
  const level = clamp01(charge * (0.9 + 0.1 * breath)); // respira junto
  const full = clamp01((progress - 0.88) / 0.12);

  // Halo atrás da cápsula: cresce ao inspirar e com a carga.
  ctx.globalCompositeOperation = "lighter";
  light(ctx, glowSprite(hue, 60, 80), w / 2, h * 0.42, mn * (0.45 + 0.12 * breath) * (0.7 + 0.5 * charge),
    0.18 + 0.2 * breath + 0.25 * full);
  ctx.globalCompositeOperation = "source-over";

  // Vidro: fundo escuro translúcido.
  capsulePath(ctx, x, y, cw, ch);
  ctx.fillStyle = hsla(hue, 30, 8, 0.75);
  ctx.fill();

  // Líquido de luz (recortado pela cápsula), com superfície ondulando.
  ctx.save();
  capsulePath(ctx, x, y, cw, ch);
  ctx.clip();
  const top = y + ch * (1 - level);
  const g = ctx.createLinearGradient(0, top, 0, y + ch);
  g.addColorStop(0, hsla(hue + 10, 90, 68 + 8 * breath, 0.95));
  g.addColorStop(1, hsla(hue - 15, 85, 38, 0.95));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x - 2, y + ch + 2);
  for (let i = 0; i <= 24; i++) {
    const px = x + (cw * i) / 24;
    const wave = Math.sin(i * 0.6 + t * 2.1) * cw * 0.035 + Math.sin(i * 0.25 - t * 1.3) * cw * 0.025;
    ctx.lineTo(px, top + wave * (1 - full * 0.6));
  }
  ctx.lineTo(x + cw + 2, y + ch + 2);
  ctx.closePath();
  ctx.fill();

  // Bolhinhas subindo dentro do líquido (mais rápidas ao inspirar).
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 18; i++) {
    const speed = 0.06 + rand(i) * 0.08;
    const k = (rand(i + 9) + t * speed * (0.8 + 0.6 * breath)) % 1;
    const by = y + ch - k * ch;
    if (by < top) continue;
    const bx = x + cw * (0.2 + 0.6 * rand(i + 3)) + Math.sin(t * 1.5 + i) * cw * 0.05;
    light(ctx, glowSprite(hue + 20, 85, 50), bx, by, cw * (0.05 + 0.05 * rand(i + 5)), 0.5);
  }
  // Brilho na superfície.
  light(ctx, glowSprite(hue + 15, 85, 80), w / 2, top, cw * (0.9 + 0.3 * breath), 0.35 + 0.25 * breath);
  ctx.globalCompositeOperation = "source-over";
  // Reflexo do vidro.
  const shine = ctx.createLinearGradient(x, 0, x + cw, 0);
  shine.addColorStop(0, "rgba(255,255,255,0)");
  shine.addColorStop(0.2, "rgba(255,255,255,0.10)");
  shine.addColorStop(0.32, "rgba(255,255,255,0)");
  ctx.fillStyle = shine;
  ctx.fillRect(x, y, cw, ch);
  ctx.restore();

  // Contorno da cápsula e "polo" no topo.
  glowStroke(ctx, () => capsulePath(ctx, x, y, cw, ch), hue + 10, Math.max(1.5, mn * 0.006), 0.55 + 0.3 * breath, 70);
  const capW = cw * 0.36;
  const capH = mn * 0.03;
  ctx.fillStyle = hsla(hue + 10, 60, 55 + 20 * full, 0.9);
  ctx.beginPath();
  ctx.roundRect(w / 2 - capW / 2, y - capH * 1.2, capW, capH, capH / 2);
  ctx.fill();

  // Marcas de carga ao lado (acendem conforme enche).
  for (let i = 0; i < 5; i++) {
    const on = level >= (i + 0.5) / 5;
    const my = y + ch - (ch * (i + 0.5)) / 5;
    ctx.fillStyle = on ? hsla(hue + 10, 90, 70, 0.9) : hsla(hue, 20, 40, 0.35);
    ctx.beginPath();
    ctx.roundRect(x + cw + mn * 0.03, my - mn * 0.006, mn * 0.035, mn * 0.012, mn * 0.006);
    ctx.fill();
  }

  // Carregada: faíscas subindo em volta.
  if (full > 0) {
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 26; i++) {
      const k = (rand(i + 40) + t * (0.15 + rand(i) * 0.2)) % 1;
      const a = rand(i + 70) * TAU;
      const rr = mn * (0.2 + 0.25 * k);
      light(ctx, glowSprite(hue + 30, 85, 70), w / 2 + Math.cos(a) * rr, h * 0.42 + Math.sin(a) * rr * 0.9 - k * mn * 0.15,
        mn * 0.012, full * (1 - k) * 0.9);
    }
    ctx.globalCompositeOperation = "source-over";
  }
  vignette(f, 0.4);
}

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
  ctx.fillStyle = hsla(hue, 18, 5, 1);
  ctx.fillRect(0, 0, w, h);

  // Névoa: manchas lentas, que se aproximam do centro conforme o minuto passa.
  const pull = ease(progress);
  for (let i = 0; i < 6; i++) {
    const fx = w * (0.5 + 0.45 * Math.sin(t * 0.018 * (i + 1) + i * 1.7));
    const fy = h * (0.45 + 0.35 * Math.cos(t * 0.015 * (i + 1) + i * 2.3));
    const x = lerp(fx, cx, pull * 0.35);
    const y = lerp(fy, cy, pull * 0.35);
    const r = m * (0.3 + rand(i) * 0.25) * (1 - pull * 0.3);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, hsla(hue + i * 6, 20, 30, 0.1 * (1 - pull * 0.5)));
    g.addColorStop(1, hsla(hue + i * 6, 20, 30, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  const hole = mn * (0.1 + 0.018 * breath) * (1 + 0.25 * pull);

  // Disco de acreção: anéis finos e inclinados, girando devagar.
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.25);
  for (let k = 0; k < 7; k++) {
    const rr = hole * (1.6 + k * 0.38);
    ctx.strokeStyle = hsla(hue + 15 - k * 4, 30, 55 - k * 3, (0.18 - k * 0.018) * (0.7 + 0.3 * breath));
    ctx.lineWidth = 1.2 + (6 - k) * 0.25;
    ctx.beginPath();
    ctx.ellipse(0, 0, rr, rr * 0.32, 0, t * 0.05 * (k % 2 ? 1 : -1), t * 0.05 * (k % 2 ? 1 : -1) + TAU * 0.92);
    ctx.stroke();
  }
  ctx.restore();

  // Partículas de névoa espiralando para dentro do buraco.
  for (let i = 0; i < 60; i++) {
    const life = (t * (0.025 + rand(i) * 0.02) + rand(i + 1)) % 1; // 0 = longe, 1 = engolida
    const rr = lerp(mn * (0.45 + rand(i + 2) * 0.25), hole, life * life);
    const ang = rand(i + 3) * TAU + life * 5 + t * 0.03;
    const x = cx + Math.cos(ang) * rr;
    const y = cy + Math.sin(ang) * rr * 0.45;
    ctx.fillStyle = hsla(hue + 10, 20, 60, 0.28 * Math.sin(life * Math.PI));
    ctx.beginPath();
    ctx.arc(x, y, 0.8 + 1.4 * (1 - life), 0, TAU);
    ctx.fill();
  }

  // Anel de luz bem tênue na borda (lente gravitacional).
  const ring = ctx.createRadialGradient(cx, cy, hole * 0.95, cx, cy, hole * 1.9);
  ring.addColorStop(0, hsla(hue + 20, 30, 70, 0.22 + 0.08 * breath));
  ring.addColorStop(0.35, hsla(hue + 20, 30, 50, 0.06));
  ring.addColorStop(1, hsla(hue + 20, 30, 40, 0));
  ctx.fillStyle = ring;
  ctx.beginPath();
  ctx.arc(cx, cy, hole * 1.9, 0, TAU);
  ctx.fill();

  // Horizonte de eventos: escuro total, com borda macia.
  const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, hole);
  core.addColorStop(0, "rgba(0,0,0,1)");
  core.addColorStop(0.85, "rgba(0,0,0,1)");
  core.addColorStop(1, "rgba(0,0,0,0.6)");
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(cx, cy, hole, 0, TAU);
  ctx.fill();

  vignette(f, 0.65);
}

/** Fome — Gotas: gotas caindo na água e abrindo círculos. */
export function drops(f: Frame) {
  const { ctx, w, h, t, breath, hue } = f;
  const cx = w / 2;
  const sy = h * 0.62;
  ambient(f, cx, sy, { dust: false });

  const water = ctx.createLinearGradient(0, sy, 0, h);
  water.addColorStop(0, hsla(hue, 50, 18, 0.65));
  water.addColorStop(1, hsla(hue, 50, 6, 0.95));
  ctx.fillStyle = water;
  ctx.fillRect(0, sy, w, h - sy);

  const every = 2.2;
  const fall = 0.9;
  const newest = Math.floor(t / every);
  ctx.globalCompositeOperation = "lighter";
  for (let n = newest; n > newest - 4 && n >= 0; n--) {
    const age = t - n * every;
    const x = cx + (rand(n) - 0.5) * w * 0.6;
    const y = sy + (rand(n + 30) - 0.2) * h * 0.18;
    if (age < fall) {
      const k = age / fall;
      const dy = lerp(h * 0.05, y, k * k);
      light(ctx, glowSprite(hue + 10, 80, 60), x, dy, 6, 0.9);
      ctx.strokeStyle = hsla(hue + 10, 70, 80, 0.25);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, dy - 18 * k);
      ctx.lineTo(x, dy);
      ctx.stroke();
    } else {
      const a = age - fall;
      for (let r = 0; r < 3; r++) {
        const rr = (a - r * 0.35) * 48 * (0.8 + 0.4 * breath);
        if (rr <= 0) continue;
        ctx.strokeStyle = hsla(hue + 10, 70, 78, Math.max(0, 0.5 - a / 8) * (1 - r * 0.25));
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(x, y, rr, rr * 0.28, 0, 0, TAU);
        ctx.stroke();
      }
      light(ctx, glowSprite(hue + 10, 75, 60), x, y, 18, Math.max(0, 0.6 - a / 2));
    }
  }
  light(ctx, glowSprite(hue, 70, 60), cx, sy + h * 0.06, Math.min(w, h) * (0.22 + 0.1 * breath), 0.18);
  ctx.globalCompositeOperation = "source-over";
  vignette(f);
}

/**
 * Descansar a vista — Horizonte: tons escuros e verdes (que descansam os olhos), um
 * horizonte bem distante e um ponto lento em "8" para os olhos seguirem sem esforço.
 */
export function horizon(f: Frame) {
  const { ctx, w, h, t, breath, hue } = f;
  sky(f, [
    [0, hsla(hue + 20, 30, 5, 1)],
    [0.6, hsla(hue, 30, 11, 1)],
    [1, hsla(hue - 10, 25, 4, 1)],
  ]);
  // Camadas de colinas bem distantes, de baixo contraste.
  hills(f, 0.66, 0.02, 1.6, 0.5, hsla(hue, 25, 13, 1));
  hills(f, 0.74, 0.025, 1.1, 2.2, hsla(hue, 25, 9, 1));
  hills(f, 0.84, 0.03, 0.8, 4.1, hsla(hue, 25, 6, 1));

  // Ponto guia: um "8" deitado, bem devagar, que cresce ao inspirar.
  const cx = w / 2;
  const cy = h * 0.4;
  const ax = Math.min(w * 0.36, h * 0.4);
  const ay = ax * 0.35;
  const u = t * 0.32;
  const x = cx + Math.sin(u) * ax;
  const y = cy + Math.sin(2 * u) * ay;
  ctx.globalCompositeOperation = "lighter";
  // Rastro curtinho e suave.
  for (let i = 1; i <= 14; i++) {
    const uu = u - i * 0.04;
    light(ctx, glowSprite(hue + 10, 60, 50), cx + Math.sin(uu) * ax, cy + Math.sin(2 * uu) * ay, 6, (1 - i / 14) * 0.25);
  }
  light(ctx, glowSprite(hue + 10, 65, 50), x, y, 26 + 10 * breath, 0.45);
  light(ctx, glowSprite(hue + 10, 80, 40), x, y, 7, 0.9);
  ctx.globalCompositeOperation = "source-over";
  vignette(f, 0.6);
}

// Lua crescente: desenhada uma vez num canvas separado (círculo menos círculo deslocado).
const moons = new Map<number, HTMLCanvasElement>();
function crescent(hue: number): HTMLCanvasElement {
  const key = Math.round(hue / 4) * 4;
  let c = moons.get(key);
  if (!c) {
    c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    g.fillStyle = hsla(hue, 35, 88, 1);
    g.beginPath();
    g.arc(64, 64, 56, 0, TAU);
    g.fill();
    g.globalCompositeOperation = "destination-out";
    g.beginPath();
    g.arc(90, 50, 52, 0, TAU);
    g.fill();
    moons.set(key, c);
  }
  return c;
}

/** Estrelas que acendem e apagam bem devagar (ciclos de 7 a 16s); algumas com brilho em cruz. */
function slowStars(f: Frame) {
  const { ctx, w, h, t, hue } = f;
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 75; i++) {
    const period = 7 + rand(i + 40) * 9;
    const wave = 0.5 + 0.5 * Math.sin((t / period) * TAU + rand(i + 41) * TAU);
    const glow = wave * wave * wave; // passa a maior parte do tempo fraquinha e "floresce" devagar
    const x = rand(i + 100) * w;
    const y = rand(i + 200) * h * 0.78;
    const big = i % 9 === 0;
    const r = (big ? 3 : 1.4 + rand(i + 300) * 1.6) * (0.8 + 0.5 * glow);
    light(ctx, glowSprite(hue + 30, 88, 25), x, y, r, 0.12 + 0.75 * glow);
    if (big && glow > 0.25) {
      // Brilho em cruz, só quando a estrela está acesa.
      const len = 6 + 14 * glow;
      ctx.strokeStyle = hsla(hue + 30, 60, 90, 0.5 * glow);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x - len, y);
      ctx.lineTo(x + len, y);
      ctx.moveTo(x, y - len);
      ctx.lineTo(x, y + len);
      ctx.stroke();
      light(ctx, glowSprite(hue + 30, 80, 30), x, y, 10 + 10 * glow, 0.35 * glow);
    }
  }
  ctx.globalCompositeOperation = "source-over";
}

/** Sono — Noite: lua crescente, nuvens passando e a tela escurecendo aos poucos. */
export function night(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  sky(f, [
    [0, hsla(hue + 10, 45, 4, 1)],
    [0.7, hsla(hue, 40, 10, 1)],
    [1, hsla(hue - 10, 35, 7, 1)],
  ]);
  slowStars(f);

  const mx = w * 0.62;
  const my = h * 0.26;
  const mr = Math.min(w, h) * 0.11;
  ctx.globalCompositeOperation = "lighter";
  light(ctx, glowSprite(hue + 10, 60, 40), mx, my, mr * (3.2 + 0.8 * breath), 0.3 + 0.12 * breath);
  ctx.globalCompositeOperation = "source-over";
  ctx.drawImage(crescent(hue), mx - mr, my - mr, mr * 2, mr * 2);

  // Nuvens: grupos de elipses macias, atravessando devagar.
  for (let i = 0; i < 5; i++) {
    const speed = 6 + rand(i) * 6;
    const cw = w * (0.45 + rand(i + 1) * 0.3);
    const x = ((rand(i + 2) * (w + cw) + t * speed) % (w + cw)) - cw / 2;
    const y = h * (0.18 + rand(i + 3) * 0.5);
    for (let k = 0; k < 5; k++) {
      const ex = x + (k - 2) * cw * 0.16;
      const ey = y + Math.sin(k * 1.7 + i) * 8;
      const rx = cw * (0.18 + rand(i * 7 + k) * 0.1);
      const g = ctx.createRadialGradient(ex, ey, 0, ex, ey, rx);
      g.addColorStop(0, hsla(hue, 25, 22, 0.35));
      g.addColorStop(1, hsla(hue, 25, 22, 0));
      ctx.fillStyle = g;
      ctx.fillRect(ex - rx, ey - rx, rx * 2, rx * 2);
    }
  }
  hills(f, 0.9, 0.025, 1.2, 1, hsla(hue, 30, 4, 1));
  // A tela vai escurecendo, convidando ao sono.
  ctx.fillStyle = `rgba(0,0,0,${0.5 * ease(progress)})`;
  ctx.fillRect(0, 0, w, h);
  vignette(f, 0.6);
}
