/**
 * Pulsos do grupo "Sentimentos" — versão "de cinema": luz, volume, profundidade e textura.
 *
 * Truque de desempenho: tudo que não se mexe (céu, montanhas, cidade, prado...) é pintado UMA vez
 * numa camada fora da tela e reaproveitado; a cada quadro só desenhamos o que vive (pétalas, fogos,
 * lanternas, vaga-lumes...). Tudo continua determinístico (sem Math.random), então pausar funciona.
 */
import { clamp01, ease, glowSprite, glowStroke, hsla, lerp, light, rand, TAU, type Frame } from "./core";

type G = CanvasRenderingContext2D;
type Pt = [number, number];

// ---------- Ajudantes (só deste arquivo) ----------

/** Cor escolhida arredondada, para reaproveitar camadas prontas. */
const qh = (hue: number) => Math.round(hue / 6) * 6;

const layers = new Map<string, HTMLCanvasElement>();

/** Camada do tamanho da tela, pintada uma vez e reaproveitada (cenário parado). */
function layer(f: Frame, key: string, paint: (g: G, w: number, h: number) => void): HTMLCanvasElement {
  const d = Math.min(1.5, Math.max(1, f.ctx.getTransform().a || 1));
  const k = `${key}|${Math.round(f.w)}x${Math.round(f.h)}@${d}`;
  let c = layers.get(k);
  if (!c) {
    if (layers.size >= 10) layers.clear(); // limite de memória
    c = document.createElement("canvas");
    c.width = Math.max(1, Math.ceil(f.w * d));
    c.height = Math.max(1, Math.ceil(f.h * d));
    const g = c.getContext("2d")!;
    g.setTransform(d, 0, 0, d, 0, 0);
    paint(g, f.w, f.h);
    layers.set(k, c);
  }
  return c;
}

function blit(f: Frame, c: HTMLCanvasElement, alpha = 1) {
  if (alpha <= 0.005) return;
  f.ctx.globalAlpha = Math.min(1, alpha);
  f.ctx.drawImage(c, 0, 0, f.w, f.h);
  f.ctx.globalAlpha = 1;
}

const sprites = new Map<string, HTMLCanvasElement>();

/** Imagem pequena (lanterna, nuvem, coração...) pintada uma vez. */
function sprite(key: string, sw: number, sh: number, paint: (g: G, w: number, h: number) => void): HTMLCanvasElement {
  let c = sprites.get(key);
  if (!c) {
    if (sprites.size >= 80) sprites.clear();
    c = document.createElement("canvas");
    c.width = Math.max(1, Math.ceil(sw));
    c.height = Math.max(1, Math.ceil(sh));
    paint(c.getContext("2d")!, c.width, c.height);
    sprites.set(key, c);
  }
  return c;
}

let noiseCache: { gray: HTMLCanvasElement; alpha: HTMLCanvasElement } | null = null;

/** Ruído "de nuvem" (fbm) 256×256 que se repete sem emenda: versão cinza e versão em transparência. */
function noise() {
  if (noiseCache) return noiseCache;
  const N = 256;
  const make = () => {
    const c = document.createElement("canvas");
    c.width = c.height = N;
    return c;
  };
  const gray = make();
  const alpha = make();
  const gg = gray.getContext("2d")!;
  const ga = alpha.getContext("2d")!;
  const ig = gg.createImageData(N, N);
  const ia = ga.createImageData(N, N);
  const octaves = [4, 8, 16, 32, 64];
  const grids = octaves.map((p) => {
    const a = new Float32Array(p * p);
    for (let i = 0; i < p * p; i++) a[i] = rand(i * 1.731 + p * 13.17);
    return a;
  });
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let v = 0;
      let amp = 0.5;
      let tot = 0;
      for (let o = 0; o < octaves.length; o++) {
        const p = octaves[o];
        const gr = grids[o];
        const fx = (x / N) * p;
        const fy = (y / N) * p;
        const ix = Math.floor(fx);
        const iy = Math.floor(fy);
        const sx = fx - ix;
        const sy = fy - iy;
        const ux = sx * sx * (3 - 2 * sx);
        const uy = sy * sy * (3 - 2 * sy);
        const x1 = (ix + 1) % p;
        const y1 = (iy + 1) % p;
        const a0 = lerp(gr[iy * p + ix], gr[iy * p + x1], ux);
        const a1 = lerp(gr[y1 * p + ix], gr[y1 * p + x1], ux);
        v += lerp(a0, a1, uy) * amp;
        tot += amp;
        amp *= 0.55;
      }
      v /= tot;
      const i = (y * N + x) * 4;
      const c = Math.round(clamp01((v - 0.5) * 2.2 + 0.5) * 255);
      ig.data[i] = ig.data[i + 1] = ig.data[i + 2] = c;
      ig.data[i + 3] = 255;
      ia.data[i] = ia.data[i + 1] = ia.data[i + 2] = 255;
      ia.data[i + 3] = Math.round(clamp01((v - 0.36) * 2.6) ** 1.2 * 255);
    }
  }
  gg.putImageData(ig, 0, 0);
  ga.putImageData(ia, 0, 0);
  noiseCache = { gray, alpha };
  return noiseCache;
}

/** Preenche a área com o ruído repetido (para texturas), com escala e deslocamento. */
function fillNoise(g: G, tex: HTMLCanvasElement, x: number, y: number, w: number, h: number, sx: number, sy: number, ox = 0, oy = 0) {
  const pat = g.createPattern(tex, "repeat");
  if (!pat) return;
  g.save();
  g.translate(x, y);
  g.scale(sx, sy);
  g.translate(-ox, -oy);
  g.fillStyle = pat;
  g.fillRect(ox, oy, w / sx, h / sy);
  g.restore();
}

/** Nuvem / fumaça / névoa: ruído recortado por uma máscara macia e colorido de cima (luz) para baixo (sombra). */
function puff(key: string, W: number, H: number, seed: number, top: string, bottom: string, band = false, zoom = 1) {
  return sprite(`puff|${key}`, W, H, (g, cw, ch) => {
    const sx = cw / (256 * zoom);
    fillNoise(g, noise().alpha, 0, 0, cw, ch, sx, sx * 0.55, rand(seed) * 256, rand(seed + 1) * 256);
    g.globalCompositeOperation = "destination-in";
    if (band) {
      const v = g.createLinearGradient(0, 0, 0, ch);
      v.addColorStop(0, "rgba(0,0,0,0)");
      v.addColorStop(0.5, "rgba(0,0,0,1)");
      v.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = v;
      g.fillRect(0, 0, cw, ch);
      const hz = g.createLinearGradient(0, 0, cw, 0);
      hz.addColorStop(0, "rgba(0,0,0,0)");
      hz.addColorStop(0.2, "rgba(0,0,0,1)");
      hz.addColorStop(0.8, "rgba(0,0,0,1)");
      hz.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = hz;
      g.fillRect(0, 0, cw, ch);
    } else {
      g.save();
      g.scale(1, ch / cw);
      const r = g.createRadialGradient(cw / 2, cw / 2, 0, cw / 2, cw / 2, cw / 2);
      r.addColorStop(0, "rgba(0,0,0,1)");
      r.addColorStop(0.5, "rgba(0,0,0,0.8)");
      r.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = r;
      g.fillRect(0, 0, cw, cw);
      g.restore();
    }
    g.globalCompositeOperation = "source-in";
    const c = g.createLinearGradient(0, 0, 0, ch);
    c.addColorStop(0, top);
    c.addColorStop(1, bottom);
    g.fillStyle = c;
    g.fillRect(0, 0, cw, ch);
    g.globalCompositeOperation = "source-over";
  });
}

/** Disco de "bokeh" (luz fora de foco): miolo uniforme e borda um pouco mais clara, como numa lente. */
function bokehDisc(hue: number, l = 70, s = 80) {
  return sprite(`bokeh|${Math.round(hue / 4) * 4}|${l}|${s}`, 64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, hsla(hue, s, l, 0.55));
    r.addColorStop(0.72, hsla(hue, s, l, 0.65));
    r.addColorStop(0.86, hsla(hue, s, l + 8, 0.85));
    r.addColorStop(0.94, hsla(hue, s, l, 0.3));
    r.addColorStop(1, hsla(hue, s, l, 0));
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
}

/** Linha "fractal": subdivide e desloca os pontos do meio (contorno com cara de rocha). */
function fractal(pts: Pt[], levels: number, rough: number, seed: number): Pt[] {
  let cur = pts;
  let s = seed;
  for (let l = 0; l < levels; l++) {
    const next: Pt[] = [cur[0]];
    for (let i = 1; i < cur.length; i++) {
      const [x0, y0] = cur[i - 1];
      const [x1, y1] = cur[i];
      const len = Math.hypot(x1 - x0, y1 - y0) || 1;
      const off = (rand(s++) - 0.5) * len * rough;
      next.push([(x0 + x1) / 2 - ((y1 - y0) / len) * off, (y0 + y1) / 2 + ((x1 - x0) / len) * off], cur[i]);
    }
    cur = next;
  }
  return cur;
}

function poly(g: G | Path2D, pts: Pt[], close = true) {
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  if (close) g.closePath();
}

/** Escurece de leve o topo da tela, para o texto branco continuar legível. */
function topShade(f: Frame, a = 0.35) {
  const g = f.ctx.createLinearGradient(0, 0, 0, f.h * 0.16);
  g.addColorStop(0, `rgba(0,0,0,${a})`);
  g.addColorStop(1, "rgba(0,0,0,0)");
  f.ctx.fillStyle = g;
  f.ctx.fillRect(0, 0, f.w, f.h * 0.16);
}

/** Estrelas paradas pintadas na camada (pontinhos de tamanhos e brilhos variados). */
function paintStars(g: G, w: number, maxY: number, count: number, seed: number, minY = 0) {
  for (let i = 0; i < count; i++) {
    const x = rand(seed + i * 3.1) * w;
    const y = minY + rand(seed + i * 5.7) ** 1.3 * (maxY - minY);
    const b = rand(seed + i * 7.3);
    const r = 0.25 + b * b * 1.1;
    g.fillStyle = hsla(200 + rand(i + seed) * 60, 40, 85, 0.25 + 0.7 * b * (1 - (y - minY) / (maxY - minY) * 0.6));
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
  }
}

// =====================================================================================
/** Desânimo — Flor: um broto que desabrocha devagar, com pétalas translúcidas e luz de fim de tarde. */
export function bloom(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  const hq = qh(hue);
  blit(f, layer(f, `bloom-bg|${hq}`, (g, W, H) => paintGarden(g, W, H, hq)));

  const grow = ease(clamp01(progress * 1.25));
  const open = clamp01(0.06 + grow * (0.7 + 0.3 * breath)); // abre ao inspirar, fecha um pouco ao soltar
  const sway = Math.sin(t * 0.45) * 0.6 + Math.sin(t * 0.23 + 1) * 0.4;
  const fx = w / 2 + sway * w * 0.012;
  const fy = h * 0.4 + (1 - grow) * h * 0.06;
  const R = Math.min(w, h * 0.8) * 0.44;
  const S = R * (0.42 + 0.58 * grow) * (0.97 + 0.05 * breath);

  // Raios de luz entrando pelo alto, à esquerda (respiram junto).
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 4; i++) {
    const a0 = 0.62 + i * 0.13 + Math.sin(t * 0.1 + i) * 0.02;
    const spread = 0.035 + rand(i + 3) * 0.03;
    const ox = -w * 0.25;
    const oy = -h * 0.08;
    const L = h * 1.3;
    const g = ctx.createLinearGradient(ox, oy, ox + Math.cos(a0) * L, oy + Math.sin(a0) * L);
    const a = (0.025 + 0.035 * breath) * (0.6 + 0.6 * rand(i + 9));
    g.addColorStop(0, hsla(hq + 35, 70, 75, 0));
    g.addColorStop(0.3, hsla(hq + 35, 70, 75, a));
    g.addColorStop(0.75, hsla(hq + 35, 70, 75, a * 0.4));
    g.addColorStop(1, hsla(hq + 35, 70, 75, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(ox + Math.cos(a0 - spread) * L, oy + Math.sin(a0 - spread) * L);
    ctx.lineTo(ox + Math.cos(a0 + spread) * L, oy + Math.sin(a0 + spread) * L);
    ctx.fill();
  }
  // Pólen flutuando na luz.
  for (let i = 0; i < 26; i++) {
    const d = 0.3 + rand(i + 40) * 0.7;
    const x = (rand(i + 41) * w * 1.2 + t * 6 * d + Math.sin(t * 0.3 + i) * 12) % (w * 1.2) - w * 0.1;
    const y = ((rand(i + 42) * h - t * 4 * d) % h + h) % h;
    const tw = 0.5 + 0.5 * Math.sin(t * (0.7 + rand(i) * 0.8) + i * 2);
    light(ctx, glowSprite(hq + 40, 80, 70), x, y, 1.5 + d * 4, (0.15 + 0.35 * tw) * d * (0.7 + 0.5 * breath));
  }
  ctx.globalCompositeOperation = "source-over";

  // Caule e folhas.
  const B: Pt = [w * 0.56, h + 12];
  const C1: Pt = [w * 0.4, h * 0.82];
  const C2: Pt = [fx + w * 0.07, fy + h * 0.22];
  const E: Pt = [fx, fy + S * 0.02];
  const stemAt = (k: number): Pt => {
    const u = 1 - k;
    return [
      u * u * u * B[0] + 3 * u * u * k * C1[0] + 3 * u * k * k * C2[0] + k * k * k * E[0],
      u * u * u * B[1] + 3 * u * u * k * C1[1] + 3 * u * k * k * C2[1] + k * k * k * E[1],
    ];
  };
  const leafGrow = 0.55 + 0.45 * ease(clamp01(progress * 2));
  const l1 = stemAt(0.3);
  leaf(ctx, l1[0], l1[1], Math.PI + 0.55 + sway * 0.04 - breath * 0.05, R * 0.78 * leafGrow, -1);
  const l2 = stemAt(0.52);
  leaf(ctx, l2[0], l2[1], -0.5 - sway * 0.04 + breath * 0.05, R * 0.62 * leafGrow, 1);
  const stem = () => {
    ctx.beginPath();
    ctx.moveTo(B[0], B[1]);
    ctx.bezierCurveTo(C1[0], C1[1], C2[0], C2[1], E[0], E[1]);
  };
  ctx.lineCap = "round";
  const sw = Math.max(4, w * 0.016);
  for (const [lw, dx, col] of [
    [sw * 1.25, 0, hsla(130, 45, 7, 1)],
    [sw, 0.4, hsla(118, 42, 17, 1)],
    [sw * 0.55, -0.8, hsla(105, 45, 27, 1)],
    [sw * 0.18, -1.6, hsla(90, 55, 52, 0.55)],
  ] as const) {
    ctx.save();
    ctx.translate(dx, 0);
    ctx.lineWidth = lw;
    ctx.strokeStyle = col;
    stem();
    ctx.stroke();
    ctx.restore();
  }
  // Sépalas verdes segurando a flor.
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + 0.4;
    ctx.fillStyle = hsla(115, 40, 14 + 6 * Math.max(0, Math.sin(a)), 1);
    ctx.beginPath();
    const sx = fx + Math.cos(a) * S * 0.16;
    const sy = fy + S * 0.06 + Math.sin(a) * S * 0.05;
    ctx.ellipse(sx, sy, S * 0.09, S * 0.035, a, 0, TAU);
    ctx.fill();
  }

  // ---- Flor em 3D: pétalas com ângulo, luz e sombra ----
  const tilt = 0.62; // câmera olhando um pouco de cima
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  const LX = -0.5, LY = 0.72, LZ = 0.48; // direção da luz (alto, à esquerda, de frente)
  const LAY = [
    { n: 9, len: 1.0, wid: 0.36, b0: 82, b1: 4, ph: 0.0, hs: 8 },
    { n: 8, len: 0.84, wid: 0.37, b0: 85, b1: 20, ph: 0.36, hs: 3 },
    { n: 7, len: 0.66, wid: 0.39, b0: 87, b1: 40, ph: 0.12, hs: -3 },
    { n: 5, len: 0.46, wid: 0.43, b0: 88, b1: 62, ph: 0.55, hs: -9 },
  ];
  const rot = t * 0.015 + sway * 0.04;
  type Petal = { key: number; path: Path2D; vein: Path2D; b: Pt; tip: Pt; lit: number; back: number; hs: number };
  const petals: Petal[] = [];
  const DEG = Math.PI / 180;
  LAY.forEach((Ly, l) => {
    const oL = ease(clamp01((open - l * 0.06) / (1 - l * 0.06)));
    for (let i = 0; i < Ly.n; i++) {
      const seed = l * 31 + i;
      const phi = Ly.ph + (i / Ly.n) * TAU + rot + (rand(seed) - 0.5) * 0.22;
      const len = S * Ly.len * (0.92 + 0.16 * rand(seed + 5));
      const W = len * Ly.wid;
      const beta = (lerp(Ly.b0, Ly.b1, oL) + (rand(seed + 9) - 0.5) * 8) * DEG;
      const cp = Math.cos(phi);
      const sp = Math.sin(phi);
      // ponto 3D da pétala: s = distância ao centro, db = curva (graus), off = largura
      const P = (s: number, db: number, off: number): [number, number, number] => {
        const b = beta + db * DEG;
        const cb = Math.cos(b);
        return [s * len * cb * cp - sp * off, s * len * Math.sin(b), s * len * cb * sp + cp * off];
      };
      const pr = (p: [number, number, number]): Pt => [fx + p[0], fy - p[1] * ct + p[2] * st];
      const b = pr(P(0.03, 0, 0));
      const aL = pr(P(0.45, 16, -W * 1.05));
      const aR = pr(P(0.45, 16, W * 1.05));
      const cL = pr(P(1.03, -2, -W * 0.72));
      const cR = pr(P(1.03, -2, W * 0.72));
      const tip = pr(P(1, -6, 0));
      const path = new Path2D();
      path.moveTo(b[0], b[1]);
      path.bezierCurveTo(aL[0], aL[1], cL[0], cL[1], tip[0], tip[1]);
      path.bezierCurveTo(cR[0], cR[1], aR[0], aR[1], b[0], b[1]);
      // nervuras
      const vein = new Path2D();
      const m1 = pr(P(0.85, -2, 0));
      const q = pr(P(0.4, 12, 0));
      vein.moveTo(b[0], b[1]);
      vein.quadraticCurveTo(q[0], q[1], m1[0], m1[1]);
      for (const side of [-1, 1]) {
        const s0 = pr(P(0.12, 4, 0));
        const s1 = pr(P(0.45, 12, side * W * 0.35));
        const s2 = pr(P(0.78, 2, side * W * 0.5));
        vein.moveTo(s0[0], s0[1]);
        vein.quadraticCurveTo(s1[0], s1[1], s2[0], s2[1]);
      }
      // luz: normal da pétala (ajustada para olhar a câmera)
      const mid = P(0.5, 8, 0);
      const ax = Math.cos(beta) * cp;
      const ay = Math.sin(beta);
      const az = Math.cos(beta) * sp;
      // normal = (lado da pétala) × (eixo da pétala); lado = (-sp, 0, cp)
      let nx = -cp * ay;
      let ny = cp * ax + sp * az;
      let nz = -sp * ay;
      if (ny * ct + nz * st < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      const dot = nx * LX + ny * LY + nz * LZ;
      const lit = 0.25 + 0.75 * Math.max(0, dot);
      const back = Math.max(0, -dot);
      const depth = mid[1] * st + mid[2] * ct;
      petals.push({ key: depth + l * 0.28 * S * oL, path, vein, b, tip, lit, back, hs: Ly.hs });
    }
  });
  petals.sort((a, b) => a.key - b.key);

  // Luz atrás da flor: deixa as pétalas translúcidas.
  ctx.globalCompositeOperation = "lighter";
  light(ctx, glowSprite(hq + 20, 60, 80), fx, fy - S * 0.15, S * (1.3 + 0.3 * breath), 0.18 + 0.2 * breath * grow);
  ctx.globalCompositeOperation = "source-over";

  for (const p of petals) {
    // sombra suave que a pétala joga na de baixo
    ctx.save();
    ctx.translate(2.5, 3.5);
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.fill(p.path);
    ctx.restore();
    const g = ctx.createLinearGradient(p.b[0], p.b[1], p.tip[0], p.tip[1]);
    const L = p.lit;
    const bk = p.back;
    g.addColorStop(0, hsla(hq + p.hs - 16, 65, 10 + 10 * L, 0.98));
    g.addColorStop(0.28, hsla(hq + p.hs - 8, 72, 24 + 18 * L + 8 * bk, 0.96));
    g.addColorStop(0.7, hsla(hq + p.hs, 78, 40 + 24 * L + 10 * bk, 0.94));
    g.addColorStop(1, hsla(hq + p.hs + 10, 85, 58 + 22 * L + 8 * bk, 0.93));
    ctx.fillStyle = g;
    ctx.fill(p.path);
    ctx.lineWidth = 0.7;
    ctx.strokeStyle = hsla(hq + p.hs - 15, 60, 20, 0.22);
    ctx.stroke(p.vein);
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = hsla(hq + p.hs + 15, 90, 85, 0.12 + 0.35 * L);
    ctx.stroke(p.path);
  }

  // Miolo: estames com pólen (aparecem com a flor aberta).
  const showC = clamp01((open - 0.3) / 0.4);
  if (showC > 0.01) {
    const cyc = fy - S * 0.03;
    const r = S * 0.1;
    const sh = hq + 45;
    const g = ctx.createRadialGradient(fx - r * 0.3, cyc - r * 0.3, 0, fx, cyc, r);
    g.addColorStop(0, hsla(sh, 85, 60, showC));
    g.addColorStop(0.6, hsla(sh - 10, 80, 35, showC));
    g.addColorStop(1, hsla(sh - 20, 70, 15, showC * 0.8));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(fx, cyc, r, r * st, 0, 0, TAU);
    ctx.fill();
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = hsla(sh - 5, 60, 70, 0.5 * showC);
    ctx.beginPath();
    const tips: Pt[] = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU + rand(i + 70) * 0.3;
      const rr = r * (0.6 + 0.9 * rand(i + 71));
      const up = S * (0.1 + 0.08 * rand(i + 72)) * (0.6 + 0.4 * open);
      const bx = fx + Math.cos(a) * r * 0.3;
      const by = cyc + Math.sin(a) * r * 0.3 * st;
      const tx = fx + Math.cos(a) * rr;
      const ty = cyc - up * ct + Math.sin(a) * rr * st;
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(bx, (by + ty) / 2, tx, ty);
      tips.push([tx, ty]);
    }
    ctx.stroke();
    ctx.globalCompositeOperation = "lighter";
    tips.forEach(([x, y], i) => light(ctx, glowSprite(sh, 72, 95), x, y, 3 + rand(i) * 2, showC * (0.7 + 0.3 * breath)));
    ctx.globalCompositeOperation = "source-over";
  }

  // Brilho do miolo + faíscas de pólen subindo.
  ctx.globalCompositeOperation = "lighter";
  light(ctx, glowSprite(hq + 30, 75, 90), fx, fy - S * 0.06, S * (0.35 + 0.25 * breath), (0.25 + 0.35 * breath) * (0.4 + 0.6 * grow));
  for (let i = 0; i < 18; i++) {
    const life = (t * (0.09 + rand(i) * 0.05) + rand(i + 50)) % 1;
    const a = rand(i + 51) * TAU;
    const r = life * S * 1.2;
    light(ctx, glowSprite(hq + 40, 78, 85), fx + Math.cos(a) * r + Math.sin(t + i) * 6, fy - S * 0.1 - life * h * 0.12 + Math.sin(a) * r * 0.4,
      2 + 3 * (1 - life), (1 - life) * life * 2.2 * (0.4 + 0.6 * grow));
  }
  ctx.globalCompositeOperation = "source-over";
  topShade(f, 0.3);
}

/** Folha com volume: duas metades (uma na luz, outra na sombra), nervura central e laterais. */
function leaf(ctx: G, x: number, y: number, ang: number, len: number, side: number) {
  const wd = len * 0.27;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  if (side < 0) ctx.scale(1, -1);
  const tip: Pt = [len, len * 0.14];
  const halfPath = (s: number) => {
    const p = new Path2D();
    p.moveTo(0, 0);
    p.bezierCurveTo(len * 0.25, s * wd * 1.1, len * 0.7, s * wd * 0.9 + tip[1] * 0.5, tip[0], tip[1]);
    p.quadraticCurveTo(len * 0.5, len * 0.07, 0, 0);
    return p;
  };
  const up = halfPath(-1);
  const down = halfPath(1);
  const g1 = ctx.createLinearGradient(0, 0, len, 0);
  g1.addColorStop(0, hsla(120, 45, 12, 1));
  g1.addColorStop(0.5, hsla(108, 48, 26, 1));
  g1.addColorStop(1, hsla(95, 50, 34, 1));
  ctx.fillStyle = g1;
  ctx.fill(up);
  const g2 = ctx.createLinearGradient(0, 0, len, 0);
  g2.addColorStop(0, hsla(130, 45, 6, 1));
  g2.addColorStop(0.6, hsla(120, 45, 14, 1));
  g2.addColorStop(1, hsla(110, 45, 20, 1));
  ctx.fillStyle = g2;
  ctx.fill(down);
  // nervuras
  ctx.lineCap = "round";
  ctx.strokeStyle = hsla(95, 45, 55, 0.35);
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.5, len * 0.07, tip[0], tip[1]);
  ctx.stroke();
  ctx.lineWidth = 0.6;
  ctx.strokeStyle = hsla(95, 40, 50, 0.16);
  ctx.beginPath();
  for (let i = 1; i < 6; i++) {
    const k = i / 6.5;
    const mx = len * k;
    const my = len * 0.07 * 2 * k * (1 - k) * 2 + tip[1] * k * k * 0.5;
    for (const s of [-1, 1]) {
      ctx.moveTo(mx, my);
      ctx.quadraticCurveTo(mx + len * 0.08, my + s * wd * 0.4, mx + len * 0.14, my + s * wd * 0.75 * (1 - k * 0.6));
    }
  }
  ctx.stroke();
  // borda iluminada
  ctx.strokeStyle = hsla(80, 60, 62, 0.22);
  ctx.lineWidth = 0.8;
  ctx.stroke(up);
  ctx.restore();
}

/** Fundo do jardim: folhagem desfocada, luzes fora de foco e luz quente vinda do alto. */
function paintGarden(g: G, W: number, H: number, hq: number) {
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, hsla(hq + 15, 28, 4, 1));
  sky.addColorStop(0.35, hsla(hq + 5, 25, 8, 1));
  sky.addColorStop(0.6, hsla(150, 22, 8, 1));
  sky.addColorStop(1, hsla(145, 28, 3, 1));
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  // folhagem bem desfocada (camadas)
  g.filter = "blur(16px)";
  for (let i = 0; i < 46; i++) {
    const y = H * (0.3 + rand(i + 2) * 0.75);
    g.fillStyle = hsla(110 + rand(i + 3) * 50, 30 + rand(i + 4) * 15, 5 + rand(i + 5) * 11 * (y / H), 0.85);
    g.beginPath();
    g.ellipse(rand(i + 1) * W, y, 25 + rand(i + 6) * 70, 18 + rand(i + 7) * 45, rand(i + 8) * 3, 0, TAU);
    g.fill();
  }
  // luz quente do alto à esquerda
  g.filter = "none";
  g.globalCompositeOperation = "lighter";
  const sun = g.createRadialGradient(W * 0.05, H * 0.12, 0, W * 0.05, H * 0.12, W * 1.1);
  sun.addColorStop(0, hsla(hq + 35, 70, 55, 0.16));
  sun.addColorStop(0.5, hsla(hq + 25, 60, 40, 0.06));
  sun.addColorStop(1, hsla(hq, 60, 40, 0));
  g.fillStyle = sun;
  g.fillRect(0, 0, W, H);
  // luzes de fundo fora de foco
  g.filter = "blur(1.5px)";
  for (let i = 0; i < 24; i++) {
    const r = 6 + rand(i + 20) ** 2 * 30;
    const x = rand(i + 21) * W;
    const y = H * (0.16 + rand(i + 22) * 0.6);
    g.globalAlpha = 0.06 + rand(i + 23) * 0.14;
    g.drawImage(bokehDisc(hq + (rand(i + 24) - 0.5) * 70, 62, 65), x - r, y - r, r * 2, r * 2);
  }
  g.globalAlpha = 1;
  g.filter = "none";
  g.globalCompositeOperation = "source-over";
  // chão escuro onde o caule nasce
  const gr = g.createLinearGradient(0, H * 0.72, 0, H);
  gr.addColorStop(0, "rgba(0,0,0,0)");
  gr.addColorStop(1, "rgba(0,0,0,0.55)");
  g.fillStyle = gr;
  g.fillRect(0, H * 0.72, W, H * 0.28);
}

// =====================================================================================
/** Saudades — Lanternas: lanternas de papel subindo de um lago, refletidas na água. */
export function lanterns(f: Frame) {
  const { ctx, w, h, t, breath, hue } = f;
  const hq = qh(hue);
  const yH = h * 0.64;
  blit(f, layer(f, `lan-bg|${hq}`, (g, W, H) => paintLake(g, W, H, hq)));

  // Estrelas piscando.
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 26; i++) {
    const tw = Math.max(0, Math.sin(t * (0.4 + rand(i + 300) * 0.8) + i * 3));
    light(ctx, glowSprite(215, 90, 30), rand(i + 301) * w, h * 0.12 + rand(i + 302) * h * 0.4, 2 + rand(i + 303) * 2.5, tw * 0.55);
  }
  // Brilho quente no horizonte e no lago (respira).
  const hg = ctx.createRadialGradient(w / 2, yH, 0, w / 2, yH, w * 0.9);
  hg.addColorStop(0, hsla(hq + 10, 80, 50, 0.1 + 0.1 * breath));
  hg.addColorStop(1, hsla(hq, 80, 40, 0));
  ctx.fillStyle = hg;
  ctx.fillRect(0, yH - w * 0.9, w, w * 1.8);

  // Lanternas pequeninas boiando lá longe, na linha d'água.
  for (let i = 0; i < 12; i++) {
    const x = w * (0.05 + rand(i + 500) * 0.9) + Math.sin(t * 0.2 + i) * 3;
    const y = yH + 2 + rand(i + 501) * h * 0.025;
    const fl = 0.75 + 0.25 * Math.sin(t * (3 + rand(i) * 3) + i);
    light(ctx, glowSprite(hq + 15, 70, 95), x, y, 5 + rand(i + 502) * 3, 0.5 * fl * (0.7 + 0.3 * breath));
    ctx.globalAlpha = 0.25 * fl;
    ctx.drawImage(glowSprite(hq + 10, 60, 90), x - 2, y, 4, 14 + rand(i) * 8);
    ctx.globalAlpha = 1;
  }

  // As lanternas que sobem.
  const every = 1.5;
  const life = 26;
  const pre = 12;
  const newest = Math.floor(t / every) + pre;
  type L = { x: number; y: number; yw: number; rise: number; s: number; z: number; a: number; lit: number; n: number };
  const list: L[] = [];
  for (let n = newest; n > newest - Math.ceil(life / every) - 1; n--) {
    const age = t + pre * every - n * every;
    if (age < 0 || age > life) continue;
    const z = rand(n * 1.37 + 0.5) ** 1.25 * 0.9; // 0 = longe, ~0.9 = perto
    const s = lerp(5, 30, z);
    const yw = yH + (h - yH) * (0.04 + 0.82 * z ** 1.7);
    const rise = age * lerp(4, 34, z) * (0.85 + 0.3 * rand(n + 2)) + breath * s * 0.25;
    const x = w * (0.06 + 0.88 * rand(n + 1)) + Math.sin(age * 0.35 + n) * 10 * (0.3 + z) + age * 1.5 * (z - 0.4);
    const y = yw - rise - s * 0.4;
    const lit = clamp01(age / 1.6);
    const top = clamp01((y - h * 0.09) / (h * 0.13)); // somem ao chegar no alto (texto legível)
    const end = 1 - clamp01((age - life + 3) / 3);
    list.push({ x, y, yw, rise, s, z, a: top * end, lit, n });
  }
  list.sort((a, b) => a.z - b.z);

  // Reflexos no lago (antes, por baixo de tudo).
  for (const L of list) {
    const ry = L.yw + L.rise + L.s * 0.4;
    if (ry > h + L.s) continue;
    const fade = L.a * L.lit * Math.exp(-L.rise / (h * 0.35)) * (0.6 + 0.4 * breath);
    if (fade < 0.02) continue;
    const rip = Math.sin(t * 2 + L.n) * L.s * 0.08;
    ctx.globalAlpha = Math.min(1, fade * 0.55);
    ctx.drawImage(glowSprite(hq + 10, 62, 95), L.x - L.s * 0.7 + rip, ry - L.s * 0.8, L.s * 1.4, L.s * (2.6 + L.rise / 120));
    ctx.globalAlpha = 1;
  }
  ctx.globalCompositeOperation = "source-over";

  // Cada lanterna: halo, corpo de papel e chama tremendo.
  for (const L of list) {
    if (L.a < 0.01) continue;
    const fl = 0.86 + 0.14 * Math.sin(t * 8.3 + L.n) * Math.sin(t * 5.1 + L.n * 2);
    const glow = L.lit * fl * (0.75 + 0.35 * breath);
    const sway = Math.sin(t * 0.7 + L.n) * 0.05;
    ctx.globalCompositeOperation = "lighter";
    light(ctx, glowSprite(hq + 8, 60, 90), L.x, L.y, L.s * (2.4 + 0.8 * breath) * fl, 0.38 * glow * L.a);
    ctx.globalCompositeOperation = "source-over";
    const spr = lanternSprite(hq, L.z < 0.3 ? 1.6 : 0);
    ctx.save();
    ctx.translate(L.x, L.y);
    ctx.rotate(sway);
    ctx.globalAlpha = L.a * (0.55 + 0.45 * L.lit) * (L.z < 0.3 ? 0.85 : 1);
    const sw = L.s;
    const sh = L.s * 1.3;
    ctx.drawImage(spr, -sw / 2, -sh * 0.72, sw, sh);
    // papel acendendo mais ao inspirar
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = L.a * glow * (0.15 + 0.35 * breath);
    ctx.drawImage(spr, -sw / 2, -sh * 0.72, sw, sh);
    ctx.globalAlpha = 1;
    light(ctx, glowSprite(hq + 28, 85, 100), 0, sh * 0.16, sw * 0.32 * fl, L.a * glow);
    ctx.restore();
    ctx.globalCompositeOperation = "source-over";
  }

  // Brilhos na água.
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 26; i++) {
    const y = yH + 4 + rand(i + 700) ** 1.6 * (h - yH) * 0.6;
    const k = (y - yH) / (h - yH);
    const x = (rand(i + 701) * w + t * (4 + 8 * k)) % w;
    const a = (0.05 + 0.1 * Math.max(0, Math.sin(t * 1.2 + i * 2))) * (1 - k);
    ctx.fillStyle = hsla(hq + 10, 70, 70, a * (0.7 + 0.5 * breath));
    ctx.fillRect(x, y, 8 + 30 * k, 1 + k);
  }
  ctx.globalCompositeOperation = "source-over";
  blit(f, layer(f, "lan-fg", paintReeds));
  topShade(f, 0.3);
}

/** Lanterna de papel (Kongming): papel translúcido, varetas, boca aberta e chama. */
function lanternSprite(hq: number, blur: number): HTMLCanvasElement {
  if (blur > 0) {
    const sharp = lanternSprite(hq, 0);
    return sprite(`lan-blur|${hq}|${blur}`, sharp.width + 8, sharp.height + 8, (g) => {
      g.filter = `blur(${blur}px)`;
      g.drawImage(sharp, 4, 4);
      g.filter = "none";
    });
  }
  return sprite(`lan|${hq}`, 80, 104, (g, W, H) => {
    const body = new Path2D();
    body.moveTo(W * 0.08, H * 0.1);
    body.quadraticCurveTo(W * 0.5, -H * 0.02, W * 0.92, H * 0.1);
    body.quadraticCurveTo(W * 0.99, H * 0.45, W * 0.78, H * 0.86);
    body.quadraticCurveTo(W * 0.5, H * 0.92, W * 0.22, H * 0.86);
    body.quadraticCurveTo(W * 0.01, H * 0.45, W * 0.08, H * 0.1);
    body.closePath();
    const fill = g.createRadialGradient(W * 0.5, H * 0.84, 0, W * 0.5, H * 0.7, H * 0.85);
    fill.addColorStop(0, hsla(hq + 35, 100, 94, 1));
    fill.addColorStop(0.16, hsla(hq + 25, 100, 76, 1));
    fill.addColorStop(0.42, hsla(hq + 12, 95, 57, 1));
    fill.addColorStop(0.72, hsla(hq + 2, 85, 40, 1));
    fill.addColorStop(1, hsla(hq - 8, 75, 24, 1));
    g.fillStyle = fill;
    g.fill(body);
    g.save();
    g.clip(body);
    // volume cilíndrico
    const cyl = g.createLinearGradient(0, 0, W, 0);
    cyl.addColorStop(0, "rgba(20,5,0,0.55)");
    cyl.addColorStop(0.22, "rgba(20,5,0,0)");
    cyl.addColorStop(0.58, "rgba(255,240,210,0.1)");
    cyl.addColorStop(0.8, "rgba(20,5,0,0)");
    cyl.addColorStop(1, "rgba(20,5,0,0.6)");
    g.fillStyle = cyl;
    g.fillRect(0, 0, W, H);
    // textura do papel
    g.globalCompositeOperation = "overlay";
    g.globalAlpha = 0.35;
    fillNoise(g, noise().gray, 0, 0, W, H, 0.5, 1.4, hq, 30);
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
    // varetas e emendas
    g.strokeStyle = hsla(hq - 10, 60, 18, 0.3);
    g.lineWidth = 1;
    g.beginPath();
    for (const k of [0.3, 0.5, 0.7]) {
      g.moveTo(lerp(W * 0.08, W * 0.92, k), H * 0.08);
      g.quadraticCurveTo(lerp(W * 0.0, W * 1.0, k), H * 0.45, lerp(W * 0.22, W * 0.78, k), H * 0.88);
    }
    g.stroke();
    g.strokeStyle = hsla(hq - 10, 60, 18, 0.14);
    g.beginPath();
    for (const y of [0.35, 0.6]) {
      g.moveTo(0, H * y);
      g.quadraticCurveTo(W * 0.5, H * (y + 0.04), W, H * y);
    }
    g.stroke();
    // topo mais escuro (o calor fica preso lá, mas a luz vem de baixo)
    const tp = g.createLinearGradient(0, 0, 0, H * 0.3);
    tp.addColorStop(0, "rgba(30,8,0,0.45)");
    tp.addColorStop(1, "rgba(30,8,0,0)");
    g.fillStyle = tp;
    g.fillRect(0, 0, W, H * 0.3);
    g.restore();
    // aro de baixo e chama
    g.strokeStyle = hsla(hq - 5, 55, 22, 0.9);
    g.lineWidth = 2;
    g.beginPath();
    g.ellipse(W * 0.5, H * 0.87, W * 0.28, H * 0.035, 0, 0, TAU);
    g.stroke();
    const fl = g.createRadialGradient(W * 0.5, H * 0.84, 0, W * 0.5, H * 0.84, W * 0.14);
    fl.addColorStop(0, "rgba(255,255,240,1)");
    fl.addColorStop(0.4, hsla(hq + 40, 100, 75, 0.95));
    fl.addColorStop(1, hsla(hq + 20, 100, 55, 0));
    g.fillStyle = fl;
    g.beginPath();
    g.ellipse(W * 0.5, H * 0.83, W * 0.1, H * 0.08, 0, 0, TAU);
    g.fill();
  });
}

/** Céu com Via Láctea, montanhas ao longe e o lago que as reflete. */
function paintLake(g: G, W: number, H: number, hq: number) {
  const yH = H * 0.64;
  const sky = g.createLinearGradient(0, 0, 0, yH);
  sky.addColorStop(0, hsla(232, 50, 4, 1));
  sky.addColorStop(0.45, hsla(250, 40, 9, 1));
  sky.addColorStop(0.82, hsla(hq - 20, 40, 14, 1));
  sky.addColorStop(1, hsla(hq, 55, 22, 1));
  g.fillStyle = sky;
  g.fillRect(0, 0, W, yH + 1);
  // Via Láctea: faixa de poeira de estrelas na diagonal
  const band = puff(`milky`, 512, 170, 11, "hsla(240,40%,82%,1)", "hsla(270,40%,70%,1)", true, 0.7);
  g.save();
  g.globalCompositeOperation = "lighter";
  g.translate(W * 0.5, H * 0.3);
  g.rotate(-0.75);
  g.globalAlpha = 0.22;
  g.drawImage(band, -H * 0.55, -W * 0.22, H * 1.1, W * 0.44);
  g.globalAlpha = 0.12;
  g.drawImage(band, -H * 0.5, -W * 0.08, H * 1.0, W * 0.16);
  g.restore();
  g.globalAlpha = 1;
  paintStars(g, W, yH * 0.95, 340, 17);
  g.globalCompositeOperation = "source-over";
  // lago (reflete o céu: mais claro perto do horizonte)
  const lake = g.createLinearGradient(0, yH, 0, H);
  lake.addColorStop(0, hsla(hq, 45, 17, 1));
  lake.addColorStop(0.25, hsla(250, 35, 8, 1));
  lake.addColorStop(1, hsla(240, 40, 3, 1));
  g.fillStyle = lake;
  g.fillRect(0, yH, W, H - yH);
  // montanhas distantes + reflexo
  const ridges: [number, number, string, number][] = [
    [0.07, 0.6, hsla(hq - 25, 25, 15, 1), 3],
    [0.04, 0.8, hsla(250, 30, 7, 1), 9],
  ];
  for (const [amp, rough, col, seed] of ridges) {
    const pts = fractal([[-10, yH - H * amp * 0.3], [W * 0.35, yH - H * amp], [W * 0.7, yH - H * amp * 0.5], [W + 10, yH - H * amp * 0.8]], 5, rough * 0.35, seed);
    const shape: Pt[] = [...pts, [W + 10, yH], [-10, yH]];
    g.fillStyle = col;
    g.beginPath();
    poly(g, shape);
    g.fill();
    g.save();
    g.translate(0, yH * 2);
    g.scale(1, -1);
    g.globalAlpha = 0.45;
    g.filter = "blur(1.5px)";
    g.beginPath();
    poly(g, shape);
    g.fill();
    g.restore();
  }
  g.filter = "none";
  g.globalAlpha = 1;
  // névoa rente à água
  const mist = g.createLinearGradient(0, yH - H * 0.03, 0, yH + H * 0.03);
  mist.addColorStop(0, hsla(hq, 40, 50, 0));
  mist.addColorStop(0.5, hsla(hq, 40, 50, 0.12));
  mist.addColorStop(1, hsla(hq, 40, 50, 0));
  g.fillStyle = mist;
  g.fillRect(0, yH - H * 0.03, W, H * 0.06);
}

/** Juncos escuros na margem, bem na frente (dão profundidade). */
function paintReeds(g: G, W: number, H: number) {
  const bank = g.createLinearGradient(0, H * 0.9, 0, H);
  bank.addColorStop(0, "rgba(3,3,8,0)");
  bank.addColorStop(1, "rgba(3,3,8,0.85)");
  g.fillStyle = bank;
  g.fillRect(0, H * 0.9, W, H * 0.1);
  g.lineCap = "round";
  for (let i = 0; i < 60; i++) {
    const left = i % 2 === 0;
    const x = left ? rand(i + 800) ** 1.6 * W * 0.28 : W - rand(i + 800) ** 1.6 * W * 0.28;
    const hh = H * (0.08 + rand(i + 801) * 0.2) * (1 - Math.abs(x - (left ? 0 : W)) / (W * 0.5));
    const lean = (rand(i + 802) - 0.5) * 30 + (left ? 8 : -8);
    g.strokeStyle = hsla(240, 25, 3 + rand(i + 803) * 3, 1);
    g.lineWidth = 1 + rand(i + 804) * 2;
    g.beginPath();
    g.moveTo(x, H + 4);
    g.quadraticCurveTo(x + lean * 0.2, H - hh * 0.6, x + lean, H - hh);
    g.stroke();
    if (rand(i + 805) < 0.18) {
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(x + lean * 0.9, H - hh * 0.92);
      g.lineTo(x + lean * 0.97, H - hh * 0.8);
      g.stroke();
    }
  }
}

// =====================================================================================
/** Carinho: frases gentis, uma por balão (sem repetir numa sessão). */
const KIND = [
  "Você é especial",
  "Adoro você",
  "Te admiro muito",
  "Você me inspira",
  "Tenha um dia iluminado",
  "Você faz a diferença",
  "Que bom que você existe",
  "Você é luz",
  "Orgulho de você",
  "Você merece carinho",
];

const BALLOON_FONT = '"Nunito Variable", Nunito, ui-rounded, "Segoe UI", system-ui, sans-serif';

/** Começos de cada inspiração (quando a respiração sai do vazio), a partir de f.breathAt. */
let cycleMemo: { key: string; starts: number[]; period: number } | null = null;
function breathCycles(f: Frame) {
  const key = `${f.total}|${f.breathAt(0.37).toFixed(5)}|${f.breathAt(1.91).toFixed(5)}|${f.breathAt(5.3).toFixed(5)}`;
  if (cycleMemo && cycleMemo.key === key) return cycleMemo;
  const dt = 0.05;
  const end = f.total + 30;
  const starts: number[] = [];
  let prev = f.breathAt(0);
  for (let t = 0; t < end; t += dt) {
    const b = f.breathAt(t + dt);
    if (prev <= 0.015 && b > prev + 1e-5 && (!starts.length || t - starts[starts.length - 1] > 1.5)) starts.push(t);
    prev = b;
  }
  let period = 8;
  if (starts.length >= 2) period = Math.max(3, Math.min(20, starts[1] - starts[0]));
  if (!starts.length) for (let t = 0; t < end; t += period) starts.push(t);
  cycleMemo = { key, starts, period };
  return cycleMemo;
}

/** Contorno do balão (mais largo em cima, afinando até o nó). */
function balloonPath(R: number, cx: number, cy: number) {
  const p = new Path2D();
  for (let i = 0; i <= 96; i++) {
    const a = (i / 96) * TAU;
    const sy = -Math.cos(a);
    let x = Math.sin(a) * R * 0.92;
    const y = sy * R * 1.06;
    if (sy > 0) x *= 1 - 0.36 * sy ** 2.2;
    else x *= 1 + 0.03 * sy;
    if (i) p.lineTo(cx + x, cy + y);
    else p.moveTo(cx + x, cy + y);
  }
  p.closePath();
  return p;
}

function wrapWords(g: G, text: string, maxW: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const wd of words) {
    const tryL = cur ? `${cur} ${wd}` : wd;
    if (cur && g.measureText(tryL).width > maxW) {
      lines.push(cur);
      cur = wd;
    } else cur = tryL;
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Balão de látex: brilho especular, luz atravessando (contraluz), borda escura, nó e a frase impressa. */
function balloonSprite(hb: number, text: string, blur: boolean): HTMLCanvasElement {
  const fontsReady = typeof document !== "undefined" && (document as Document).fonts?.status === "loaded";
  return sprite(`balloon|${hb}|${text}|${blur}|${fontsReady}`, 340, 400, (g, W) => {
    const R = 150;
    const cx = W / 2;
    const cy = 172;
    const path = balloonPath(R, cx, cy);
    if (blur) g.filter = "blur(4px)";
    // corpo: luz de cima/esquerda, borda mais escura
    const body = g.createRadialGradient(cx - R * 0.35, cy - R * 0.45, R * 0.05, cx, cy, R * 1.15);
    body.addColorStop(0, hsla(hb + 4, 95, 68, 1));
    body.addColorStop(0.35, hsla(hb, 92, 50, 1));
    body.addColorStop(0.8, hsla(hb - 4, 90, 34, 1));
    body.addColorStop(1, hsla(hb - 8, 85, 20, 1));
    g.fillStyle = body;
    g.fill(path);
    g.save();
    g.clip(path);
    // luz do sol atravessando o látex (contraluz), embaixo à direita
    g.globalCompositeOperation = "lighter";
    const sss = g.createRadialGradient(cx + R * 0.25, cy + R * 0.45, 0, cx + R * 0.25, cy + R * 0.45, R * 0.8);
    sss.addColorStop(0, hsla(hb + 15, 100, 62, 0.5));
    sss.addColorStop(1, hsla(hb + 15, 100, 55, 0));
    g.fillStyle = sss;
    g.fillRect(0, 0, W, 400);
    // borda acesa do lado do sol
    if (!blur) g.filter = "blur(3px)";
    const rim = g.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    rim.addColorStop(0, hsla(hb + 20, 100, 80, 0));
    rim.addColorStop(0.55, hsla(hb + 20, 100, 80, 0));
    rim.addColorStop(1, hsla(hb + 25, 100, 82, 0.75));
    g.strokeStyle = rim;
    g.lineWidth = R * 0.09;
    g.stroke(path);
    // reflexo grande e macio + brilho pequeno e forte (látex)
    g.filter = blur ? "blur(7px)" : "blur(5px)";
    g.save();
    g.translate(cx - R * 0.42, cy - R * 0.52);
    g.rotate(-0.6);
    g.scale(1, 0.6);
    const sp = g.createRadialGradient(0, 0, 0, 0, 0, R * 0.32);
    sp.addColorStop(0, "rgba(255,255,255,0.55)");
    sp.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = sp;
    g.beginPath();
    g.arc(0, 0, R * 0.32, 0, TAU);
    g.fill();
    g.restore();
    g.filter = blur ? "blur(4px)" : "blur(1.2px)";
    g.fillStyle = "rgba(255,255,255,0.92)";
    g.save();
    g.translate(cx - R * 0.47, cy - R * 0.58);
    g.rotate(-0.6);
    g.scale(1, 0.5);
    g.beginPath();
    g.arc(0, 0, R * 0.09, 0, TAU);
    g.fill();
    g.restore();
    // reflexo de "janela" fraco do outro lado
    g.filter = blur ? "blur(5px)" : "blur(2px)";
    g.strokeStyle = "rgba(255,255,255,0.2)";
    g.lineWidth = R * 0.05;
    g.beginPath();
    g.arc(cx - R * 0.05, cy - R * 0.02, R * 0.78, -0.2, 0.55);
    g.stroke();
    g.restore();
    g.filter = blur ? "blur(4px)" : "none";
    g.globalCompositeOperation = "source-over";
    // nó
    const ky = cy + R * 1.06;
    g.fillStyle = hsla(hb - 6, 75, 34, 1);
    g.beginPath();
    g.moveTo(cx - 3, ky - 3);
    g.lineTo(cx + 3, ky - 3);
    g.lineTo(cx + 9, ky + 12);
    g.quadraticCurveTo(cx, ky + 16, cx - 9, ky + 12);
    g.closePath();
    g.fill();
    g.fillStyle = hsla(hb + 10, 80, 60, 0.6);
    g.fillRect(cx - 1, ky + 1, 2, 9);
    // a frase, impressa no balão
    if (text) {
      let size = 40;
      g.font = `800 ${size}px ${BALLOON_FONT}`;
      let lines = wrapWords(g, text, R * 1.3);
      while (size > 26 && (lines.length > 3 || lines.some((l) => g.measureText(l).width > R * 1.42))) {
        size -= 2;
        g.font = `800 ${size}px ${BALLOON_FONT}`;
        lines = wrapWords(g, text, R * 1.3);
      }
      g.textAlign = "center";
      g.textBaseline = "middle";
      const lh = size * 1.12;
      const y0 = cy - R * 0.06 - ((lines.length - 1) * lh) / 2;
      g.lineJoin = "round";
      lines.forEach((l, i) => {
        const y = y0 + i * lh;
        g.strokeStyle = hsla(hb - 10, 80, 18, 0.55);
        g.lineWidth = size * 0.2;
        g.strokeText(l, cx, y + 1.5);
        g.fillStyle = "rgba(255,255,255,0.97)";
        g.fillText(l, cx, y);
      });
      // o brilho do látex passa por cima da tinta
      g.save();
      g.clip(path);
      g.globalCompositeOperation = "lighter";
      g.filter = "blur(5px)";
      g.fillStyle = "rgba(255,255,255,0.12)";
      g.beginPath();
      g.ellipse(cx - R * 0.4, cy - R * 0.5, R * 0.3, R * 0.17, -0.6, 0, TAU);
      g.fill();
      g.restore();
    }
    g.filter = "none";
    g.globalCompositeOperation = "source-over";
  });
}

/** Céu de sonho: fim de tarde suave, sol baixo atrás de um mar de nuvens, nuvens rosadas. */
function paintDreamSky(g: G, W: number, H: number, hq: number) {
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, hsla(hq - 30, 28, 12, 1));
  sky.addColorStop(0.2, hsla(hq - 20, 30, 22, 1));
  sky.addColorStop(0.45, hsla(hq - 8, 34, 36, 1));
  sky.addColorStop(0.66, hsla(hq + 4, 50, 54, 1));
  sky.addColorStop(0.75, hsla(hq, 36, 34, 1));
  sky.addColorStop(1, hsla(hq - 10, 35, 10, 1));
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  const sx = W * 0.62;
  const sy = H * 0.66;
  const sg = g.createRadialGradient(sx, sy, 0, sx, sy, H * 0.5);
  sg.addColorStop(0, hsla(hq + 15, 100, 80, 0.5));
  sg.addColorStop(0.3, hsla(hq + 8, 100, 64, 0.18));
  sg.addColorStop(1, hsla(hq + 10, 90, 55, 0));
  g.fillStyle = sg;
  g.fillRect(0, 0, W, H);
  // nuvens altas, iluminadas por baixo
  const clouds: [number, number, number, number, number][] = [
    [0.22, 0.2, 1.1, 0.07, 21],
    [0.8, 0.3, 1.0, 0.065, 22],
    [0.35, 0.42, 1.3, 0.055, 23],
    [0.85, 0.52, 0.9, 0.05, 24],
  ];
  for (const [cx, cy, cwk, chk, seed] of clouds) {
    const cw = W * cwk;
    const ch = H * chk;
    g.globalAlpha = 1;
    g.drawImage(puff(`dream|${hq}|${seed}|${Math.round(W)}`, cw, ch, seed, hsla(hq - 20, 35, 22 + cy * 30, 0.9), hsla(hq + 15, 90, 66 + cy * 15, 0.95), true, 0.9), W * cx - cw / 2, H * cy - ch / 2);
  }
  g.globalAlpha = 1;
  // mar de nuvens embaixo (topo aceso pelo sol, base em sombra: a faixa do texto fica escura)
  for (let i = 0; i < 4; i++) {
    const y = H * (0.68 + i * 0.07);
    const cw = W * 1.6;
    const ch = H * (0.16 + i * 0.03);
    const top = hsla(hq + 18, 80, 70 - i * 14, 1);
    const bot = hsla(hq - 12, 35, 14 - i * 2, 1);
    g.drawImage(puff(`dsea|${hq}|${i}|${Math.round(W)}`, cw, ch, 40 + i, top, bot, false, 0.6), -W * 0.3 + (rand(i + 7) - 0.5) * W * 0.3, y - ch * 0.35);
  }
  const shade = g.createLinearGradient(0, H * 0.74, 0, H);
  shade.addColorStop(0, hsla(hq - 10, 40, 6, 0));
  shade.addColorStop(0.3, hsla(hq - 10, 40, 6, 0.55));
  shade.addColorStop(1, hsla(hq - 10, 40, 4, 0.8));
  g.fillStyle = shade;
  g.fillRect(0, H * 0.74, W, H * 0.26);
}

/** Cor do balão: vívida e contrastando com o céu (complementar/tríade da cor escolhida), variando a cada um. */
function balloonHue(hq: number, n: number) {
  const offs = [180, 125, 235, 155, 205, 100, 260];
  const k = ((n % offs.length) + offs.length) % offs.length;
  return (Math.round((hq + offs[k]) / 6) * 6) % 360;
}

/** Barbante fino e cacheado que sai do nó e balança. */
function balloonString(ctx: G, x: number, y: number, len: number, t: number, seed: number, alpha: number) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  const N = 22;
  for (let i = 1; i <= N; i++) {
    const s = i / N;
    const curl = Math.sin(s * 14 + seed) * 3.5 * s;
    const sway = Math.sin(t * 0.9 + seed - s * 2.5) * len * 0.08 * s;
    ctx.lineTo(x + curl + sway, y + s * len);
  }
  ctx.strokeStyle = `rgba(255,245,235,${alpha})`;
  ctx.lineWidth = 1.1;
  ctx.stroke();
}

/** Carinho — Balões: a cada inspiração sobe um balão com uma frase carinhosa. */
export function hug(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  const hq = qh(hue);
  const warm = ease(clamp01(progress * 1.15));
  blit(f, layer(f, `dream-bg|${hq}`, (g, W, H) => paintDreamSky(g, W, H, hq)));

  // Sol que respira atrás do mar de nuvens.
  ctx.globalCompositeOperation = "lighter";
  light(ctx, glowSprite(hq + 12, 60, 100), w * 0.62, h * 0.66, w * (0.55 + 0.1 * breath + 0.15 * warm), 0.08 + 0.08 * breath + 0.1 * warm);
  ctx.globalCompositeOperation = "source-over";

  // Balõezinhos bem longe, subindo devagar (profundidade).
  for (let i = 0; i < 5; i++) {
    const life = (t * (0.018 + rand(i + 300) * 0.01) + rand(i + 301)) % 1;
    const x = w * (0.08 + rand(i + 302) * 0.84) + Math.sin(t * 0.4 + i) * 6;
    const y = h * (0.72 - life * 0.55);
    const s = 16 + rand(i + 303) * 12;
    ctx.globalAlpha = Math.sin(life * Math.PI) * 0.55;
    ctx.drawImage(balloonSprite(balloonHue(hq, i + 3), "", true), x - s / 2, y - s * 0.55, s, s * 1.18);
  }
  ctx.globalAlpha = 1;

  // Os balões com frases: um novo por respiração.
  const { starts, period } = breathCycles(f);
  const P = period;
  const first = starts[0] ?? 0;
  type B = { n: number; age: number };
  const list: B[] = [];
  for (let n = -2; n < starts.length; n++) {
    const t0 = n < 0 ? first + n * P : starts[n];
    const age = t - t0;
    if (age < 0 || age > P * 2.55) continue;
    list.push({ n, age });
  }
  list.sort((a, b) => b.age - a.age); // os mais velhos (longe) primeiro
  const big = Math.min(w * 0.5, h * 0.27);
  for (const { n, age } of list) {
    const u = age / P;
    const side = n % 2 ? 1 : -1;
    const seed = n * 7.31 + 3;
    let x: number;
    let y: number;
    let sc: number;
    let a = 1;
    let z = 0;
    if (u < 1) {
      // sobe de baixo até o meio durante a inspiração e fica balançando
      const k = ease(clamp01(u / 0.55));
      y = lerp(h * 1.25, h * 0.44, k);
      x = w * 0.5 + side * w * 0.07 + Math.sin(age * 0.8 + seed) * w * 0.012;
      sc = 1;
    } else {
      // vai subindo para longe, menor, para um lado, e some antes do topo
      z = clamp01((u - 1) / 1.5);
      const k = 1 - (1 - z) ** 2;
      y = lerp(h * 0.44, h * 0.17, k);
      x = w * 0.5 + side * w * 0.07 + side * w * 0.2 * k + Math.sin(age * 0.8 + seed) * w * 0.012;
      sc = lerp(1, 0.42, k);
      a = 1 - clamp01((z - 0.6) / 0.4);
    }
    y += Math.sin(age * 1.1 + seed) * h * 0.006 - breath * h * 0.006 * (1 - z);
    if (a <= 0.01) continue;
    const bw = big * sc;
    const bh = bw * (400 / 340);
    const hb = balloonHue(hq, n);
    const text = KIND[(((n + 2) % KIND.length) + KIND.length) % KIND.length];
    // a frase só aparece fora da faixa do texto de baixo (78–90%)
    const showText = clamp01((h * 0.72 - y) / (h * 0.08));
    const rot = Math.sin(age * 0.6 + seed) * 0.06;
    const knotY = (172 + 150 * 1.06 + 14) / 340 * bw;
    // barbante (desenhado antes, sai do nó)
    const kl = knotY - bw * 0.5;
    balloonString(ctx, x - Math.sin(rot) * kl, y + Math.cos(rot) * kl, bh * 0.9 * (0.6 + 0.4 * (1 - z)), t, seed, 0.45 * a);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    const drawB = (spr: HTMLCanvasElement, al: number) => {
      if (al <= 0.01) return;
      ctx.globalAlpha = al;
      ctx.drawImage(spr, -bw / 2, -bw * 0.5, bw, bh);
    };
    const blurK = clamp01(z * 1.6);
    if (showText > 0.01) {
      drawB(balloonSprite(hb, "", blurK > 0.5), a * (1 - showText));
      drawB(balloonSprite(hb, text, false), a * showText * (1 - blurK));
      drawB(balloonSprite(hb, text, true), a * showText * blurK);
    } else drawB(balloonSprite(hb, "", false), a);
    ctx.restore();
    ctx.globalAlpha = 1;
    // brilho do sol na borda do balão (respira)
    ctx.globalCompositeOperation = "lighter";
    light(ctx, glowSprite(hb + 5, 55, 95), x + bw * 0.1, y + bw * 0.05, bw * 0.7, (0.04 + 0.05 * breath + 0.03 * warm) * a);
    ctx.globalCompositeOperation = "source-over";
  }

  // Poeira de luz no ar.
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 34; i++) {
    const life = (t * (0.01 + rand(i + 700) * 0.02) + rand(i + 701)) % 1;
    const x = rand(i + 702) * w + Math.sin(t * 0.3 + i * 1.7) * 14;
    const y = h * (0.74 - life * 0.6);
    const tw = 0.6 + 0.4 * Math.sin(t * (1 + rand(i + 703) * 2) + i);
    light(ctx, glowSprite(hq + 25, 78, 100), x, y, 1.5 + rand(i + 704) * 2.5, Math.sin(life * Math.PI) * tw * (0.35 + 0.25 * breath));
  }
  // Algumas luzes grandes desfocadas.
  for (let i = 0; i < 5; i++) {
    const x = w * (0.05 + rand(i + 720) * 0.9) + Math.sin(t * 0.15 + i * 2) * 20;
    const y = h * (0.2 + rand(i + 721) * 0.5);
    const r = 16 + rand(i + 722) * 26;
    ctx.globalAlpha = (0.04 + 0.03 * breath) * (0.6 + 0.4 * Math.sin(t * 0.4 + i));
    ctx.drawImage(bokehDisc(hq + 20, 66, 85), x - r, y - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  topShade(f, 0.3);
}

// =====================================================================================
/** Te amo — Coração: um coração de vidro que bate devagar, velas desfocadas, pétalas de rosa e um halo de brilhos. */
export function heart(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  const hq = qh(hue);
  const love = ease(clamp01(progress * 1.1));
  const m = Math.min(w, h * 0.8);
  const cx = w / 2;
  const bob = Math.sin(t * 0.55) * m * 0.008;
  const cy = h * 0.42 + bob;
  const surf = h * 0.42 + m * 0.012 * 19.5; // superfície de vidro escuro onde o coração se reflete
  blit(f, layer(f, `love-bg|${hq}`, (g, W, H) => paintLoveRoom(g, W, H, hq, surf)));

  // Batida "tum-tum" (devagar, como coração em repouso).
  const per = 1.05;
  const ph = (t / per) % 1;
  const beat = Math.exp(-(((ph - 0.05) / 0.05) ** 2)) + 0.6 * Math.exp(-(((ph - 0.24) / 0.055) ** 2));

  // Luzes grandes fora de foco passando devagar ao fundo.
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 8; i++) {
    const d = 0.4 + rand(i + 60) * 0.6;
    const x = ((rand(i + 61) * w * 1.3 + t * 3 * d) % (w * 1.3)) - w * 0.15;
    const y = h * (0.14 + rand(i + 62) * 0.36) + Math.sin(t * 0.2 + i) * 10;
    const r = 16 + d * 30;
    ctx.globalAlpha = (0.05 + 0.05 * breath + 0.04 * love) * (0.6 + 0.4 * Math.sin(t * 0.3 + i));
    ctx.drawImage(bokehDisc(hq + 15 + (rand(i + 63) - 0.5) * 40, 62, 75), x - r, y - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;

  // Calor em volta do coração (cresce com a respiração e com o tempo).
  light(ctx, glowSprite(hq, 50, 85), cx, cy, m * (0.62 + 0.14 * breath + 0.1 * love), 0.22 + 0.14 * breath + 0.14 * love);
  light(ctx, glowSprite(hq + 12, 62, 95), cx, cy, m * (0.34 + 0.06 * breath), 0.22 + 0.18 * breath + 0.1 * beat);

  const s = m * (0.0115 + 0.0032 * breath) * (1 + 0.03 * beat);

  // Ondas de amor: contornos de coração que saem a cada batida.
  ctx.lineJoin = "round";
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, surf);
  ctx.clip();
  for (let k = 0; k < 3; k++) {
    const age = ph + k;
    const u = s * (1.04 + age * 0.22);
    const a = (1 - age / 3) ** 2 * (0.1 + 0.1 * love + 0.06 * breath);
    if (a < 0.01) continue;
    const p = heartPath(u, cx, cy);
    ctx.lineWidth = 6;
    ctx.strokeStyle = hsla(hq + 10, 90, 60, a * 0.4);
    ctx.stroke(p);
    ctx.lineWidth = 2;
    ctx.strokeStyle = hsla(hq + 25, 100, 80, a);
    ctx.stroke(p);
  }
  ctx.restore();

  // Reflexo do coração na superfície (de cabeça para baixo, sumindo).
  ctx.globalCompositeOperation = "source-over";
  const hs = heartSprite(hq);
  const refl = heartReflection(hq);
  const hw = 40 * s;
  const gapY = surf - (cy + 17 * s);
  ctx.globalAlpha = 0.4 + 0.2 * breath;
  ctx.drawImage(refl, cx - hw / 2, surf + gapY * 0.7 - 3 * s, hw, hw * 0.75);
  ctx.globalAlpha = 1;

  // O coração.
  ctx.drawImage(hs, cx - hw / 2, cy - 0.47 * hw, hw, hw);
  ctx.globalCompositeOperation = "lighter";
  light(ctx, glowSprite(hq + 15, 70, 95), cx + s, cy + s * 2, s * (9 + 4 * breath), 0.1 + 0.25 * breath + 0.22 * beat + 0.1 * love);

  // Halo de brilhos em volta (vai ficando mais cheio).
  const nS = Math.round(26 + 30 * love);
  for (let i = 0; i < nS; i++) {
    const a = (i / nS) * TAU + t * 0.07 * (i % 2 ? 1 : -0.7) + rand(i + 40) * 0.3;
    const rr = s * (24 + rand(i + 41) * 6 + 2 * breath);
    const x = cx + Math.cos(a) * rr;
    const y = cy - s * 2 + Math.sin(a) * rr * 0.86;
    const tw = Math.max(0, Math.sin(t * (1.2 + rand(i + 42) * 1.8) + i * 2.1)) ** 3;
    const al = (0.25 + 0.75 * tw) * (0.35 + 0.35 * breath + 0.3 * love);
    if (i % 5 === 0) {
      const g = sparkleSprite(hq + 25);
      const r = (5 + tw * 7) * (0.8 + 0.4 * rand(i + 43));
      ctx.globalAlpha = Math.min(1, al);
      ctx.drawImage(g, x - r, y - r, r * 2, r * 2);
      ctx.globalAlpha = 1;
    } else light(ctx, glowSprite(hq + 25, 80, 100), x, y, 1.6 + rand(i + 44) * 2.4, al);
  }

  // Velas acesas sobre a mesa (chama viva, cera iluminada, reflexo) e duas bem perto, desfocadas.
  const candles: [number, number, number][] = [
    [0.13, 0.95, 0.055],
    [0.27, 0.62, 0.02],
    [0.74, 0.7, 0.028],
    [0.88, 1.05, 0.065],
  ];
  for (let i = 0; i < candles.length; i++) {
    const [fx, sc, dy] = candles[i];
    const x = w * fx;
    const base = surf + h * dy;
    const ch = h * 0.075 * sc;
    const cw = ch * 0.42;
    const fl = 0.85 + 0.1 * Math.sin(t * 7.3 + i * 3) + 0.05 * Math.sin(t * 13.1 + i);
    const top = base - ch;
    // reflexo da vela e da chama na mesa
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 0.22;
    ctx.drawImage(candleSprite(hq), x - cw / 2, base, cw, ch * 0.6);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.16 * fl;
    ctx.drawImage(glowSprite(hq + 35, 70, 100), x - cw * 0.35, base + ch * 0.5, cw * 0.7, ch * 1.4);
    // corpo de cera
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.drawImage(candleSprite(hq), x - cw / 2, top, cw, ch);
    // chama: luz no ambiente + gota de fogo que tremula
    ctx.globalCompositeOperation = "lighter";
    const fh = ch * 0.34 * (0.92 + 0.12 * Math.sin(t * 9 + i * 2) * Math.sin(t * 3.7 + i));
    const sway = Math.sin(t * 2.3 + i * 1.7) * fh * 0.08;
    const fy = top - ch * 0.04;
    light(ctx, glowSprite(hq + 30, 58, 95), x, fy - fh * 0.4, ch * 1.7, (0.2 + 0.06 * breath) * fl);
    light(ctx, glowSprite(hq + 38, 70, 100), x, fy - fh * 0.45, fh * 1.3, 0.55 * fl);
    ctx.save();
    ctx.translate(x, fy);
    const fg = ctx.createLinearGradient(0, 0, 0, -fh);
    fg.addColorStop(0, hsla(225, 80, 60, 0.6));
    fg.addColorStop(0.18, "rgba(255,250,235,1)");
    fg.addColorStop(0.6, hsla(hq + 40, 100, 70, 0.95));
    fg.addColorStop(1, hsla(hq + 25, 100, 55, 0));
    ctx.fillStyle = fg;
    const fw = fh * 0.24;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-fw * 1.2, -fh * 0.1, -fw, -fh * 0.55, sway, -fh);
    ctx.bezierCurveTo(fw, -fh * 0.55, fw * 1.2, -fh * 0.1, 0, 0);
    ctx.fill();
    ctx.restore();
  }
  // Velas bem perto da câmera (fora de foco).
  for (let i = 0; i < 2; i++) {
    const x = i ? w * 0.97 : w * 0.03;
    const y = surf + h * 0.1;
    const r = 54;
    const fl = 0.85 + 0.15 * Math.sin(t * 6.1 + i * 3);
    ctx.globalAlpha = 0.22 * fl;
    ctx.drawImage(bokehDisc(hq + 35, 68, 95), x - r, y - r * 1.15, r * 2, r * 2.3);
  }
  ctx.globalAlpha = 1;

  // Coraçõezinhos subindo devagar.
  const nH = Math.round(6 + 6 * love);
  for (let i = 0; i < nH; i++) {
    const life = (t * (0.04 + rand(i) * 0.03) + rand(i + 1)) % 1;
    const near = rand(i + 4) > 0.75;
    const sz = near ? 18 + rand(i + 3) * 12 : 6 + rand(i + 3) * 8;
    const x = w * (0.1 + rand(i + 2) * 0.8) + Math.sin(t * 0.8 + i) * 12;
    const y = h * (0.75 - life * 0.65);
    const a = Math.sin(life * Math.PI) * (near ? 0.3 : 0.6) * (0.6 + 0.4 * breath);
    if (a < 0.02) continue;
    ctx.globalAlpha = Math.min(1, a * (y < h * 0.16 ? y / (h * 0.16) : 1));
    ctx.drawImage(smallHeart(hq + rand(i + 5) * 30 - 10, near), x - sz / 2, y - sz / 2, sz, sz);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";

  // Pétalas de rosa caindo, girando no ar (as de perto, grandes e desfocadas).
  const nP = Math.round(9 + 9 * love);
  for (let i = 0; i < nP; i++) {
    const near = rand(i + 500) > 0.82;
    const sp = (near ? 0.07 : 0.035) + rand(i + 501) * 0.03;
    const life = (t * sp + rand(i + 502)) % 1;
    const x = w * (rand(i + 503) * 1.1 - 0.05) + Math.sin(t * 0.5 + i * 1.3) * 26 + life * w * 0.12;
    const y = -h * 0.05 + life * h * 1.1;
    const sz = near ? 52 + rand(i + 504) * 22 : 20 + rand(i + 504) * 14;
    const rot = t * (0.3 + rand(i + 505) * 0.6) * (i % 2 ? 1 : -1) + i;
    const flip = Math.cos(t * (0.6 + rand(i + 506)) + i * 2);
    let a = near ? 0.75 : 0.95;
    if (y < h * 0.13) a *= clamp01(y / (h * 0.13)) * 0.6 + 0.2;
    if (y > h * 0.76 && y < h * 0.92) a *= 0.55;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(0.35 + 0.65 * Math.abs(flip), 1);
    ctx.globalAlpha = a;
    ctx.drawImage(petalSprite(hq + (rand(i + 507) - 0.5) * 14, near, flip < 0), -sz / 2, -sz / 2, sz, sz);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  topShade(f, 0.3);
}

function heartPath(u: number, cx: number, cy: number) {
  const p = new Path2D();
  for (let i = 0; i <= 120; i++) {
    const a = (i / 120) * TAU;
    const x = 16 * Math.sin(a) ** 3;
    const y = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
    if (i) p.lineTo(cx + x * u, cy - y * u);
    else p.moveTo(cx + x * u, cy - y * u);
  }
  p.closePath();
  return p;
}

/** Coração de vidro/cera: base com degradê, luz interna, contorno sombreado, luz de borda e reflexos. */
function heartSprite(hq: number): HTMLCanvasElement {
  return sprite(`heart|${hq}`, 512, 512, (g, HS) => {
    const u = HS / 40;
    const cx = HS / 2;
    const cy = HS * 0.47;
    const path = heartPath(u, cx, cy);
    const body = g.createRadialGradient(cx - 5 * u, cy - 6 * u, u, cx + u, cy + u, 21 * u);
    body.addColorStop(0, hsla(hq + 14, 92, 74, 1));
    body.addColorStop(0.3, hsla(hq + 6, 88, 56, 1));
    body.addColorStop(0.62, hsla(hq - 4, 84, 38, 1));
    body.addColorStop(1, hsla(hq - 12, 78, 17, 1));
    g.fillStyle = body;
    g.fill(path);
    g.save();
    g.clip(path);
    // luz de dentro (como luz passando por cera)
    g.globalCompositeOperation = "lighter";
    const sss = g.createRadialGradient(cx + u, cy + 3 * u, 0, cx + u, cy + 3 * u, 13 * u);
    sss.addColorStop(0, hsla(hq + 20, 100, 66, 0.5));
    sss.addColorStop(1, hsla(hq + 20, 100, 60, 0));
    g.fillStyle = sss;
    g.fillRect(0, 0, HS, HS);
    // sombra no contorno (arredonda o volume)
    g.globalCompositeOperation = "source-over";
    g.filter = "blur(10px)";
    g.lineWidth = 5 * u;
    g.strokeStyle = hsla(hq - 15, 60, 6, 0.55);
    g.stroke(path);
    // luz de borda vinda de baixo, à direita
    g.globalCompositeOperation = "lighter";
    g.filter = "blur(5px)";
    const rim = g.createLinearGradient(cx - 14 * u, cy - 14 * u, cx + 12 * u, cy + 16 * u);
    rim.addColorStop(0, hsla(hq + 30, 100, 75, 0));
    rim.addColorStop(0.55, hsla(hq + 30, 100, 75, 0));
    rim.addColorStop(1, hsla(hq + 35, 100, 78, 0.85));
    g.lineWidth = 2.4 * u;
    g.strokeStyle = rim;
    g.stroke(path);
    // reflexo grande e macio no lobo esquerdo
    g.filter = "blur(6px)";
    g.save();
    g.translate(cx - 7.5 * u, cy - 7.5 * u);
    g.rotate(-0.7);
    const sp = g.createRadialGradient(0, 0, 0, 0, 0, 5 * u);
    sp.addColorStop(0, "rgba(255,255,255,0.6)");
    sp.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = sp;
    g.scale(1, 0.55);
    g.beginPath();
    g.arc(0, 0, 5 * u, 0, TAU);
    g.fill();
    g.restore();
    // brilho pequeno e forte
    g.filter = "blur(2px)";
    g.save();
    g.translate(cx - 8.5 * u, cy - 8.3 * u);
    g.rotate(-0.7);
    g.scale(1, 0.5);
    g.fillStyle = "rgba(255,255,255,0.9)";
    g.beginPath();
    g.arc(0, 0, 1.5 * u, 0, TAU);
    g.fill();
    g.restore();
    // reflexo suave no lobo direito
    g.filter = "blur(5px)";
    g.save();
    g.translate(cx + 7 * u, cy - 8.5 * u);
    g.rotate(0.5);
    g.scale(1, 0.45);
    g.fillStyle = "rgba(255,255,255,0.22)";
    g.beginPath();
    g.arc(0, 0, 3 * u, 0, TAU);
    g.fill();
    g.restore();
    // filete de reflexo na borda esquerda
    g.filter = "blur(1.5px)";
    g.strokeStyle = "rgba(255,255,255,0.28)";
    g.lineWidth = 0.5 * u;
    g.beginPath();
    g.arc(cx - 2 * u, cy - 1 * u, 13.5 * u, Math.PI * 0.95, Math.PI * 1.22);
    g.stroke();
    g.restore();
    g.filter = "none";
    g.globalCompositeOperation = "source-over";
  });
}

/** O coração de cabeça para baixo, sumindo para baixo (reflexo na superfície). */
function heartReflection(hq: number): HTMLCanvasElement {
  return sprite(`heartR|${hq}`, 256, 256, (g, S) => {
    g.save();
    g.translate(0, S);
    g.scale(1, -1);
    g.filter = "blur(2px)";
    g.drawImage(heartSprite(hq), 0, 0, S, S);
    g.restore();
    g.filter = "none";
    g.globalCompositeOperation = "destination-in";
    const fade = g.createLinearGradient(0, S * 0.1, 0, S * 0.75);
    fade.addColorStop(0, "rgba(0,0,0,0.55)");
    fade.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = fade;
    g.fillRect(0, 0, S, S);
    g.globalCompositeOperation = "source-over";
  });
}

/** Pétala de rosa: forma de concha com base escura, borda clara e veios suaves. */
function petalSprite(hue: number, blur: boolean, back: boolean): HTMLCanvasElement {
  const hp = Math.round(hue / 8) * 8;
  return sprite(`petal|${hp}|${blur}|${back}`, 64, 64, (g) => {
    if (blur) g.filter = "blur(3px)";
    const p = new Path2D();
    p.moveTo(32, 58);
    p.bezierCurveTo(14, 50, 6, 30, 12, 16);
    p.bezierCurveTo(16, 7, 26, 6, 31, 11);
    p.bezierCurveTo(36, 5, 50, 7, 53, 17);
    p.bezierCurveTo(58, 31, 50, 50, 32, 58);
    p.closePath();
    const l = back ? -8 : 0;
    const body = g.createRadialGradient(30, 22, 2, 32, 40, 34);
    body.addColorStop(0, hsla(hp + 6, 85, 58 + l, 1));
    body.addColorStop(0.55, hsla(hp, 82, 44 + l, 1));
    body.addColorStop(1, hsla(hp - 8, 78, 24 + l, 1));
    g.fillStyle = body;
    g.fill(p);
    g.save();
    g.clip(p);
    // base mais escura (onde a pétala prendia na flor)
    const base = g.createRadialGradient(32, 60, 0, 32, 60, 22);
    base.addColorStop(0, hsla(hp - 10, 70, 14, 0.8));
    base.addColorStop(1, hsla(hp - 10, 70, 14, 0));
    g.fillStyle = base;
    g.fillRect(0, 0, 64, 64);
    // borda iluminada e veios
    g.globalCompositeOperation = "lighter";
    g.strokeStyle = hsla(hp + 15, 100, 75, 0.35);
    g.lineWidth = 3;
    g.stroke(p);
    g.strokeStyle = hsla(hp + 10, 90, 70, 0.12);
    g.lineWidth = 0.8;
    for (let i = -2; i <= 2; i++) {
      g.beginPath();
      g.moveTo(32, 56);
      g.quadraticCurveTo(32 + i * 6, 34, 32 + i * 9, 12);
      g.stroke();
    }
    // brilho de seda
    const sh = g.createRadialGradient(24, 20, 0, 24, 20, 12);
    sh.addColorStop(0, "rgba(255,240,240,0.35)");
    sh.addColorStop(1, "rgba(255,240,240,0)");
    g.fillStyle = sh;
    g.fillRect(0, 0, 64, 64);
    g.restore();
    g.filter = "none";
    g.globalCompositeOperation = "source-over";
  });
}

/** Vela de cera (cilindro sombreado, borda de cima derretida e iluminada pela chama, pavio). */
function candleSprite(hq: number): HTMLCanvasElement {
  return sprite(`candle|${hq}`, 48, 112, (g, W, H) => {
    const lip = 8;
    const body = g.createLinearGradient(0, 0, W, 0);
    body.addColorStop(0, hsla(hq + 25, 30, 22, 1));
    body.addColorStop(0.35, hsla(hq + 30, 45, 62, 1));
    body.addColorStop(0.6, hsla(hq + 30, 40, 52, 1));
    body.addColorStop(1, hsla(hq + 20, 30, 16, 1));
    g.fillStyle = body;
    g.beginPath();
    g.moveTo(2, lip);
    g.quadraticCurveTo(W / 2, lip + 5, W - 2, lip);
    g.lineTo(W - 2, H);
    g.lineTo(2, H);
    g.closePath();
    g.fill();
    // cera translúcida acesa perto da chama
    g.globalCompositeOperation = "lighter";
    const glow = g.createLinearGradient(0, lip, 0, H * 0.6);
    glow.addColorStop(0, hsla(hq + 35, 100, 65, 0.75));
    glow.addColorStop(1, hsla(hq + 35, 100, 55, 0));
    g.fillStyle = glow;
    g.fillRect(2, lip, W - 4, H * 0.6);
    // topo (poça de cera)
    g.globalCompositeOperation = "source-over";
    g.fillStyle = hsla(hq + 35, 90, 72, 1);
    g.beginPath();
    g.ellipse(W / 2, lip, W / 2 - 2, 4, 0, 0, TAU);
    g.fill();
    // pavio
    g.strokeStyle = "rgba(20,10,5,0.9)";
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(W / 2, lip);
    g.lineTo(W / 2 + 0.5, 1);
    g.stroke();
    // escurece a base (mais longe da chama)
    const dark = g.createLinearGradient(0, H * 0.4, 0, H);
    dark.addColorStop(0, "rgba(0,0,0,0)");
    dark.addColorStop(1, "rgba(0,0,0,0.55)");
    g.fillStyle = dark;
    g.globalCompositeOperation = "source-atop";
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "source-over";
  });
}

/** Brilho de estrela (cruz fina + miolo), para o halo de brilhos. */
function sparkleSprite(hue: number): HTMLCanvasElement {
  const hs = Math.round(hue / 10) * 10;
  return sprite(`spark|${hs}`, 48, 48, (g) => {
    g.globalCompositeOperation = "lighter";
    const c = g.createRadialGradient(24, 24, 0, 24, 24, 10);
    c.addColorStop(0, "rgba(255,255,255,1)");
    c.addColorStop(0.3, hsla(hs, 100, 80, 0.6));
    c.addColorStop(1, hsla(hs, 100, 70, 0));
    g.fillStyle = c;
    g.fillRect(0, 0, 48, 48);
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      const lg = g.createLinearGradient(24 - dx * 24, 24 - dy * 24, 24 + dx * 24, 24 + dy * 24);
      lg.addColorStop(0, hsla(hs, 100, 85, 0));
      lg.addColorStop(0.5, "rgba(255,255,255,0.95)");
      lg.addColorStop(1, hsla(hs, 100, 85, 0));
      g.fillStyle = lg;
      if (dx) g.fillRect(0, 23, 48, 2);
      else g.fillRect(23, 0, 2, 48);
    }
  });
}

function smallHeart(hue: number, blur: boolean): HTMLCanvasElement {
  const hqq = Math.round(hue / 10) * 10;
  return sprite(`sheart|${hqq}|${blur}`, 64, 64, (g) => {
    g.filter = blur ? "blur(5px)" : "blur(0.6px)";
    const p = heartPath(1.4, 32, 30);
    g.globalCompositeOperation = "lighter";
    g.fillStyle = hsla(hqq, 90, 62, blur ? 0.5 : 0.35);
    g.lineWidth = 6;
    g.strokeStyle = hsla(hqq, 90, 60, 0.15);
    g.stroke(p);
    g.fill(p);
    const r = g.createRadialGradient(28, 24, 0, 32, 30, 20);
    r.addColorStop(0, hsla(hqq + 20, 100, 90, 0.9));
    r.addColorStop(1, hsla(hqq, 90, 60, 0));
    g.fillStyle = r;
    g.fill(p);
    g.filter = "none";
  });
}

/** Fundo romântico: escuro quente com luzes fora de foco, cortina de luz e uma superfície de vidro escuro. */
function paintLoveRoom(g: G, W: number, H: number, hq: number, surf: number) {
  const cx = W / 2;
  const cy = H * 0.42;
  const bg = g.createRadialGradient(cx, cy, 0, cx, cy, Math.max(W, H) * 0.8);
  bg.addColorStop(0, hsla(hq, 45, 15, 1));
  bg.addColorStop(0.45, hsla(hq + 10, 40, 7.5, 1));
  bg.addColorStop(1, hsla(hq + 20, 35, 2.5, 1));
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  // Cortina de luz: faixas verticais macias, como tecido iluminado por velas.
  g.globalCompositeOperation = "lighter";
  for (let i = 0; i < 14; i++) {
    const x = (i / 13) * W + (rand(i + 150) - 0.5) * 20;
    const bw = W * (0.03 + rand(i + 151) * 0.05);
    const cg = g.createLinearGradient(x - bw, 0, x + bw, 0);
    const a = 0.025 + rand(i + 152) * 0.035;
    cg.addColorStop(0, hsla(hq + 10, 60, 40, 0));
    cg.addColorStop(0.5, hsla(hq + 10, 60, 40, a));
    cg.addColorStop(1, hsla(hq + 10, 60, 40, 0));
    g.fillStyle = cg;
    g.fillRect(x - bw, 0, bw * 2, surf);
  }
  // Fundo de luzinhas desfocadas (velas e luzes ao longe).
  g.filter = "blur(2px)";
  for (let i = 0; i < 26; i++) {
    const r = 8 + rand(i + 30) ** 2 * 40;
    const x = rand(i + 31) * W;
    const y = H * (0.14 + rand(i + 32) * 0.4);
    g.globalAlpha = 0.04 + rand(i + 33) * 0.1;
    g.drawImage(bokehDisc(hq + (rand(i + 34) - 0.5) * 50 + 20, 60, 75), x - r, y - r, r * 2, r * 2);
  }
  g.globalAlpha = 1;
  g.filter = "none";
  g.globalCompositeOperation = "source-over";
  // Superfície de vidro escuro (mesa) com brilho na borda.
  const tb = g.createLinearGradient(0, surf, 0, H);
  tb.addColorStop(0, hsla(hq + 5, 40, 9, 1));
  tb.addColorStop(0.3, hsla(hq + 5, 35, 4.5, 1));
  tb.addColorStop(1, hsla(hq + 10, 30, 2, 1));
  g.fillStyle = tb;
  g.fillRect(0, surf, W, H - surf);
  g.globalCompositeOperation = "lighter";
  const edge = g.createLinearGradient(0, 0, W, 0);
  edge.addColorStop(0, hsla(hq + 20, 90, 60, 0));
  edge.addColorStop(0.5, hsla(hq + 20, 90, 65, 0.4));
  edge.addColorStop(1, hsla(hq + 20, 90, 60, 0));
  g.fillStyle = edge;
  g.fillRect(0, surf - 0.5, W, 1.5);
  // reflexo largo e macio da luz do coração na mesa
  g.save();
  g.scale(1, 0.35);
  const py = (surf + H * 0.03) / 0.35;
  const pool = g.createRadialGradient(cx, py, 0, cx, py, W * 0.45);
  pool.addColorStop(0, hsla(hq + 10, 80, 45, 0.25));
  pool.addColorStop(1, hsla(hq + 10, 80, 45, 0));
  g.fillStyle = pool;
  g.fillRect(0, (surf - H * 0.1) / 0.35, W, (H * 0.3) / 0.35);
  g.restore();
  g.globalCompositeOperation = "source-over";
}

// =====================================================================================
/** Gratidão — Vaga-lumes: prado ao luar, com vaga-lumes acendendo um a um em várias distâncias. */
export function fireflies(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  const hq = qh(hue);
  blit(f, layer(f, `ff-bg|${hq}`, (g, W, H) => paintMeadow(g, W, H, hq)));

  ctx.globalCompositeOperation = "lighter";
  // Lua respira de leve.
  light(ctx, glowSprite(210, 60, 30), w * 0.74, h * 0.2, w * (0.16 + 0.03 * breath), 0.12 + 0.06 * breath);

  const blink = (i: number) => {
    const p = (t * (0.16 + rand(i + 2) * 0.14) + rand(i + 3)) % 1;
    const fl = Math.exp(-(((p - 0.5) / 0.13) ** 2));
    return 0.12 + 0.88 * fl;
  };
  // Longe: pontinhos sobre a mata e o prado.
  for (let i = 0; i < 34; i++) {
    const x = rand(i + 400) * w + Math.sin(t * 0.2 + i) * 6;
    const y = h * (0.58 + rand(i + 401) * 0.1) + Math.cos(t * 0.25 + i) * 3;
    const a = blink(i + 400) * (0.5 + 0.5 * breath) * clamp01(progress * 3 + 0.3);
    light(ctx, glowSprite(hq, 75, 90), x, y, 4 + 2 * breath, a * 0.9);
  }
  // Meio: os protagonistas (de 8 a 46).
  const count = Math.round(lerp(8, 46, ease(progress * 1.2)));
  for (let i = 0; i < count; i++) {
    const appear = clamp01((progress * 46 * 1.2 - i + 8) / 3);
    const d = 0.4 + rand(i + 30) * 0.6;
    const x = w * (0.06 + rand(i + 10) * 0.88) + Math.sin(t * (0.25 + rand(i) * 0.3) + i) * 26;
    const y = h * (0.4 + rand(i + 20) * 0.42) + Math.cos(t * (0.2 + rand(i + 1) * 0.3) + i * 2) * 16 - breath * 8 * d;
    const a = blink(i) * (0.55 + 0.45 * breath) * appear;
    if (a < 0.02) continue;
    light(ctx, glowSprite(hq, 55, 85), x, y, (40 + 22 * breath) * d, a * 0.4); // luz no ar e no capim
    light(ctx, glowSprite(hq, 66, 90), x, y, (13 + 7 * breath) * d, a * 0.9);
    light(ctx, glowSprite(hq + 10, 88, 70), x, y, 6 * d + 2, a);
  }
  ctx.globalCompositeOperation = "source-over";

  // Capim de perto: lâminas escuras balançando (com luz da lua na borda).
  const front = new Path2D();
  const front2 = new Path2D();
  for (let i = 0; i < 64; i++) {
    const x = rand(i + 600) * w * 1.1 - w * 0.05;
    const gh = h * (0.08 + rand(i + 601) ** 1.5 * 0.2);
    const bw = 3 + rand(i + 602) * 4;
    const sway = Math.sin(t * 0.7 + i * 0.7 + x * 0.01) * 6 + (rand(i + 603) - 0.5) * 30;
    const p = i % 2 ? front : front2;
    p.moveTo(x - bw / 2, h + 4);
    p.quadraticCurveTo(x + sway * 0.3, h - gh * 0.6, x + sway, h - gh);
    p.quadraticCurveTo(x + sway * 0.3 + bw * 0.3, h - gh * 0.55, x + bw / 2, h + 4);
  }
  ctx.fillStyle = hsla(160, 30, 3.5, 1);
  ctx.fill(front2);
  ctx.fillStyle = hsla(150, 28, 5.5, 1);
  ctx.fill(front);
  ctx.strokeStyle = hsla(200, 30, 55, 0.08);
  ctx.lineWidth = 0.7;
  ctx.stroke(front);

  // Perto da câmera: vaga-lumes grandes e desfocados (profundidade de campo).
  ctx.globalCompositeOperation = "lighter";
  const nearN = Math.round(lerp(2, 7, progress));
  for (let i = 0; i < nearN; i++) {
    const x = w * (0.05 + rand(i + 900) * 0.9) + Math.sin(t * 0.12 + i * 2) * 30;
    const y = h * (0.42 + rand(i + 901) * 0.3) + Math.cos(t * 0.1 + i) * 20;
    const r = 16 + rand(i + 902) * 20;
    ctx.globalAlpha = blink(i + 900) * 0.3 * (0.6 + 0.6 * breath);
    ctx.drawImage(bokehDisc(hq + 5, 62, 85), x - r, y - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  topShade(f, 0.25);
}

/** Cenário do prado: céu, lua com textura, nuvens, mata no horizonte, campo com capim e névoa. */
function paintMeadow(g: G, W: number, H: number, hq: number) {
  const y0 = H * 0.6;
  const sky = g.createLinearGradient(0, 0, 0, y0);
  sky.addColorStop(0, hsla(228, 50, 4, 1));
  sky.addColorStop(0.5, hsla(222, 45, 9, 1));
  sky.addColorStop(1, hsla(205, 35, 17, 1));
  g.fillStyle = sky;
  g.fillRect(0, 0, W, y0 + 2);
  paintStars(g, W, y0 * 0.9, 260, 41);
  // lua
  const mx = W * 0.74;
  const my = H * 0.2;
  const mr = W * 0.045;
  g.globalCompositeOperation = "lighter";
  const halo = g.createRadialGradient(mx, my, mr, mx, my, W * 0.6);
  halo.addColorStop(0, hsla(210, 40, 60, 0.22));
  halo.addColorStop(0.25, hsla(215, 40, 40, 0.08));
  halo.addColorStop(1, hsla(220, 40, 30, 0));
  g.fillStyle = halo;
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = "source-over";
  const disc = g.createRadialGradient(mx - mr * 0.3, my - mr * 0.3, 0, mx, my, mr);
  disc.addColorStop(0, hsla(48, 35, 94, 1));
  disc.addColorStop(0.8, hsla(45, 20, 82, 1));
  disc.addColorStop(1, hsla(40, 15, 68, 1));
  g.fillStyle = disc;
  g.beginPath();
  g.arc(mx, my, mr, 0, TAU);
  g.fill();
  g.save();
  g.clip();
  g.globalCompositeOperation = "multiply";
  g.globalAlpha = 0.55;
  fillNoise(g, noise().gray, mx - mr, my - mr, mr * 2, mr * 2, (mr * 2) / 140, (mr * 2) / 140, 60, 90);
  g.restore();
  g.globalAlpha = 1;
  g.globalCompositeOperation = "source-over";
  // nuvens finas iluminadas pela lua
  for (let i = 0; i < 4; i++) {
    const cl = puff(`ffcloud${i}`, 360, 90, 70 + i, "hsla(215,25%,62%,1)", "hsla(230,30%,18%,1)", false, 0.6);
    g.globalAlpha = 0.28 - i * 0.04;
    const cw = W * (0.9 + rand(i + 80) * 0.6);
    g.drawImage(cl, W * (rand(i + 81) - 0.4) * 0.9, H * (0.16 + i * 0.07), cw, cw * 0.22);
  }
  g.globalAlpha = 1;
  // colinas ao longe
  const far = fractal([[-10, y0 - H * 0.03], [W * 0.4, y0 - H * 0.06], [W + 10, y0 - H * 0.025]], 5, 0.12, 5);
  g.fillStyle = hsla(215, 25, 13, 1);
  g.beginPath();
  poly(g, [...far, [W + 10, y0 + 10], [-10, y0 + 10]]);
  g.fill();
  // mata no horizonte (copas arredondadas e pinheiros)
  g.fillStyle = hsla(212, 28, 8, 1);
  g.beginPath();
  for (let x = -10; x < W + 10; x += 5) {
    const r = 5 + rand(x * 0.37) * 11;
    const y = y0 - rand(x * 0.53 + 3) * H * 0.025 - r * 0.4;
    g.moveTo(x + r, y);
    g.arc(x, y, r, 0, TAU);
  }
  g.rect(-10, y0 - 6, W + 20, 20);
  g.fill();
  g.beginPath();
  for (let i = 0; i < 14; i++) {
    const x = rand(i + 90) * W;
    const th = H * (0.04 + rand(i + 91) * 0.04);
    const tw = th * 0.28;
    g.moveTo(x, y0 - th);
    g.lineTo(x + tw, y0);
    g.lineTo(x - tw, y0);
  }
  g.fill();
  // névoa da mata
  const mist = g.createLinearGradient(0, y0 - H * 0.03, 0, y0 + H * 0.05);
  mist.addColorStop(0, hsla(210, 30, 60, 0));
  mist.addColorStop(0.5, hsla(210, 30, 60, 0.14));
  mist.addColorStop(1, hsla(210, 30, 60, 0));
  g.fillStyle = mist;
  g.fillRect(0, y0 - H * 0.03, W, H * 0.08);
  // campo
  const field = g.createLinearGradient(0, y0, 0, H);
  field.addColorStop(0, hsla(170, 22, 11, 1));
  field.addColorStop(0.3, hsla(160, 26, 7, 1));
  field.addColorStop(1, hsla(150, 30, 3, 1));
  g.fillStyle = field;
  g.fillRect(0, y0 + 4, W, H - y0);
  // brilho do luar sobre o campo (do lado da lua)
  g.globalCompositeOperation = "lighter";
  const sheen = g.createRadialGradient(W * 0.75, y0 + H * 0.03, 0, W * 0.75, y0 + H * 0.03, W * 0.8);
  sheen.addColorStop(0, hsla(200, 30, 40, 0.16));
  sheen.addColorStop(1, hsla(200, 30, 40, 0));
  g.fillStyle = sheen;
  g.fillRect(0, y0, W, H - y0);
  // um calor bem leve da cor escolhida (luz dos vaga-lumes no prado)
  const warm = g.createRadialGradient(W * 0.4, H * 0.72, 0, W * 0.4, H * 0.72, W * 0.7);
  warm.addColorStop(0, hsla(hq, 60, 35, 0.07));
  warm.addColorStop(1, hsla(hq, 60, 35, 0));
  g.fillStyle = warm;
  g.fillRect(0, y0, W, H - y0);
  g.globalCompositeOperation = "source-over";
  // capim do meio (perspectiva: mais baixo longe, mais alto perto), pontas com luar
  g.lineCap = "round";
  for (let i = 0; i < 1100; i++) {
    const k = rand(i * 1.3 + 5) ** 0.8;
    const y = y0 + 6 + k * (H - y0);
    const x = rand(i * 2.1 + 9) * W;
    const bh = lerp(2, 22, k) * (0.6 + rand(i + 3) * 0.8);
    const lean = (rand(i + 4) - 0.4) * bh * 0.5;
    g.strokeStyle = hsla(150 + rand(i + 6) * 30, 25, lerp(14, 6, k) * (0.7 + rand(i + 7) * 0.6), 1);
    g.lineWidth = lerp(0.6, 1.6, k);
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + lean * 0.2, y - bh * 0.6, x + lean, y - bh);
    g.stroke();
    if (rand(i + 8) < 0.35) {
      g.strokeStyle = hsla(200, 25, 60, 0.22 * (1 - k * 0.7));
      g.beginPath();
      g.moveTo(x + lean * 0.6, y - bh * 0.8);
      g.lineTo(x + lean, y - bh);
      g.stroke();
    }
  }
  // névoa baixa sobre o campo
  g.globalCompositeOperation = "lighter";
  const fog = puff("fffog", 400, 80, 77, "hsla(205,30%,55%,1)", "hsla(215,30%,35%,1)", true, 0.8);
  g.globalAlpha = 0.12;
  g.drawImage(fog, -W * 0.2, y0 - H * 0.01, W * 1.4, H * 0.12);
  g.globalAlpha = 0.07;
  g.drawImage(fog, -W * 0.5, y0 + H * 0.08, W * 1.8, H * 0.12);
  g.globalAlpha = 1;
  g.globalCompositeOperation = "source-over";
}

// =====================================================================================
/** Ânimo — Fogos: fogos coloridos sobre a cidade, com fumaça, rastros e reflexo no rio. */
export function fireworks(f: Frame) {
  const { ctx, w, h, t, breath, hue, total } = f;
  const hq = qh(hue);
  const yH = h * 0.7;
  blit(f, layer(f, `fw-sky|${hq}`, (g, W, H) => paintCitySky(g, W, H, hq)));

  // Quantos já subiram: o ritmo acelera ao longo da sessão (de 1 a cada 1,7 s até 1 a cada 0,75 s).
  const T = Math.max(1, total);
  const r0 = 1 / 1.7;
  const r1 = 1 / 0.75;
  const tt = Math.min(t, T);
  const ph = 1.3 + r0 * t + (r1 - r0) * (tt / 2 - (T / (2 * Math.PI)) * Math.sin((Math.PI * tt) / T) + Math.max(0, t - T));
  const rate = lerp(r0, r1, ease(t / T));
  const ROCKET = 1.1;
  const LIFE = 3.2;
  const SMOKE = 7;
  type B = { n: number; age: number; x: number; y: number; c: number; R: number; kind: number };
  const list: B[] = [];
  for (let n = Math.floor(ph); n >= 0 && (ph - n) / rate < ROCKET + SMOKE; n--) {
    const age = (ph - n) / rate;
    list.push({
      n,
      age,
      x: w * (0.16 + rand(n) * 0.68),
      y: h * (0.22 + rand(n + 1) * 0.2),
      c: hq + Math.round((rand(n + 2) - 0.5) * 6) * 22,
      R: Math.min(w, h) * (0.17 + rand(n + 3) * 0.09) * (0.9 + 0.22 * breath),
      kind: rand(n + 5) < 0.22 ? 1 : rand(n + 6) < 0.25 ? 2 : 0, // 0 peônia, 1 salgueiro dourado, 2 anel
    });
  }

  // 1) Clarão no céu e fumaça iluminada.
  for (const b of list) {
    const a = b.age - ROCKET;
    if (a < 0) continue;
    const flash = a < 0.6 ? (1 - a / 0.6) ** 2 : 0;
    if (flash > 0) {
      ctx.globalCompositeOperation = "lighter";
      const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, w * 0.9);
      g.addColorStop(0, hsla(b.c, 60, 50, 0.26 * flash));
      g.addColorStop(1, hsla(b.c, 60, 40, 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, yH);
    }
    const sk = a / (LIFE + SMOKE);
    const smokeA = Math.sin(Math.min(1, sk * 6) * Math.PI / 2) * (1 - sk);
    if (smokeA > 0.01) {
      const sr = b.R * (1.1 + 0.25 * a);
      const sx = b.x + a * 5 + Math.sin(a * 0.4 + b.n) * 8;
      const sy = b.y + a * 3;
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 0.17 * smokeA;
      ctx.drawImage(puff(`smoke${b.n % 3}`, 256, 200, 20 + (b.n % 3), "hsla(230,15%,80%,1)", "hsla(240,15%,45%,1)", false, 0.7),
        sx - sr, sy - sr * 0.75, sr * 2, sr * 1.5);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "lighter";
      const lit = a < LIFE ? (1 - a / LIFE) ** 1.5 : 0;
      light(ctx, glowSprite(b.c, 50, 70), sx, sy, sr * 1.2, 0.3 * lit);
    }
  }

  // 2) Foguetes subindo e as faíscas com rastro, gravidade e resistência do ar.
  ctx.globalCompositeOperation = "lighter";
  for (const b of list) {
    if (b.age < ROCKET) {
      const k = b.age / ROCKET;
      const pos = (kk: number): Pt => [b.x + Math.sin(kk * 6 + b.n) * 3, lerp(yH + 10, b.y, 1 - (1 - kk) ** 2.2)];
      const [rx, ry] = pos(k);
      light(ctx, glowSprite(40, 85, 70), rx, ry, 6, 1);
      for (let j = 1; j < 12; j++) {
        const kk = Math.max(0, k - j * 0.025);
        const [sx, sy] = pos(kk);
        const age = j * 0.025 * ROCKET;
        light(ctx, glowSprite(35, 70, 80), sx + (rand(b.n * 13 + j) - 0.5) * 4 * j * 0.3, sy + age * age * 60, 3.5 - j * 0.2,
          (1 - j / 12) * 0.6);
      }
      continue;
    }
    const a = b.age - ROCKET;
    if (a > LIFE) continue;
    const willow = b.kind === 1;
    const k = a / LIFE;
    const drag = willow ? 1.4 : 2.4;
    const grav = willow ? h * 0.08 : h * 0.05;
    const N = willow ? 36 : 48;
    const fadeK = willow ? (1 - k) ** 0.8 : (1 - k) ** 1.3;
    // brilho branco do estouro
    if (a < 0.35) light(ctx, glowSprite(b.c + 20, 90, 40), b.x, b.y, 30 + 140 * a, (1 - a / 0.35) * 0.9);
    const rot = rand(b.n + 4) * TAU;
    const tilt = 0.35 + rand(b.n + 8) * 0.4;
    for (let i = 0; i < N; i++) {
      let dx: number;
      let dy: number;
      if (b.kind === 2) {
        const an = (i / N) * TAU;
        const ux = Math.cos(an);
        // anel menor e inclinado (como um aro visto de lado)
        const uy = Math.sin(an) * tilt;
        const rr = rot * 0.15;
        dx = (ux * Math.cos(rr) - uy * Math.sin(rr)) * 0.68;
        dy = (ux * Math.sin(rr) + uy * Math.cos(rr)) * 0.68;
      } else {
        // direções numa esfera (espiral dourada), vista de frente: borda mais densa, como no real
        const zz = 1 - (2 * (i + 0.5)) / N;
        const rr = Math.sqrt(1 - zz * zz);
        const th = i * 2.39996 + rot;
        dx = Math.cos(th) * rr;
        dy = Math.sin(th) * rr;
      }
      const sp = b.R * drag * (b.kind === 2 ? 1 : 0.9 + 0.2 * rand(b.n * 7 + i)); // anel: todas na mesma velocidade
      const pos = (aa: number): Pt => {
        const e = (1 - Math.exp(-drag * aa)) / drag;
        return [b.x + dx * sp * e, b.y + dy * sp * e + (grav / drag) * (aa - e)];
      };
      const two = b.kind === 0 && i % 2 === 1 && rand(b.n + 11) < 0.5;
      const cc = willow ? 40 : b.c + (two ? 50 : 0) + (i % 3) * 6;
      const sat = willow ? 85 : 90;
      const lt = Math.round(lerp(88, willow ? 62 : 66, Math.min(1, a * 1.8)) / 6) * 6;
      let crackle = 1;
      if (k > 0.55) crackle = 0.35 + 0.65 * Math.max(0, Math.sin(t * 28 + i * 3.7 + b.n));
      const head = fadeK * crackle;
      const steps = willow ? 7 : 6;
      const dt = willow ? 0.13 : 0.08;
      // rastro: uma linha longa e fraca + a ponta mais forte perto da cabeça
      const pts: Pt[] = [];
      for (let j = steps; j >= 0; j--) pts.push(pos(Math.max(0, a - j * dt)));
      ctx.lineWidth = willow ? 1.2 : 1.5;
      ctx.strokeStyle = hsla(cc, sat, lt - 10, fadeK * 0.28);
      ctx.beginPath();
      poly(ctx, pts, false);
      ctx.stroke();
      ctx.strokeStyle = hsla(cc, sat, lt, fadeK * 0.55);
      ctx.beginPath();
      poly(ctx, pts.slice(-3), false);
      ctx.stroke();
      const hd = pts[pts.length - 1];
      light(ctx, glowSprite(cc, lt, sat), hd[0], hd[1], willow ? 6 : 8, head);
    }
  }
  ctx.globalCompositeOperation = "source-over";

  // 3) Cidade em silhueta na frente.
  blit(f, layer(f, "fw-city", paintCity));

  // 4) Reflexo no rio: copia o céu espelhado, em faixas que ondulam.
  const d = ctx.getTransform().a || 1;
  const cv = ctx.canvas;
  const depth = h - yH;
  const strips = 16;
  const sh = depth / strips;
  ctx.globalAlpha = 0.65;
  for (let i = 0; i < strips; i++) {
    const sy = yH - (i + 1) * sh;
    if (sy < 0) break;
    const off = Math.sin(t * 1.3 + i * 0.9) * (0.6 + i * 0.25) + Math.sin(t * 2.1 + i * 2.3) * 0.6;
    ctx.save();
    ctx.translate(off, yH + (i + 1) * sh);
    ctx.scale(1, -1);
    ctx.drawImage(cv, 0, Math.floor(sy * d), cv.width, Math.ceil(sh * d), 0, 0, w, sh + 0.6);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  const wg = ctx.createLinearGradient(0, yH, 0, h);
  wg.addColorStop(0, hsla(230, 40, 8, 0.3));
  wg.addColorStop(0.35, hsla(235, 40, 5, 0.62));
  wg.addColorStop(1, hsla(240, 40, 3, 0.9));
  ctx.fillStyle = wg;
  ctx.fillRect(0, yH, w, depth);
  // brilhos coloridos na água embaixo de cada estouro
  ctx.globalCompositeOperation = "lighter";
  for (const b of list) {
    const a = b.age - ROCKET;
    if (a < 0 || a > LIFE) continue;
    const k = 1 - a / LIFE;
    for (let j = 0; j < 6; j++) {
      const gy = yH + 3 + rand(b.n * 5 + j) ** 1.5 * depth * 0.5;
      const gx = b.x + (rand(b.n * 9 + j) - 0.5) * b.R * 1.4 + Math.sin(t * 2 + j) * 4;
      const gw = 14 + rand(b.n + j) * 30;
      ctx.globalAlpha = 0.35 * k * k * (0.5 + 0.5 * Math.sin(t * 5 + j * 2));
      ctx.drawImage(glowSprite(b.c, 65, 85), gx - gw / 2, gy - 1.5, gw, 3);
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  topShade(f, 0.3);
}

/** Céu noturno da cidade: degradê, estrelas e a luz da cidade no horizonte. */
function paintCitySky(g: G, W: number, H: number, hq: number) {
  const yH = H * 0.7;
  const sky = g.createLinearGradient(0, 0, 0, yH);
  sky.addColorStop(0, hsla(235, 45, 4, 1));
  sky.addColorStop(0.6, hsla(250, 35, 9, 1));
  sky.addColorStop(1, hsla(hq, 35, 17, 1));
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  paintStars(g, W, yH * 0.7, 160, 23);
  const glow = g.createRadialGradient(W / 2, yH, 0, W / 2, yH, W * 0.9);
  glow.addColorStop(0, hsla(35, 60, 45, 0.18));
  glow.addColorStop(1, hsla(35, 60, 45, 0));
  g.fillStyle = glow;
  g.fillRect(0, 0, W, yH);
  g.fillStyle = hsla(240, 40, 3, 1);
  g.fillRect(0, yH, W, H - yH);
}

/** Silhueta da cidade: prédios em duas distâncias, janelas acesas e luzes de aviso. */
function paintCity(g: G, W: number, H: number) {
  const yH = H * 0.7;
  // fundo (mais apagado pela distância)
  let x = -5;
  let i = 0;
  while (x < W) {
    const bw = 12 + rand(i + 1000) * 26;
    const bh = H * (0.03 + rand(i + 1001) * 0.07);
    g.fillStyle = hsla(238, 22, 11, 1);
    g.fillRect(x, yH - bh, bw - 1, bh);
    for (let wy = yH - bh + 4; wy < yH - 3; wy += 6) {
      for (let wx = x + 3; wx < x + bw - 4; wx += 5) {
        if (rand(wx * 0.7 + wy * 1.3) > 0.85) {
          g.fillStyle = hsla(40, 60, 60, 0.25);
          g.fillRect(wx, wy, 1.5, 2);
        }
      }
    }
    x += bw;
    i++;
  }
  // frente
  x = -8;
  while (x < W) {
    const bw = 16 + rand(i + 2000) * 36;
    const tall = rand(i + 2002) < 0.12;
    const bh = H * (tall ? 0.15 + rand(i + 2003) * 0.06 : 0.035 + rand(i + 2001) * 0.08);
    const top = yH - bh;
    const body = g.createLinearGradient(x, 0, x + bw, 0);
    body.addColorStop(0, hsla(240, 30, 6, 1));
    body.addColorStop(1, hsla(240, 30, 3.5, 1));
    g.fillStyle = body;
    g.fillRect(x, top, bw, bh);
    if (tall) {
      g.fillRect(x + bw / 2 - 1, top - H * 0.025, 2, H * 0.025);
      g.fillStyle = "rgba(255,60,50,0.9)";
      g.beginPath();
      g.arc(x + bw / 2, top - H * 0.025, 1.5, 0, TAU);
      g.fill();
    }
    for (let wy = top + 4; wy < yH - 3; wy += 7) {
      for (let wx = x + 3; wx < x + bw - 4; wx += 5) {
        const r = rand(wx * 1.7 + wy * 0.9 + 5);
        if (r > 0.8) {
          const cool = r > 0.96;
          g.fillStyle = cool ? hsla(200, 40, 80, 0.6) : hsla(36 + r * 20, 85, 62, 0.4 + (r - 0.8) * 3);
          g.fillRect(wx, wy, 2, 3);
        }
      }
    }
    x += bw + rand(i + 2004) * 3;
    i++;
  }
  // margem do rio
  g.fillStyle = hsla(240, 30, 3, 1);
  g.fillRect(0, yH - 1.5, W, 3);
}

// =====================================================================================
interface MountainGeo {
  main: Path2D;
  shade: Path2D;
  snow: Path2D;
  gullies: Pt[][];
  right: Pt[];
  ridges: Pt[][];
}
const geos = new Map<string, MountainGeo>();

/** Formas da montanha (calculadas uma vez por tamanho de tela). */
function mountainGeo(w: number, h: number): MountainGeo {
  const key = `${Math.round(w)}x${Math.round(h)}`;
  let g = geos.get(key);
  if (g) return g;
  if (geos.size > 4) geos.clear();
  const px = w / 2;
  const peakY = h * 0.2;
  const half = Math.max(w * 0.7, h * 0.45);
  const left = fractal([[px - half, h + 5], [px - half * 0.34, h * 0.52], [px - half * 0.15, h * 0.34], [px - half * 0.05, h * 0.25], [px, peakY]], 5, 0.18, 101);
  const right = fractal([[px, peakY], [px + half * 0.07, h * 0.245], [px + half * 0.2, h * 0.32], [px + half * 0.38, h * 0.46], [px + half, h + 5]], 5, 0.18, 202);
  const main = new Path2D();
  poly(main, [...left, ...right.slice(1)]);
  // aresta que separa o lado na sombra (esquerda) do lado iluminado
  const spine = fractal([[px, peakY], [px - half * 0.03, h * 0.32], [px + half * 0.07, h * 0.52], [px - half * 0.02, h * 0.72], [px + half * 0.1, h + 5]], 4, 0.3, 303);
  const shade = new Path2D();
  poly(shade, [...left, ...spine.slice(1).reverse().slice(0, -1)]);
  // neve: borda de baixo recortada, com "dedos" descendo pelas canaletas
  const ctrl: Pt[] = [];
  const x0 = px - half * 0.5;
  const x1 = px + half * 0.55;
  for (let i = 0; i <= 12; i++) {
    const x = lerp(x0, x1, i / 12);
    const base = peakY + h * 0.11 + (Math.abs(x - px) / half) * h * 0.1;
    const finger = i % 2 ? rand(i + 400) ** 1.3 * h * 0.08 : -rand(i + 401) * h * 0.02;
    ctrl.push([x, base + finger]);
  }
  const snowPts = fractal(ctrl, 3, 0.55, 450);
  const snow = new Path2D();
  poly(snow, [...snowPts, [x1, 0], [x0, 0]]);
  // canaletas / arestas de rocha
  const gullies: Pt[][] = [];
  for (let i = 0; i < 12; i++) {
    const sideL = i % 2 === 0;
    const ky = 0.24 + rand(i + 500) * 0.3;
    const sx = px + (sideL ? -1 : 1) * half * (0.04 + (ky - 0.2) * 0.45) * (0.5 + rand(i + 501) * 0.5);
    const len = h * (0.1 + rand(i + 502) * 0.16);
    const ex = sx + (sideL ? -1 : 1) * len * (0.15 + rand(i + 503) * 0.3);
    gullies.push(fractal([[sx, h * ky], [ex, h * ky + len]], 4, 0.35, 600 + i * 20));
  }
  // cordilheiras ao fundo
  const ridges: Pt[][] = [0.5, 0.58, 0.67].map((by, l) => {
    const amp = h * (0.08 - l * 0.012);
    const pts: Pt[] = [];
    for (let k = 0; k <= 4; k++) pts.push([lerp(-10, w + 10, k / 4), h * by - rand(l * 10 + k + 700) * amp]);
    return fractal(pts, 4, 0.35, 800 + l * 50);
  });
  g = { main, shade, snow, gullies, right, ridges };
  geos.set(key, g);
  return g;
}

/** Fundo da montanha: céu e cordilheiras com perspectiva atmosférica. `dawn` 0 = noite, 1 = aurora. */
function paintMountainBack(g: G, W: number, H: number, hq: number, dawn: number, geo: MountainGeo) {
  const sky = g.createLinearGradient(0, 0, 0, H * 0.75);
  if (dawn) {
    sky.addColorStop(0, hsla(225, 45, 13, 1));
    sky.addColorStop(0.35, hsla(250, 35, 24, 1));
    sky.addColorStop(0.7, hsla(hq - 15, 55, 45, 1));
    sky.addColorStop(1, hsla(hq + 15, 80, 66, 1));
  } else {
    sky.addColorStop(0, hsla(235, 45, 4, 1));
    sky.addColorStop(0.55, hsla(250, 40, 9, 1));
    sky.addColorStop(1, hsla(hq, 40, 16, 1));
  }
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  if (!dawn) paintStars(g, W, H * 0.55, 200, 61);
  const cols = dawn
    ? [[hq - 20, 28, 44], [hq - 35, 25, 31], [250, 22, 20]]
    : [[245, 25, 16], [245, 25, 11], [245, 26, 7.5]];
  const haze = dawn ? [hq + 10, 60, 62] : [hq, 30, 20];
  geo.ridges.forEach((pts, l) => {
    const [ch, cs, cl] = cols[l];
    let top = H;
    for (const [, y] of pts) top = Math.min(top, y);
    const gr = g.createLinearGradient(0, top, 0, top + H * 0.2);
    gr.addColorStop(0, hsla(ch, cs, cl + (dawn ? 6 : 2), 1));
    gr.addColorStop(0.5, hsla(ch, cs, cl, 1));
    gr.addColorStop(1, hsla(haze[0], haze[1], lerp(cl, haze[2], 0.5), 1));
    g.fillStyle = gr;
    g.beginPath();
    poly(g, [...pts, [W + 10, H], [-10, H]]);
    g.fill();
    // borda iluminada
    g.strokeStyle = dawn ? hsla(hq + 25, 80, 75, 0.25) : hsla(220, 40, 60, 0.1);
    g.lineWidth = 1;
    g.beginPath();
    poly(g, pts, false);
    g.stroke();
    // névoa no vale atrás da próxima cordilheira
    const mist = g.createLinearGradient(0, top + H * 0.05, 0, top + H * 0.16);
    mist.addColorStop(0, hsla(haze[0], haze[1], haze[2], 0));
    mist.addColorStop(1, hsla(haze[0], haze[1], haze[2], dawn ? 0.35 : 0.18));
    g.fillStyle = mist;
    g.fillRect(0, top + H * 0.05, W, H * 0.11);
  });
}

/** Montanha principal: rocha com textura, lado na sombra, neve, canaletas e pinheiros na frente. */
function paintMountainFront(g: G, W: number, H: number, hq: number, dawn: number, geo: MountainGeo) {
  const peakY = H * 0.2;
  const base = g.createLinearGradient(0, peakY, 0, H);
  if (dawn) {
    base.addColorStop(0, hsla(hq, 18, 36, 1));
    base.addColorStop(0.3, hsla(250, 14, 21, 1));
    base.addColorStop(1, hsla(245, 25, 7, 1));
  } else {
    base.addColorStop(0, hsla(230, 15, 24, 1));
    base.addColorStop(0.3, hsla(235, 18, 13, 1));
    base.addColorStop(1, hsla(240, 25, 4, 1));
  }
  g.fillStyle = base;
  g.fill(geo.main);
  g.save();
  g.clip(geo.main);
  // neve
  g.save();
  g.clip(geo.snow);
  const sn = g.createLinearGradient(W * 0.3, 0, W * 0.75, 0);
  if (dawn) {
    sn.addColorStop(0, hsla(240, 25, 52, 1));
    sn.addColorStop(0.5, hsla(hq + 10, 55, 80, 1));
    sn.addColorStop(1, hsla(hq + 20, 75, 88, 1));
  } else {
    sn.addColorStop(0, hsla(225, 22, 32, 1));
    sn.addColorStop(0.5, hsla(220, 25, 55, 1));
    sn.addColorStop(1, hsla(215, 30, 66, 1));
  }
  g.fillStyle = sn;
  g.fillRect(0, 0, W, H);
  g.restore();
  // textura de rocha
  g.globalCompositeOperation = "overlay";
  g.globalAlpha = 0.35;
  fillNoise(g, noise().gray, 0, 0, W, H, 1.6, 0.9, 120, 40);
  g.globalAlpha = 1;
  g.globalCompositeOperation = "source-over";
  // fendas e lascas de rocha seguindo a inclinação da encosta
  const px = W / 2;
  for (let i = 0; i < 260; i++) {
    const y = peakY + rand(i * 1.9 + 3000) ** 0.9 * H * 0.6;
    const spread = (y - peakY) * 0.75 + 10;
    const x = px + (rand(i * 2.3 + 3001) * 2 - 1) * spread;
    const dir = Math.sign(x - px + 0.01);
    const len = 5 + rand(i + 3002) * 18;
    const ex = x + dir * len * (0.35 + rand(i + 3003) * 0.3);
    const ey = y + len;
    g.strokeStyle = "rgba(5,5,15,0.3)";
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(ex, ey);
    g.stroke();
    g.strokeStyle = dawn ? hsla(hq + 20, 50, 80, dir > 0 ? 0.16 : 0.05) : `rgba(200,215,255,${dir > 0 ? 0.08 : 0.03})`;
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(x + 1.2, y);
    g.lineTo(ex + 1.2, ey);
    g.stroke();
  }
  // canaletas: sombra escura + fio de luz ao lado
  g.lineCap = "round";
  g.lineJoin = "round";
  g.filter = "blur(1.2px)";
  for (const pts of geo.gullies) {
    g.strokeStyle = "rgba(5,5,15,0.28)";
    g.lineWidth = 3;
    g.beginPath();
    poly(g, pts, false);
    g.stroke();
    g.save();
    g.translate(2, 0);
    g.strokeStyle = dawn ? hsla(hq + 20, 60, 80, 0.12) : "rgba(200,215,255,0.05)";
    g.lineWidth = 1.5;
    g.beginPath();
    poly(g, pts, false);
    g.stroke();
    g.restore();
  }
  // lado na sombra (borda macia)
  g.filter = "blur(5px)";
  g.fillStyle = dawn ? hsla(250, 40, 12, 0.5) : "rgba(2,3,12,0.45)";
  g.fill(geo.shade);
  g.filter = "none";
  // luz quente no lado iluminado (aurora)
  if (dawn) {
    g.globalCompositeOperation = "lighter";
    const lit = g.createLinearGradient(W * 0.5, 0, W, H * 0.4);
    lit.addColorStop(0, hsla(hq + 15, 80, 50, 0));
    lit.addColorStop(1, hsla(hq + 15, 80, 50, 0.16));
    g.fillStyle = lit;
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "source-over";
  }
  // sopé escuro (onde fica o texto)
  const foot = g.createLinearGradient(0, H * 0.6, 0, H);
  foot.addColorStop(0, "rgba(0,0,8,0)");
  foot.addColorStop(1, "rgba(0,0,8,0.7)");
  g.fillStyle = foot;
  g.fillRect(0, H * 0.6, W, H * 0.4);
  g.restore();
  // luz na aresta da direita
  g.strokeStyle = dawn ? hsla(hq + 25, 90, 78, 0.55) : hsla(215, 40, 75, 0.22);
  g.lineWidth = 1.3;
  g.beginPath();
  poly(g, geo.right.filter(([, y]) => y < H * 0.62), false);
  g.stroke();
  // pinheiros escuros na frente, nos cantos
  g.fillStyle = hsla(240, 30, 2.5, 1);
  for (let i = 0; i < 16; i++) {
    const leftSide = i % 2 === 0;
    const x = leftSide ? rand(i + 950) * W * 0.22 - 10 : W - rand(i + 950) * W * 0.22 + 10;
    const th = H * (0.1 + rand(i + 951) * 0.14);
    pine(g, x, H + 4, th, i);
  }
}

function pine(g: G, x: number, baseY: number, th: number, seed: number) {
  g.beginPath();
  g.moveTo(x, baseY - th);
  const tiers = 7;
  for (let k = 1; k <= tiers; k++) {
    const y = baseY - th + (th * 0.92 * k) / tiers;
    const half = th * 0.2 * (k / tiers) * (0.85 + rand(seed * 10 + k) * 0.3);
    g.lineTo(x + half, y);
    g.lineTo(x + half * 0.35, y - th * 0.02);
  }
  g.lineTo(x + 2, baseY);
  g.lineTo(x - 2, baseY);
  for (let k = tiers; k >= 1; k--) {
    const y = baseY - th + (th * 0.92 * k) / tiers;
    const half = th * 0.2 * (k / tiers) * (0.85 + rand(seed * 10 + k + 5) * 0.3);
    g.lineTo(x - half * 0.35, y - th * 0.02);
    g.lineTo(x - half, y);
  }
  g.closePath();
  g.fill();
}

/** Coragem — Montanha: um ponto de luz sobe a trilha em zigue-zague até o cume, da noite à aurora. */
export function mountain(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  const hq = qh(hue);
  const climb = ease(progress * 1.05);
  const geo = mountainGeo(w, h);

  // Noite e aurora prontas; a cena vai trocando de uma para a outra conforme você sobe.
  blit(f, layer(f, `mt-back0|${hq}`, (g, W, H) => paintMountainBack(g, W, H, hq, 0, geo)));
  blit(f, layer(f, `mt-back1|${hq}`, (g, W, H) => paintMountainBack(g, W, H, hq, 1, geo)), climb);

  ctx.globalCompositeOperation = "lighter";
  // Sol nascendo atrás das montanhas.
  const sunY = lerp(h * 0.7, h * 0.55, climb);
  light(ctx, glowSprite(hq + 25, 70, 90), w * 0.82, sunY, w * (0.5 + 0.15 * breath), 0.4 * climb);
  // Estrelas piscando (somem com a aurora).
  for (let i = 0; i < 24; i++) {
    const tw = Math.max(0, Math.sin(t * (0.5 + rand(i + 300) * 0.8) + i * 3));
    light(ctx, glowSprite(215, 90, 30), rand(i + 301) * w, h * 0.1 + rand(i + 302) * h * 0.35, 2 + rand(i + 303) * 2,
      tw * 0.6 * (1 - climb));
  }
  ctx.globalCompositeOperation = "source-over";

  // Mar de nuvens entre as cordilheiras e a montanha.
  const cloudN = puff("mtcloudN", 320, 110, 31, "hsla(220,22%,62%,1)", "hsla(235,25%,22%,1)", false, 0.7);
  const cloudD = puff(`mtcloudD|${hq}`, 320, 110, 31, hsla(hq + 20, 80, 86, 1), hsla(hq - 30, 30, 42, 1), false, 0.7);
  for (let i = 0; i < 9; i++) {
    const cw = w * (0.7 + rand(i + 40) * 0.5);
    const x = ((rand(i + 41) * w * 1.6 + t * (3 + rand(i + 42) * 4)) % (w * 1.6)) - w * 0.3 - cw / 2;
    const y = h * (0.58 + rand(i + 43) * 0.08);
    const a = 0.45 + 0.2 * rand(i + 44);
    ctx.globalAlpha = a * (1 - climb);
    ctx.drawImage(cloudN, x, y - cw * 0.17, cw, cw * 0.34);
    ctx.globalAlpha = a * climb;
    ctx.drawImage(cloudD, x, y - cw * 0.17, cw, cw * 0.34);
  }
  ctx.globalAlpha = 1;

  blit(f, layer(f, `mt-front0|${hq}`, (g, W, H) => paintMountainFront(g, W, H, hq, 0, geo)));
  blit(f, layer(f, `mt-front1|${hq}`, (g, W, H) => paintMountainFront(g, W, H, hq, 1, geo)), climb);

  // Fiapos de névoa passando na frente da encosta.
  for (let i = 0; i < 3; i++) {
    const cw = w * (0.9 + rand(i + 60) * 0.5);
    const x = ((rand(i + 61) * w * 1.8 + t * (5 + i * 2)) % (w * 1.8)) - w * 0.4 - cw / 2;
    const y = h * (0.52 + i * 0.1);
    ctx.globalAlpha = 0.06 * (1 - climb);
    ctx.drawImage(cloudN, x, y - cw * 0.1, cw, cw * 0.2);
    ctx.globalAlpha = 0.06 * climb;
    ctx.drawImage(cloudD, x, y - cw * 0.1, cw, cw * 0.2);
  }
  ctx.globalAlpha = 1;

  // Trilha em zigue-zague (base → cume).
  const peakX = w / 2;
  const peakY = h * 0.2;
  const baseY = h * 0.92;
  const half = Math.max(w * 0.7, h * 0.45);
  const turns = 7;
  const point = (k: number): Pt => {
    const y = lerp(baseY, peakY + h * 0.02, k);
    const width = lerp(half * 0.5, 0, k);
    const zig = ((k * turns) % 1) * 2 - 1;
    const tri = 1 - Math.abs(zig) * 2;
    return [peakX + tri * width * 0.5, y];
  };
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.setLineDash([2, 6]);
  ctx.strokeStyle = hsla(hq, 30, 80, 0.16);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let i = 0; i <= 200; i++) {
    const [x, y] = point(i / 200);
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  // Caminho já percorrido, brilhando.
  ctx.globalCompositeOperation = "lighter";
  glowStroke(ctx, () => {
    ctx.beginPath();
    const steps = Math.max(2, Math.round(200 * climb));
    for (let i = 0; i <= steps; i++) {
      const [x, y] = point((i / steps) * climb);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
  }, hq, 1.3, 0.7 + 0.2 * breath);

  // Estrela no cume: acende mais conforme você se aproxima.
  light(ctx, glowSprite(hq + 20, 70, 80), peakX, peakY - 6, 30 + 60 * climb + 18 * breath, 0.22 + 0.55 * climb);
  light(ctx, glowSprite(hq + 20, 92, 60), peakX, peakY - 6, 5 + 4 * climb + 2 * breath, 0.6 + 0.4 * climb);
  // Você, subindo: a luz ilumina a rocha em volta.
  const [x, y] = point(climb);
  light(ctx, glowSprite(hq + 10, 55, 80), x, y, 70 + 25 * breath, 0.22 + 0.12 * breath);
  light(ctx, glowSprite(hq, 75), x, y, 22 + 14 * breath, 0.65);
  light(ctx, glowSprite(hq, 92, 60), x, y, 6 + 2 * breath, 1);
  ctx.globalCompositeOperation = "source-over";
  topShade(f, 0.3);
}
