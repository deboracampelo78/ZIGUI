/**
 * Pulsos do grupo "Acalmar" — versão realista: luz, profundidade, textura e atmosfera.
 *
 * Texturas pesadas (nuvens, pedra, brasa, película da bolha, fundos) são geradas UMA vez com
 * ruído determinístico e guardadas em canvases pequenos (cache com limite). A cada quadro só
 * desenhamos imagens prontas, gradientes e poucos traços — leve no celular.
 */
import { clamp01, ease, glowSprite, hsla, lerp, light, rand, TAU, type Frame } from "./core";

// ---------- Ferramentas internas: cache, ruído e cores ----------

const cache = new Map<string, HTMLCanvasElement>();

function newCanvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/** Desenha uma vez e guarda; o cache tem limite para não crescer sem fim. */
function memo(key: string, w: number, h: number, paint: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
  let c = cache.get(key);
  if (c) return c;
  c = newCanvas(w, h);
  paint(c.getContext("2d")!, c.width, c.height);
  if (cache.size > 70) cache.delete(cache.keys().next().value!);
  cache.set(key, c);
  return c;
}

/** Arredonda a cor em "degraus" para reaproveitar o cache. */
const step = (hue: number, s: number) => Math.round(hue / s) * s;
const smooth = (a: number, b: number, x: number) => {
  const k = clamp01((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};

/** Número pseudo-aleatório por coordenada inteira (sempre igual). */
function hash(x: number, y: number, s: number) {
  let n = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n ^= n >>> 16;
  return (n >>> 0) / 4294967296;
}

/** Ruído suave (value noise). `p` = período para repetir sem emenda. */
function vnoise(x: number, y: number, s: number, p = 1 << 20) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const x0 = ((xi % p) + p) % p;
  const y0 = ((yi % p) + p) % p;
  const x1 = (x0 + 1) % p;
  const y1 = (y0 + 1) % p;
  const a = hash(x0, y0, s);
  const b = hash(x1, y0, s);
  const c = hash(x0, y1, s);
  const d = hash(x1, y1, s);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Ruído em camadas (detalhe grande + pequeno), 0..1. */
function fbm(x: number, y: number, s: number, oct = 4, p = 1 << 20) {
  let v = 0;
  let amp = 0.5;
  let fr = 1;
  let norm = 0;
  for (let o = 0; o < oct; o++) {
    v += amp * vnoise(x * fr, y * fr, s + o * 17, p * fr);
    norm += amp;
    amp *= 0.5;
    fr *= 2;
  }
  return v / norm;
}

/** HSL (graus, 0..1, 0..1) → RGB 0..255. */
function rgb(hh: number, s: number, l: number): [number, number, number] {
  const hn = ((((hh % 360) + 360) % 360) / 360);
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const ch = (tt: number) => {
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 0.5) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [ch(hn + 1 / 3) * 255, ch(hn) * 255, ch(hn - 1 / 3) * 255];
}

/** Pinta pixel a pixel (só na criação das texturas, nunca a cada quadro). */
function pixels(g: CanvasRenderingContext2D, w: number, h: number, fn: (x: number, y: number, o: number[]) => void) {
  const img = g.createImageData(w, h);
  const d = img.data;
  const o = [0, 0, 0, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      o[0] = o[1] = o[2] = o[3] = 0;
      fn(x, y, o);
      const i = (y * w + x) * 4;
      d[i] = o[0];
      d[i + 1] = o[1];
      d[i + 2] = o[2];
      d[i + 3] = o[3];
    }
  }
  g.putImageData(img, 0, 0);
}

/** Pinta uma máscara branca com uma cor (cacheado por chave). */
function tint(mask: HTMLCanvasElement, key: string, color: string) {
  return memo(key, mask.width, mask.height, (g, w, h) => {
    g.drawImage(mask, 0, 0);
    g.globalCompositeOperation = "source-in";
    g.fillStyle = color;
    g.fillRect(0, 0, w, h);
  });
}

/** Escurece de leve o topo e a faixa de baixo para o texto branco continuar legível. */
function textShade(f: Frame, top = 0.35, bottom = 0.3) {
  const { ctx, w, h } = f;
  let g = ctx.createLinearGradient(0, 0, 0, h * 0.16);
  g.addColorStop(0, `rgba(0,0,0,${top})`);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h * 0.16);
  g = ctx.createLinearGradient(0, h * 0.66, 0, h);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(0.5, `rgba(0,0,0,${bottom * 0.8})`);
  g.addColorStop(1, `rgba(0,0,0,${bottom})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, h * 0.66, w, h * 0.34);
}

/** Campo de estrelas fixo (milhares de pontinhos, desenhado uma vez). */
function starField(w: number, h: number, hue: number, seed: number, count: number) {
  return memo(`stars|${Math.round(w)}|${Math.round(h)}|${step(hue, 20)}|${seed}|${count}`, w, h, (g, cw, ch) => {
    for (let i = 0; i < count; i++) {
      const x = rand(i * 3 + seed) * cw;
      const y = rand(i * 3 + 1 + seed) * ch;
      const mag = Math.pow(rand(i * 3 + 2 + seed), 4);
      const sh = hue + (rand(i + seed * 7) - 0.5) * 120; // temperatura de cor variada
      const a = 0.18 + 0.75 * mag;
      if (mag > 0.45) {
        const r = 1.5 + mag * 3.5;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, hsla(sh, 40, 92, a));
        gr.addColorStop(0.3, hsla(sh, 60, 75, a * 0.35));
        gr.addColorStop(1, hsla(sh, 60, 60, 0));
        g.fillStyle = gr;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      } else {
        g.fillStyle = hsla(sh, 35, 85, a);
        const s = 0.6 + mag * 1.4;
        g.fillRect(x, y, s, s);
      }
    }
  });
}

/** Nebulosa colorida (gás com filamentos e poeira escura). `band` = faixa diagonal (Via Láctea). */
function nebula(hue: number, seed: number, band: boolean) {
  return memo(`neb|${step(hue, 10)}|${seed}|${band}`, 128, 256, (g, w, h) =>
    pixels(g, w, h, (x, y, o) => {
      const u = x / w;
      const v = y / h;
      const wx = fbm(u * 3, v * 6, seed + 1, 3);
      const wy = fbm(u * 3 + 5, v * 6, seed + 2, 3);
      const n = fbm(u * 3 + wx * 1.8, v * 6 + wy * 1.8, seed, 5);
      let dens = smooth(0.4, 0.82, n);
      if (band) {
        const dd = (u - 0.5) * 0.85 - (v - 0.45) * 0.42;
        dens = dens * (Math.exp(-(dd * dd) / 0.018) * 1.3 + 0.08);
      }
      dens *= 1 - 0.75 * smooth(0.52, 0.72, fbm(u * 8, v * 16, seed + 9, 4)); // poeira escura
      const hh = hue + (fbm(u * 2, v * 4, seed + 3, 2) - 0.5) * 140;
      const [r, gg, b] = rgb(hh, 0.7, 0.3 + 0.32 * dens);
      o[0] = r;
      o[1] = gg;
      o[2] = b;
      o[3] = 255 * Math.min(1, dens * 1.1);
    }),
  );
}

/** Reflexo de lente alongado (anamórfico): elipse de luz bem fina. */
function streakSprite(hue: number) {
  return memo(`streak|${step(hue, 10)}`, 256, 24, (g) => {
    g.scale(1, 24 / 256);
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, hsla(hue, 60, 92, 0.9));
    gr.addColorStop(0.12, hsla(hue, 80, 72, 0.35));
    gr.addColorStop(1, hsla(hue, 80, 60, 0));
    g.fillStyle = gr;
    g.fillRect(0, 0, 256, 256);
  });
}

/** Estrela com raios de difração (como em foto de telescópio). */
function spikeSprite(hue: number) {
  return memo(`spike|${step(hue, 10)}`, 96, 96, (g) => {
    const c = 48;
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      const gr = g.createLinearGradient(c - dx * c, c - dy * c, c + dx * c, c + dy * c);
      gr.addColorStop(0, hsla(hue, 70, 75, 0));
      gr.addColorStop(0.5, hsla(hue, 50, 92, 0.85));
      gr.addColorStop(1, hsla(hue, 70, 75, 0));
      g.fillStyle = gr;
      if (dx) g.fillRect(0, c - 0.8, 96, 1.6);
      else g.fillRect(c - 0.8, 0, 1.6, 96);
    }
    const core = g.createRadialGradient(c, c, 0, c, c, 14);
    core.addColorStop(0, hsla(hue, 30, 98, 1));
    core.addColorStop(0.25, hsla(hue, 70, 80, 0.5));
    core.addColorStop(1, hsla(hue, 80, 60, 0));
    g.fillStyle = core;
    g.fillRect(c - 14, c - 14, 28, 28);
  });
}

/** Nuvem fina que se repete na horizontal sem emenda (máscara branca). */
function cloudMask(seed: number) {
  return memo(`cloud|${seed}`, 256, 64, (g, w, h) =>
    pixels(g, w, h, (x, y, o) => {
      const u = (x / w) * 4;
      const v = (y / h) * 2;
      const n = fbm(u + fbm(u, v, seed + 4, 2, 4) * 0.8, v * 1.2, seed, 5, 4);
      const band = Math.sin((y / h) * Math.PI);
      o[0] = o[1] = o[2] = 255;
      o[3] = 255 * smooth(0.45, 0.8, n) * band * band;
    }),
  );
}

// =====================================================================
/** Mente acelerada — Fio: cometa de luz em 3D que começa rápido e vai desacelerando. */
export function thread(f: Frame) {
  const { ctx, w, h, t, breath, hue, total } = f;
  const cx = w / 2;
  const cy = h * 0.44;

  // Espaço profundo: fundo escuro + duas camadas de nebulosa em paralaxe + estrelas.
  const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.8);
  bg.addColorStop(0, hsla(hue + 10, 45, 9 + 4 * breath, 1));
  bg.addColorStop(0.5, hsla(hue + 30, 40, 4, 1));
  bg.addColorStop(1, hsla(hue + 40, 30, 2, 1));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = "lighter";
  const drift = Math.sin(t * 0.02) * w * 0.04;
  ctx.globalAlpha = 0.18 + 0.16 * breath;
  ctx.drawImage(nebula(hue, 3, false), -w * 0.1 + drift, -h * 0.04, w * 1.2, h * 1.08);
  ctx.save();
  ctx.translate(w, 0);
  ctx.scale(-1, 1);
  ctx.globalAlpha = 0.1 + 0.07 * breath;
  ctx.drawImage(nebula(hue + 50, 7, false), -w * 0.15 + drift * 2, h * 0.1, w * 1.3, h);
  ctx.restore();
  ctx.globalAlpha = 0.85;
  ctx.drawImage(starField(w, h, hue, 1, 260), drift * 0.3, 0);
  ctx.globalAlpha = 1;

  // Curva em 3D girando devagar: perto = maior e mais claro, longe = menor e apagado.
  const s = Math.min(w, h * 0.8) * 0.36 * (0.62 + 0.38 * breath);
  const d = t * 0.05;
  const rot = Math.sin(t * 0.05) * 0.7;
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  const at = (u: number): [number, number, number] => {
    const X = Math.sin(3 * u + d);
    const Y = Math.sin(2 * u) * 0.8;
    const Z = Math.cos(3 * u + d) * 0.75;
    const xr = X * cr + Z * sr;
    const zr = -X * sr + Z * cr;
    const k = 1 / (1 + zr * 0.32);
    return [cx + xr * s * k, cy + Y * s * k, k];
  };
  // Velocidade cai de v0 para v1 ao longo da sessão; a posição é a integral disso.
  const v0 = 0.75;
  const v1 = 0.18;
  const T = Math.max(1, total);
  const headAt = (tt: number) => {
    const tc = Math.min(Math.max(0, tt), T);
    return v0 * tc + ((v1 - v0) * tc * tc) / (2 * T) + Math.max(0, tt - T) * v1;
  };
  const head = headAt(t);
  const speed = lerp(v0, v1, Math.min(1, t / T));

  // Órbita-guia fina, mais visível na parte da frente.
  const paths = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
  let prev = at(0);
  for (let i = 1; i <= 160; i++) {
    const p = at((i / 160) * TAU);
    const b = Math.max(0, Math.min(3, Math.floor(((prev[2] + p[2]) / 2 - 0.78) * 5.5)));
    paths[b].moveTo(prev[0], prev[1]);
    paths[b].lineTo(p[0], p[1]);
    prev = p;
  }
  ctx.lineCap = "round";
  for (let b = 0; b < 4; b++) {
    ctx.lineWidth = 0.6 + b * 0.45;
    ctx.strokeStyle = hsla(hue, 70, 65, 0.035 + b * 0.035);
    ctx.stroke(paths[b]);
  }

  // Rastro: halo largo (sprites) + filamento brilhante afinando para trás.
  const len = 1.2 + speed * 2.4; // rastro mais longo quando rápido
  for (let i = 0; i < 70; i++) {
    const k = i / 70;
    const [x, y, kz] = at(head - len + k * len);
    light(ctx, glowSprite(hue - 40 + Math.round(k * 5) * 10, 70), x, y, (3 + k * 12) * kz, k * k * 0.38 * kz);
  }
  let [px, py] = at(head - len);
  for (let i = 1; i <= 48; i++) {
    const k = i / 48;
    const [x, y, kz] = at(head - len + k * len);
    ctx.lineWidth = (0.4 + k * 2.6) * kz;
    ctx.strokeStyle = hsla(hue + 10, 90, 62 + k * 30, k * 0.8);
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(x, y);
    ctx.stroke();
    px = x;
    py = y;
  }

  // Poeira de luz que se solta do cometa e fica para trás, se apagando.
  for (let j = 0; j < 40; j++) {
    const age = (t * 0.55 + rand(j + 50)) % 1;
    const born = t - age / 0.55;
    const [bx, by, bk] = at(headAt(born));
    const ang = rand(j + 60) * TAU;
    const dist = age * (14 + rand(j + 70) * 30) * bk;
    const tw = 0.6 + 0.4 * Math.sin(t * 5 + j * 2.3);
    light(ctx, glowSprite(hue + 20, 85, 60), bx + Math.cos(ang) * dist, by + Math.sin(ang) * dist - age * 10,
      (1.5 + rand(j + 80) * 3) * bk, (1 - age) * (1 - age) * 0.7 * tw);
  }

  // Cabeça: luz que ilumina o espaço em volta + núcleo + reflexo de lente.
  const [hx, hy, hk] = at(head);
  light(ctx, glowSprite(hue + 10, 60, 50), hx, hy, (170 + 50 * breath) * hk, 0.12 + 0.06 * breath);
  light(ctx, glowSprite(hue + 10, 75), hx, hy, (44 + 22 * breath) * hk, 0.55);
  light(ctx, glowSprite(hue + 10, 92, 40), hx, hy, (11 + 4 * breath) * hk, 1);
  const sl = (90 + 50 * breath) * hk;
  ctx.globalAlpha = 0.55;
  ctx.drawImage(streakSprite(hue + 10), hx - sl, hy - 5 * hk, sl * 2, 10 * hk);
  const sp = (26 + 8 * breath) * hk;
  ctx.globalAlpha = 0.7;
  ctx.drawImage(spikeSprite(hue + 10), hx - sp, hy - sp, sp * 2, sp * 2);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  textShade(f, 0.4, 0.3);
}

// =====================================================================
/** Céu noturno + horizonte + mar de base (cache por tamanho e cor). */
function tideSky(w: number, h: number, hue: number, H: number) {
  const hu = step(hue, 10);
  return memo(`tsky|${Math.round(w)}|${Math.round(h)}|${hu}`, w, h, (g, cw, ch) => {
    const sk = g.createLinearGradient(0, 0, 0, H);
    sk.addColorStop(0, hsla(hu + 25, 50, 3, 1));
    sk.addColorStop(0.45, hsla(hu + 18, 45, 8, 1));
    sk.addColorStop(0.85, hsla(hu + 8, 38, 17, 1));
    sk.addColorStop(1, hsla(hu, 35, 27, 1));
    g.fillStyle = sk;
    g.fillRect(0, 0, cw, H + 1);
    // Estrelas só no céu, sumindo na névoa perto do horizonte.
    g.save();
    g.beginPath();
    g.rect(0, 0, cw, H * 0.9);
    g.clip();
    g.globalCompositeOperation = "lighter";
    g.drawImage(starField(cw, ch, hu, 11, 380), 0, 0);
    g.restore();
    const haze = g.createLinearGradient(0, H * 0.55, 0, H);
    haze.addColorStop(0, hsla(hu + 5, 35, 25, 0));
    haze.addColorStop(1, hsla(hu + 5, 35, 25, 0.85));
    g.fillStyle = haze;
    g.fillRect(0, H * 0.55, cw, H * 0.45);
    // Ilha distante bem apagada (perspectiva atmosférica).
    g.fillStyle = hsla(hu + 10, 30, 15, 0.9);
    g.beginPath();
    g.moveTo(0, H + 1);
    for (let x = 0; x <= cw * 0.42; x += 4) {
      const u = x / (cw * 0.42);
      const y = H - ch * 0.028 * Math.sin(u * Math.PI) ** 0.7 * (0.6 + 0.6 * fbm(x / 40, 3, 5, 4));
      g.lineTo(x, y);
    }
    g.lineTo(cw * 0.42, H + 1);
    g.fill();
    // Mar de base (por trás das ondas).
    const sea = g.createLinearGradient(0, H, 0, ch);
    sea.addColorStop(0, hsla(hu + 5, 38, 22, 1));
    sea.addColorStop(0.3, hsla(hu + 5, 42, 11, 1));
    sea.addColorStop(1, hsla(hu, 45, 4, 1));
    g.fillStyle = sea;
    g.fillRect(0, H, cw, ch - H);
  });
}

/** Lua com mares escuros, crateras e escurecimento na borda. */
function moonSprite(hue: number) {
  const hu = step(hue, 20);
  return memo(`moon|${hu}`, 128, 128, (g, w, h) =>
    pixels(g, w, h, (x, y, o) => {
      const dx = (x + 0.5 - 64) / 60;
      const dy = (y + 0.5 - 64) / 60;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > 1.02) return;
      const aa = clamp01((1 - d) * 60 + 0.5);
      const z = Math.sqrt(Math.max(0, 1 - d * d));
      const limb = 0.55 + 0.45 * Math.pow(z, 0.6);
      const maria = smooth(0.45, 0.7, fbm(x / 30 + 3, y / 30, 5, 3)) * 0.22;
      const crater = (fbm(x / 14, y / 14, 9, 2) - 0.5) * 0.06;
      const [r, gg, b] = rgb(hu + 30, 0.25, clamp01(0.86 * limb * (1 - maria) + crater));
      o[0] = r;
      o[1] = gg;
      o[2] = b;
      o[3] = 255 * aa;
    }),
  );
}

/** Brilho de reflexo na água: tracinho horizontal macio. */
function glintSprite(hue: number) {
  return memo(`glint|${step(hue, 10)}`, 64, 16, (g) => {
    g.scale(1, 0.25);
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, hsla(hue + 30, 60, 94, 1));
    gr.addColorStop(0.35, hsla(hue + 30, 70, 75, 0.45));
    gr.addColorStop(1, hsla(hue + 30, 70, 60, 0));
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
  });
}

const ROWS = 34;
const rowBase = new Float32Array(ROWS);
const rowAmp = new Float32Array(ROWS);
const rowK = new Float32Array(ROWS);
const rowPh = new Float32Array(ROWS);

/** Ansiedade — Maré: noite de lua, mar em perspectiva que sobe ao inspirar e vai ficando liso. */
export function tide(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  const H = h * 0.55; // horizonte
  const mx = w * 0.66;
  const my = h * 0.25;
  const calm = 1 - 0.75 * ease(progress);

  ctx.drawImage(tideSky(w, h, hue, H), 0, 0, w, h);

  // Estrelas mais fortes piscando.
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 26; i++) {
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(t * (0.3 + rand(i) * 0.7) + i));
    const y = (0.13 + rand(i + 200) * 0.7) * H;
    light(ctx, glowSprite(hue + 30, 85, 30), rand(i + 100) * w, y, 2 + rand(i + 300) * 3.5, tw * 0.7);
  }

  // Lua: coroa na névoa (respira) + disco texturizado.
  light(ctx, glowSprite(hue + 30, 70, 40), mx, my, 170 + 70 * breath, 0.22 + 0.2 * breath);
  light(ctx, glowSprite(hue + 25, 82, 30), mx, my, 58 + 8 * breath, 0.45);
  ctx.globalCompositeOperation = "source-over";
  const R = 21 + 3 * breath;
  ctx.drawImage(moonSprite(hue), mx - R, my - R, R * 2, R * 2);

  // Nuvens finas passando, iluminadas pela lua.
  const cm = cloudMask(2);
  const cl = tint(cm, `cloudT|${step(hue, 10)}`, hsla(hue + 20, 25, 72, 1));
  for (let k = 0; k < 2; k++) {
    const cw = w * (1.7 + k * 0.4);
    const off = (t * (4 + k * 5)) % cw;
    const y = h * (0.2 + k * 0.1);
    ctx.globalAlpha = 0.16 + 0.06 * k;
    ctx.drawImage(cl, -off, y, cw, h * 0.07);
    ctx.drawImage(cl, cw - off, y, cw, h * 0.07);
  }
  ctx.globalAlpha = 1;

  // Névoa sobre o horizonte.
  ctx.globalCompositeOperation = "lighter";
  const mist = ctx.createLinearGradient(0, H - h * 0.05, 0, H + h * 0.03);
  mist.addColorStop(0, hsla(hue + 15, 35, 50, 0));
  mist.addColorStop(0.65, hsla(hue + 15, 35, 50, 0.1 + 0.05 * breath));
  mist.addColorStop(1, hsla(hue + 15, 35, 50, 0));
  ctx.fillStyle = mist;
  ctx.fillRect(0, H - h * 0.05, w, h * 0.08);
  ctx.globalCompositeOperation = "source-over";

  // Ondas em perspectiva (de longe para perto). Ao inspirar, o mar "sobe" (mais perto = sobe mais).
  const swell = h * 0.075 * breath;
  for (let r = 0; r < ROWS; r++) {
    const q = (r + 1) / ROWS;
    const sc = Math.pow(q, 1.75);
    rowBase[r] = H + (h * 1.04 - H) * sc - swell * sc;
    rowAmp[r] = (h * 0.024 * sc * (0.55 + 0.55 * breath) * calm) + 0.4;
    rowK[r] = TAU / (w * (0.1 + 0.65 * sc));
    rowPh[r] = t * (0.45 + 0.35 * calm) * (r % 2 ? 1 : -0.7) + r * 1.7;
  }
  const waveY = (r: number, x: number) =>
    rowBase[r] - rowAmp[r] * (0.65 * Math.sin(x * rowK[r] + rowPh[r]) + 0.35 * Math.sin(x * rowK[r] * 2.3 - rowPh[r] * 1.4 + r));
  for (let r = 0; r < ROWS; r++) {
    const sc = Math.pow((r + 1) / ROWS, 1.75);
    const stepX = sc < 0.15 ? 24 : 12;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w + stepX; x += stepX) ctx.lineTo(x, waveY(r, x));
    ctx.lineTo(w, h);
    ctx.closePath();
    const top = rowBase[r] - rowAmp[r];
    const gap = Math.max(3, rowAmp[r] * 2.6);
    const g = ctx.createLinearGradient(0, top, 0, top + gap * 2);
    g.addColorStop(0, hsla(hue + 15, 32, lerp(34, 19, sc) + 4 * breath, 1)); // crista que pega a luz do céu
    g.addColorStop(0.35, hsla(hue + 8, 42, lerp(22, 9, sc), 1));
    g.addColorStop(1, hsla(hue, 48, lerp(15, 4, sc), 1)); // vale fundo
    ctx.fillStyle = g;
    ctx.fill();
  }

  // Caminho de luz da lua: coluna macia + brilhos cintilando nas cristas.
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = 0.16 + 0.1 * breath;
  ctx.drawImage(glowSprite(hue + 30, 70, 40), mx - w * 0.16, H - h * 0.02, w * 0.32, h * 0.36);
  ctx.globalAlpha = 1;
  const gl = glintSprite(hue);
  for (let r = 0; r < ROWS; r++) {
    const sc = Math.pow((r + 1) / ROWS, 1.75);
    const n = 2 + Math.floor(sc * 6);
    for (let k = 0; k < n; k++) {
      const sd = r * 13 + k;
      const spread = w * (0.02 + 0.26 * sc);
      const gx = mx + (rand(sd) - 0.5) * 2 * spread + Math.sin(t * 0.3 + sd) * spread * 0.25;
      const tw = Math.pow(Math.max(0, Math.sin(t * (1.2 + rand(sd + 1) * 2.4) + sd * 3)), 3);
      const gy = waveY(r, gx) + rowAmp[r] * 0.2;
      const center = 1 - Math.abs(gx - mx) / (spread * 1.4 + 1);
      const fade = 1 - 0.8 * smooth(0.7, 0.84, gy / h); // poupa a área do texto
      const a = tw * clamp01(center) * (0.5 + 0.5 * (1 - sc)) * (0.6 + 0.5 * breath) * fade;
      if (a < 0.02) continue;
      const gw = 4 + sc * 46 * (0.4 + rand(sd + 2));
      const gh = 1.5 + sc * 5;
      ctx.globalAlpha = Math.min(1, a);
      ctx.drawImage(gl, gx - gw / 2, gy - gh / 2, gw, gh);
    }
  }
  ctx.globalAlpha = 1;
  // Linha de luz no horizonte, bem embaixo da lua.
  ctx.globalAlpha = 0.5 + 0.3 * breath;
  ctx.drawImage(gl, mx - w * 0.08, H - 2, w * 0.16, 5);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  textShade(f, 0.35, 0.35);
}

// =====================================================================
/** Manhã enevoada: céu claro e frio, colinas distantes na névoa e água parada espelhada (cache). */
function featherBg(w: number, h: number, hue: number, Hz: number) {
  const hu = step(hue, 10);
  return memo(`fbg|${Math.round(w)}|${Math.round(h)}|${hu}`, w, h, (g, cw, ch) => {
    const top = newCanvas(cw, Hz);
    const t2 = top.getContext("2d")!;
    const sk = t2.createLinearGradient(0, 0, 0, Hz);
    sk.addColorStop(0, hsla(hu + 10, 22, 8, 1));
    sk.addColorStop(0.45, hsla(hu + 5, 18, 17, 1));
    sk.addColorStop(1, hsla(hu, 16, 33, 1));
    t2.fillStyle = sk;
    t2.fillRect(0, 0, cw, Hz);
    // Colinas bem distantes: quase da cor do céu (perspectiva atmosférica).
    const layers: [number, number, number][] = [
      [0.07, 28, 51], // altura, luminosidade, semente
      [0.045, 22, 52],
    ];
    layers.forEach(([amp, l, seed], li) => {
      t2.fillStyle = hsla(hu + 5, 16, l, 1);
      t2.beginPath();
      t2.moveTo(0, Hz);
      for (let x = 0; x <= cw + 4; x += 3) {
        const u = x / cw;
        const n = fbm(u * (1.6 + li), 0.5, seed, 5);
        const y = Hz - ch * amp * (0.3 + 0.7 * n) * (0.6 + 0.4 * Math.sin(u * Math.PI * (1.2 + li) + li * 2));
        t2.lineTo(x, y);
      }
      t2.lineTo(cw, Hz);
      t2.fill();
      const fog = t2.createLinearGradient(0, Hz - ch * amp, 0, Hz);
      fog.addColorStop(0, hsla(hu, 16, 34, 0));
      fog.addColorStop(1, hsla(hu, 16, 34, 0.85));
      t2.fillStyle = fog;
      t2.fillRect(0, Hz - ch * amp, cw, ch * amp);
    });
    g.drawImage(top, 0, 0);
    // Água: espelho do céu, escurecendo para perto.
    g.fillStyle = hsla(hu, 18, 26, 1);
    g.fillRect(0, Hz, cw, ch - Hz);
    g.save();
    g.translate(0, Hz * 2);
    g.scale(1, -1);
    g.globalAlpha = 0.75;
    g.drawImage(top, 0, 0);
    g.restore();
    const water = g.createLinearGradient(0, Hz, 0, ch);
    water.addColorStop(0, hsla(hu, 16, 32, 0.25));
    water.addColorStop(0.3, hsla(hu + 5, 20, 16, 0.85));
    water.addColorStop(1, hsla(hu + 10, 24, 5, 1));
    g.fillStyle = water;
    g.fillRect(0, Hz, cw, ch - Hz);
    // Linhas de luz bem leves na água parada.
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < 22; i++) {
      const y = Hz + Math.pow(rand(i + 7), 1.8) * (ch - Hz) * 0.6;
      const lw = (0.1 + rand(i + 8) * 0.4) * cw * (0.4 + (y - Hz) / (ch - Hz));
      const x = rand(i + 9) * cw;
      const lg = g.createLinearGradient(x - lw / 2, 0, x + lw / 2, 0);
      lg.addColorStop(0, hsla(hu, 20, 70, 0));
      lg.addColorStop(0.5, hsla(hu, 20, 70, 0.05));
      lg.addColorStop(1, hsla(hu, 20, 70, 0));
      g.fillStyle = lg;
      g.fillRect(x - lw / 2, y, lw, 1);
    }
  });
}

/** Pena macia desenhada fio a fio (haste, barbas com falhas, penugem na base). Ponta para cima. */
function featherSprite(hue: number) {
  const hu = step(hue, 20);
  return memo(`feather|${hu}`, 128, 400, (g, W, Hh) => {
    const x0 = W / 2;
    const yTip = 12;
    const yBase = Hh - 14;
    const len = yBase - yTip;
    // Haste levemente curva.
    const shaft = (k: number) => x0 + Math.sin(k * Math.PI) * 6 - k * 3; // k: 0 = base, 1 = ponta
    const ys = (k: number) => yBase - k * len;
    // Largura de cada lado ao longo do comprimento (lado esquerdo mais estreito).
    const width = (k: number, side: number) => {
      const shape = Math.pow(Math.sin(Math.min(1, k * 1.05) * Math.PI * 0.92 + 0.12), 0.8) * (1 - Math.pow(k, 6));
      return (side < 0 ? 34 : 46) * shape;
    };
    g.lineCap = "round";
    for (const side of [-1, 1]) {
      const n = 230;
      for (let i = 0; i < n; i++) {
        const k = 0.08 + (i / n) * 0.9;
        const sd = i * 2 + (side > 0 ? 1000 : 0);
        // Falhas na pena: grupos de barbas que se separam.
        const split = Math.sin(k * 23 + side) > 0.86 ? 0.65 : 1;
        const wl = width(k, side) * (0.88 + rand(sd) * 0.18) * split;
        const sx = shaft(k);
        const sy = ys(k);
        const ang = 0.95 - k * 0.25; // barbas inclinadas para a ponta
        const ex = sx + side * Math.sin(ang) * wl;
        const ey = sy - Math.cos(ang) * wl * 0.9 - wl * 0.15;
        const light = side > 0 ? 88 : 76; // luz vem de cima, à direita
        const gr = g.createLinearGradient(sx, sy, ex, ey);
        gr.addColorStop(0, hsla(hu, 14, light - 6, 0.7));
        gr.addColorStop(0.7, hsla(hu, 18, light, 0.5));
        gr.addColorStop(1, hsla(hu, 20, light + 4, 0));
        g.strokeStyle = gr;
        g.lineWidth = 1.7;
        g.beginPath();
        g.moveTo(sx, sy);
        g.quadraticCurveTo(sx + side * wl * 0.55, sy - wl * 0.1, ex, ey);
        g.stroke();
      }
      // Penugem solta na base: fios longos, finos e ondulados.
      for (let i = 0; i < 46; i++) {
        const k = (i / 46) * 0.16;
        const sd = i * 5 + (side > 0 ? 3000 : 2000);
        const sx = shaft(k);
        const sy = ys(k);
        const wl = 26 + rand(sd) * 26;
        const ang = 0.6 + rand(sd + 1) * 0.9;
        g.strokeStyle = hsla(hu, 12, 86, 0.25 + rand(sd + 2) * 0.15);
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(sx, sy);
        g.bezierCurveTo(
          sx + side * wl * 0.4, sy - wl * 0.1 + (rand(sd + 3) - 0.5) * 16,
          sx + side * wl * 0.7, sy + (rand(sd + 4) - 0.5) * 20,
          sx + side * Math.sin(ang) * wl, sy - Math.cos(ang) * wl * 0.5 + 8,
        );
        g.stroke();
      }
    }
    // Haste: clara em cima, afinando na ponta.
    for (let i = 0; i < 40; i++) {
      const k0 = i / 40;
      const k1 = (i + 1) / 40;
      g.strokeStyle = hsla(hu, 10, 90 - k0 * 10, 0.85);
      g.lineWidth = 4 * (1 - k0 * 0.75);
      g.beginPath();
      g.moveTo(shaft(k0), ys(k0));
      g.lineTo(shaft(k1), ys(k1));
      g.stroke();
    }
    // Cálamo (ponta oca da base).
    g.strokeStyle = hsla(hu, 10, 82, 0.9);
    g.lineWidth = 2.4;
    g.beginPath();
    g.moveTo(shaft(0), ys(0));
    g.lineTo(shaft(0) + 1, yBase + 12);
    g.stroke();
  });
}

/** Pânico — Pena: uma pena desce devagar, balançando, até pousar na água parada. */
export function anchor(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress, total } = f;
  const cx = w / 2;
  const m = Math.min(w, h * 0.8);
  const Hz = h * 0.5; // horizonte
  const yLand = h * 0.66; // onde a pena pousa na água

  ctx.drawImage(featherBg(w, h, hue, Hz), 0, 0, w, h);

  // Luz suave vinda de cima (feixe largo e inclinado), sem clarear o topo onde fica o texto.
  ctx.globalCompositeOperation = "lighter";
  ctx.save();
  ctx.translate(w * 0.62, h * 0.08);
  ctx.rotate(0.22);
  const beam = ctx.createLinearGradient(0, 0, 0, h * 0.6);
  beam.addColorStop(0, hsla(hue, 25, 70, 0));
  beam.addColorStop(0.35, hsla(hue, 25, 70, 0.05 + 0.02 * breath));
  beam.addColorStop(1, hsla(hue, 25, 70, 0));
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(-w * 0.12, 0);
  ctx.lineTo(w * 0.12, 0);
  ctx.lineTo(w * 0.32, h * 0.6);
  ctx.lineTo(-w * 0.32, h * 0.6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Brilho difuso no horizonte e névoa baixa passando bem devagar.
  ctx.globalAlpha = 0.12;
  ctx.drawImage(glowSprite(hue, 60, 20), cx - w * 0.8, Hz - h * 0.1, w * 1.6, h * 0.2);
  const fogT = tint(cloudMask(5), `ffog|${step(hue, 10)}`, hsla(hue, 15, 70, 1));
  for (let k = 0; k < 2; k++) {
    const fw = w * (2 + k * 0.5);
    const fo = (t * (2 + k * 1.5)) % fw;
    const fy = Hz - h * (0.03 - k * 0.035);
    ctx.globalAlpha = 0.13 - k * 0.03;
    ctx.drawImage(fogT, -fo, fy, fw, h * 0.06);
    ctx.drawImage(fogT, fw - fo, fy, fw, h * 0.06);
  }
  ctx.globalAlpha = 1;

  // Partículas no ar, fora de foco, quase paradas (profundidade).
  for (let i = 0; i < 10; i++) {
    const depth = rand(i + 700);
    const x = (rand(i + 710) * w + Math.sin(t * 0.03 + i) * 20 + t * 1.5 * (0.3 + depth)) % (w + 40) - 20;
    const y = h * (0.15 + rand(i + 720) * 0.45) + Math.sin(t * 0.05 + i * 2) * 12 - t * 0.4 * depth % (h * 0.1);
    const r = 3 + depth * depth * 22;
    light(ctx, glowSprite(hue, 55, 20), x, y, r, (0.05 + 0.1 * (1 - depth)) * (0.7 + 0.3 * breath));
  }
  ctx.globalCompositeOperation = "source-over";

  // Movimento: desce com a sessão (um pouco a cada expiração), flutua ao inspirar, pousa no fim.
  const landK = smooth(0.8, 0.88, progress); // 0 = no ar, 1 = pousada
  const air = 1 - landK;
  const fall = Math.min(1, progress / 0.86);
  const phase = t * 0.42;
  const sway = Math.sin(phase);
  const baseY = lerp(h * 0.2, yLand, fall * (2 - fall) * 0.55 + fall * 0.45);
  const fy = baseY - breath * h * 0.025 * air - (1 - Math.cos(2 * phase)) * h * 0.006 * air;
  const fx = cx + sway * w * 0.17 * air + Math.sin(t * 0.11) * w * 0.03 * air;
  // Inclinação de folha caindo: acompanha o balanço; pousada, fica deitada.
  const ang = Math.PI / 2 + 0.3 * air + 0.1 + Math.cos(phase) * 0.38 * air;
  const roll = lerp(0.72 + 0.28 * Math.abs(Math.cos(t * 0.23)), 0.45, landK); // gira devagar (3D)
  const L = m * 0.5; // comprimento da pena na tela
  const sprite = featherSprite(hue);
  const Wd = (L * 128) / 400;

  // Ondas largas e fracas depois do pouso (só onde a pena tocou, nunca no centro da tela).
  const tLand = 0.84 * Math.max(1, total);
  if (t > tLand) {
    ctx.lineWidth = 1;
    for (let k = 0; k < 3; k++) {
      const age = ((t - tLand) / 16 - k / 3) % 1;
      if (t - tLand < (k * 16) / 3 || age < 0) continue;
      const rx = L * 0.5 + age * w * 0.75;
      const ry = rx * 0.1;
      const a = Math.pow(1 - age, 2) * 0.16 * smooth(0, 0.08, age);
      ctx.strokeStyle = `rgba(0,0,0,${a})`;
      ctx.beginPath();
      ctx.ellipse(fx, yLand + 1.2, rx, ry, 0, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = hsla(hue, 20, 80, a);
      ctx.beginPath();
      ctx.ellipse(fx, yLand, rx, ry, 0, 0, TAU);
      ctx.stroke();
    }
  }

  // Reflexo da pena na água (mais fraco quanto mais alta ela está).
  const height = yLand - fy;
  const ra = 0.3 * (1 - smooth(0, h * 0.35, height));
  if (ra > 0.01) {
    ctx.save();
    ctx.translate(fx, yLand + height);
    ctx.scale(1, -roll);
    ctx.rotate(ang);
    ctx.globalAlpha = ra;
    ctx.drawImage(sprite, -Wd / 2, -L / 2, Wd, L);
    ctx.restore();
    ctx.globalAlpha = 1;
  }
  // Sombra suave na água quando está perto de pousar.
  const shA = 0.35 * (1 - smooth(0, h * 0.18, height));
  if (shA > 0.01) {
    ctx.save();
    ctx.translate(fx, yLand + 2);
    ctx.scale(1, 0.12);
    const sg = ctx.createRadialGradient(0, 0, 0, 0, 0, L * 0.55);
    sg.addColorStop(0, `rgba(0,0,0,${shA})`);
    sg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = sg;
    ctx.fillRect(-L * 0.6, -L * 0.6, L * 1.2, L * 1.2);
    ctx.restore();
  }

  // A pena: halo de luz suave por trás + o desenho fio a fio.
  ctx.globalCompositeOperation = "lighter";
  light(ctx, glowSprite(hue, 60, 20), fx, fy, L * 0.55, 0.06 + 0.05 * breath);
  ctx.globalCompositeOperation = "source-over";
  ctx.save();
  ctx.translate(fx, fy);
  ctx.scale(1, roll);
  ctx.rotate(ang);
  ctx.drawImage(sprite, -Wd / 2, -L / 2, Wd, L);
  ctx.restore();

  textShade(f, 0.3, 0.3);
}

// =====================================================================
/** Espaço profundo com Via Láctea e milhares de estrelas (cache). */
function spaceBg(w: number, h: number, hue: number) {
  const hu = step(hue, 10);
  return memo(`space|${Math.round(w)}|${Math.round(h)}|${hu}`, w, h, (g, cw, ch) => {
    const bg = g.createRadialGradient(cw / 2, ch * 0.42, 0, cw / 2, ch * 0.42, Math.max(cw, ch) * 0.8);
    bg.addColorStop(0, hsla(hu + 10, 45, 8, 1));
    bg.addColorStop(0.6, hsla(hu + 30, 40, 3, 1));
    bg.addColorStop(1, hsla(hu + 40, 30, 1.5, 1));
    g.fillStyle = bg;
    g.fillRect(0, 0, cw, ch);
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = 0.75;
    g.drawImage(nebula(hu, 11, true), 0, 0, cw, ch);
    g.globalAlpha = 0.6;
    g.drawImage(starField(cw, ch, hu, 5, 600), 0, 0);
  });
}

/** Sobrecarga — Constelação: estrelas bagunçadas que se organizam em órbitas 3D ao redor de um sol. */
export function constellation(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  const cx = w / 2;
  const cy = h * 0.42;
  ctx.drawImage(spaceBg(w, h, hue), 0, 0, w, h);
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = 0.08 + 0.14 * breath;
  ctx.drawImage(nebula(hue, 11, true), 0, 0, w, h);
  ctx.globalAlpha = 1;

  const m = Math.min(w, h * 0.85);
  const order = ease(progress * 1.4);
  const n = 72;
  const xs = new Float32Array(n);
  const ys = new Float32Array(n);
  const ks = new Float32Array(n);
  const tilts = [1.05, 1.12, 0.98, 1.18];
  for (let i = 0; i < n; i++) {
    const ring = i % 4;
    const r = m * (0.08 + ring * 0.095) * (0.55 + 0.6 * breath) + Math.sin(t * 0.9 + i) * 4;
    const a = rand(i) * TAU + t * (0.035 + ring * 0.015) * (ring % 2 ? 1 : -1);
    const tl = tilts[ring];
    const oz = Math.sin(a) * r * Math.sin(tl);
    const kz = 1 / (1 - oz / (m * 1.3)); // frente (oz>0) maior
    const ox = cx + Math.cos(a) * r * kz;
    const oy = cy + Math.sin(a) * r * Math.cos(tl) * kz;
    const sx = rand(i + 400) * w + Math.sin(t * 0.7 + i * 2) * 30;
    const sy = rand(i + 500) * h * 0.85 + Math.cos(t * 0.6 + i) * 30;
    const sk = 0.55 + rand(i + 600) * 0.9;
    xs[i] = lerp(sx, ox, order);
    ys[i] = lerp(sy, oy, order);
    ks[i] = lerp(sk, kz, order);
  }

  // Órbitas-guia aparecendo conforme a ordem chega.
  if (order > 0.02) {
    ctx.lineWidth = 0.8;
    for (let ring = 0; ring < 4; ring++) {
      const r = m * (0.08 + ring * 0.095) * (0.55 + 0.6 * breath);
      ctx.strokeStyle = hsla(hue + ring * 15, 60, 70, 0.07 * order);
      ctx.beginPath();
      ctx.ellipse(cx, cy, r, r * Math.cos(tilts[ring]), 0, 0, TAU);
      ctx.stroke();
    }
  }

  // Linhas entre estrelas próximas (agrupadas por intensidade: poucos traços).
  const maxD = m * (0.1 + 0.06 * order);
  const paths = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dx = xs[i] - xs[j];
      const dy = ys[i] - ys[j];
      const d2 = dx * dx + dy * dy;
      if (d2 < maxD * maxD) {
        const b = Math.min(3, Math.floor((1 - Math.sqrt(d2) / maxD) * 4));
        paths[b].moveTo(xs[i], ys[i]);
        paths[b].lineTo(xs[j], ys[j]);
      }
    }
  }
  for (let b = 0; b < 4; b++) {
    ctx.lineWidth = 0.7 + b * 0.15;
    ctx.strokeStyle = hsla(hue + 15, 70, 75, 0.06 + b * 0.07);
    ctx.stroke(paths[b]);
  }

  // Estrelas: as grandes com raios de difração; brilho e tamanho conforme a profundidade.
  for (let i = 0; i < n; i++) {
    const k = ks[i];
    const tw = 0.5 + 0.5 * Math.abs(Math.sin(t * 1.1 + i * 1.7));
    const temp = i % 5 === 0 ? 35 : i % 3 === 0 ? -25 : 0; // estrelas mais quentes/frias
    const big = i % 9 === 0;
    light(ctx, glowSprite(hue + temp + (i % 4) * 10, 70), xs[i], ys[i], (big ? 20 : 10) * k, tw * 0.6 * k);
    light(ctx, glowSprite(hue + temp, 94, 30), xs[i], ys[i], (big ? 4.5 : 2.8) * k, 1);
    if (big) {
      const sp = (18 + 6 * breath) * k;
      ctx.globalAlpha = 0.65 * tw;
      ctx.drawImage(spikeSprite(hue + temp), xs[i] - sp, ys[i] - sp, sp * 2, sp * 2);
      ctx.globalAlpha = 1;
    }
  }

  // Sol central que surge com a ordem e respira.
  if (order > 0.01) {
    light(ctx, glowSprite(hue + 20, 60, 50), cx, cy, (150 + 70 * breath) * order, 0.12);
    light(ctx, glowSprite(hue + 20, 75), cx, cy, (40 + 20 * breath) * order, 0.45 * order);
    light(ctx, glowSprite(hue + 20, 95, 30), cx, cy, (9 + 4 * breath) * order, order);
    const sl = (110 + 50 * breath) * order;
    ctx.globalAlpha = 0.4 * order;
    ctx.drawImage(streakSprite(hue + 20), cx - sl, cy - 4, sl * 2, 8);
    ctx.globalAlpha = 1;
  }
  ctx.globalCompositeOperation = "source-over";
  textShade(f, 0.35, 0.3);
}

// =====================================================================
// Irritação — Fogueira: fogo de verdade numa clareira à noite. O fogo é sempre quente (laranja);
// a cor escolhida só tinge a noite (céu, mata, lua, fumaça). Tudo que é parado fica em cache.

/** Fumaça que se repete na vertical (máscara branca). */
function smokeMask() {
  return memo("smoke", 128, 256, (g, w, h) =>
    pixels(g, w, h, (x, y, o) => {
      const u = (x / w) * 3;
      const v = (y / h) * 6;
      const warp = fbm(u, v, 71, 3, 6) * 1.5;
      const n = fbm(u + warp, v, 72, 5, 6);
      const side = Math.sin((x / w) * Math.PI);
      o[0] = o[1] = o[2] = 255;
      o[3] = 255 * smooth(0.45, 0.8, n) * side * side;
    }),
  );
}

/** Ruído de células (Worley): [distância até a borda da célula, número da célula 0..1]. */
function worley(x: number, y: number, s: number): [number, number] {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let f1 = 9;
  let f2 = 9;
  let id = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const gx = xi + i;
      const gy = yi + j;
      const d = Math.hypot(gx + hash(gx, gy, s) - x, gy + hash(gx, gy, s + 1) - y);
      if (d < f1) {
        f2 = f1;
        f1 = d;
        id = hash(gx, gy, s + 2);
      } else if (d < f2) f2 = d;
    }
  }
  return [f2 - f1, id];
}

/** Como `pixels`, mas gera três imagens de uma vez (corpo, luz do fogo, brasa). */
function pixels3(w: number, h: number, fn: (x: number, y: number, a: number[], b: number[], c: number[]) => void) {
  const cs = [newCanvas(w, h), newCanvas(w, h), newCanvas(w, h)];
  const imgs = cs.map((c) => c.getContext("2d")!.createImageData(w, h));
  const os = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (const o of os) o[0] = o[1] = o[2] = o[3] = 0;
      fn(x, y, os[0], os[1], os[2]);
      const i = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) {
        const d = imgs[k].data;
        const o = os[k];
        d[i] = o[0];
        d[i + 1] = o[1];
        d[i + 2] = o[2];
        d[i + 3] = o[3];
      }
    }
  }
  cs.forEach((c, k) => c.getContext("2d")!.putImageData(imgs[k], 0, 0));
  return cs;
}

/** Cor do fogo pela temperatura: 0 = vermelho escuro, 0.5 = laranja, 1 = amarelo quase branco. */
function fireRGB(T: number, o: number[], a: number) {
  const k = clamp01(T);
  if (k < 0.35) {
    const s = k / 0.35;
    o[0] = 120 + 135 * s;
    o[1] = 16 + 58 * s;
    o[2] = 4 + 8 * s;
  } else if (k < 0.7) {
    const s = (k - 0.35) / 0.35;
    o[0] = 255;
    o[1] = 74 + 96 * s;
    o[2] = 12 + 26 * s;
  } else {
    const s = (k - 0.7) / 0.3;
    o[0] = 255;
    o[1] = 170 + 72 * s;
    o[2] = 38 + 140 * s;
  }
  o[3] = 255 * clamp01(a);
}

/** Desenha um cache já no tamanho da tela pixel a pixel (sem reescalar: bem mais rápido no celular). */
function blit(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement, x: number, y: number, w: number, h: number) {
  const T = ctx.getTransform();
  if (T.b === 0 && T.c === 0 && Math.abs(img.width - w * T.a) < 1.01 && Math.abs(img.height - h * T.d) < 1.01) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(img, Math.round(x * T.a + T.e), Math.round(y * T.d + T.f));
    ctx.setTransform(T);
  } else ctx.drawImage(img, x, y, w, h);
}

/** Medidas da cena (tudo relativo a `m`). */
function fireGeo(w: number, h: number) {
  const m = Math.min(w * 0.95, h * 0.52);
  const cx = w / 2;
  const fy = h * 0.62; // centro da fogueira no chão
  // Recortes justos: camadas de trás (b) e da frente (f) da fogueira.
  return { m, cx, fy, hy: h * 0.47, rx0: cx - m * 0.46, rw: m * 0.92, by0: fy - m * 0.18, bh: m * 0.27, fy0: fy - m * 0.13, fh: m * 0.3 };
}

// Toras: [x0, y0 (ponta de fora), x1, y1 (ponta no fogo), grossura] em unidades de m, a partir do centro.
const LOGS_BACK: [number, number, number, number, number][] = [
  [-0.31, -0.03, 0.0, -0.105, 0.062],
  [0.32, -0.028, 0.005, -0.112, 0.058],
];
const LOGS_FRONT: [number, number, number, number, number][] = [
  [-0.29, 0.076, 0.035, -0.068, 0.066],
  [0.27, 0.086, -0.03, -0.062, 0.062],
];

/** Pedras do círculo: posição, tamanho e se ficam na frente do fogo. */
function stoneList() {
  const out: { x: number; y: number; s: number; a: number; front: boolean; i: number }[] = [];
  const N = 15;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU + (rand(i + 1200) - 0.5) * 0.25;
    const sn = Math.sin(a);
    out.push({
      x: Math.cos(a) * 0.33,
      y: 0.014 + sn * 0.088,
      s: 0.078 * (0.8 + 0.45 * rand(i + 1210)) * (1 + 0.16 * sn),
      a,
      front: sn > 0.12,
      i,
    });
  }
  return out.sort((p, q) => p.y - q.y);
}

/** Pedra: corpo (luz da lua), luz quente do lado do fogo. */
function stoneMaps(seed: number, a: number) {
  let lx = -Math.cos(a);
  let ly = -0.55;
  let lz = -Math.sin(a);
  const ln = Math.hypot(lx, ly, lz);
  lx /= ln;
  ly /= ln;
  lz /= ln;
  return pixels3(64, 48, (x, y, base, lit) => {
    const px = (x + 0.5 - 32) / 29;
    const py = (y + 0.5 - 28) / 19;
    const th = Math.atan2(py, px);
    const edge = 0.78 + 0.22 * fbm(Math.cos(th) * 1.4 + seed, Math.sin(th) * 1.4, seed, 3);
    const flat = py > 0.5 ? (py - 0.5) * 3 : 0; // apoiada no chão: base achatada
    const r = Math.hypot(px, py) / edge + flat;
    if (r >= 1) return;
    const aa = clamp01((1 - r) * 12);
    let nx = px / edge + (fbm(x / 5, y / 5, seed + 3, 3) - 0.5) * 0.7;
    let ny = py / edge + (fbm(x / 5, y / 5, seed + 4, 3) - 0.5) * 0.7;
    const q = nx * nx + ny * ny;
    let nz = Math.sqrt(Math.max(0.04, 1 - Math.min(0.96, q)));
    const nl = Math.hypot(nx, ny, nz);
    nx /= nl;
    ny /= nl;
    nz /= nl;
    const alb = (0.42 + 0.4 * fbm(x / 7, y / 7, seed + 1, 3) + (hash(x, y, seed) > 0.9 ? 0.12 : 0)) * (1 - 0.55 * smooth(0.25, 0.8, py));
    const amb = 0.07 + 0.13 * clamp01(-ny) + 0.05 * nz;
    const tone = 0.95 + 0.1 * fbm(x / 12, y / 12, seed + 6, 2);
    base[0] = 230 * alb * amb * tone;
    base[1] = 226 * alb * amb;
    base[2] = 222 * alb * amb / tone;
    base[3] = 255 * aa;
    const dif = Math.max(0, nx * lx + ny * ly + nz * lz);
    lit[0] = 255;
    lit[1] = 138;
    lit[2] = 62;
    lit[3] = 255 * aa * clamp01(Math.pow(dif, 1.3) * alb * 1.25);
  });
}

/** Tora: casca, carvão rachado (couro de jacaré), luz do fogo e rachaduras em brasa. Ponta do fogo à direita. */
function logMaps(seed: number, back: boolean) {
  const W = 224;
  const H = 40;
  return pixels3(W, H, (x, y, base, lit, glow) => {
    const u = (x + 0.5) / W;
    const v = (y + 0.5 - H / 2) / (H * 0.42);
    const taper = 1 - 0.55 * smooth(0.82, 1, u) * (0.6 + 0.4 * fbm(u * 10, v * 2, seed + 9, 2));
    const edge = (1 - 0.07 * fbm(u * 18, 0.5, seed, 3)) * taper;
    const av = Math.abs(v);
    if (av >= edge || u > 0.995) return;
    const aa = clamp01((edge - av) * H * 0.42) * clamp01((0.995 - u) * W * 0.5);
    const vn = v / edge;
    const shade = Math.sqrt(1 - vn * vn);
    const burn = smooth(0.5, 1, u);
    const char = smooth(0.22, 0.68, u + (fbm(u * 5, vn * 2 + 3, seed + 3, 3) - 0.5) * 0.45);
    const ridge = 1 - Math.abs(2 * fbm(u * 5, vn * 6, seed + 1, 4) - 1);
    const bark = 0.35 + 0.75 * ridge * ridge;
    const [e, id] = worley(x / 7, Math.asin(Math.max(-1, Math.min(1, vn))) * 2.6 + seed * 3, seed + 5);
    const crack = 1 - smooth(0.02, 0.11, e);
    const patch = smooth(0.38, 0.68, fbm(x / 16, y / 9, seed + 8, 3));
    const ash = smooth(0.55, 0.78, fbm(x / 9, y / 7, seed + 4, 3)) * char;
    const cc = 0.7 + 0.6 * id;
    let r = lerp(82 * bark, 28 * cc, char);
    let g = lerp(58 * bark, 24 * cc, char);
    let b = lerp(40 * bark, 22 * cc, char);
    r = lerp(r, 96, ash * 0.5);
    g = lerp(g, 92, ash * 0.5);
    b = lerp(b, 88, ash * 0.5);
    const dark = 1 - 0.85 * crack * char;
    const alb = ((r + g + b) / 3 / 90) * dark;
    const amb = (0.2 + 0.8 * shade) * (0.55 + 0.45 * clamp01(-vn)) * 0.5;
    base[0] = r * amb * dark;
    base[1] = g * amb * dark;
    base[2] = b * amb * dark;
    base[3] = 255 * aa;
    // Luz das chamas: toras de trás recebem de frente; as da frente só nas bordas (fogo atrás delas).
    const side = back
      ? (0.35 + 0.65 * shade) * (0.3 + 0.7 * u)
      : (smooth(0.35, 0.95, -vn) * 0.85 + smooth(0.4, 1, vn) * 0.5 * u) * (0.35 + 0.65 * u) * (1 - 0.65 * smooth(0.78, 1, u));
    lit[0] = 255;
    lit[1] = 140;
    lit[2] = 68;
    lit[3] = 255 * aa * clamp01(side * alb * 1.1);
    // Brasa: rachaduras do carvão, ponta queimando e a parte de baixo perto do fogo.
    const gv = clamp01(
      char * crack * burn * (0.25 + 0.75 * id) * (0.25 + 0.95 * patch) +
        smooth(0.9, 1, u) * (0.2 + 0.35 * patch) +
        (back ? 0.12 : 0.4) * smooth(0.3, 1, vn) * burn * (0.4 + 0.6 * patch),
    );
    if (gv > 0.01) fireRGB(0.12 + 0.5 * gv, glow, gv * aa);
  });
}

/** Ponta cortada da tora (anéis da madeira). */
function capSprite() {
  const c = newCanvas(32, 32);
  pixels(c.getContext("2d")!, 32, 32, (x, y, o) => {
    const dx = (x + 0.5 - 16) / 15;
    const dy = (y + 0.5 - 16) / 15;
    const r = Math.hypot(dx, dy) * (0.92 + 0.08 * fbm(Math.atan2(dy, dx) * 2, 0, 5, 2));
    if (r >= 1) return;
    const ring = 0.75 + 0.25 * Math.sin(r * 26 + fbm(x / 5, y / 5, 7, 2) * 3);
    const barkE = smooth(0.8, 0.9, r);
    const l = lerp(0.55 * ring * (1 - 0.4 * r), 0.25, barkE) * 0.45;
    o[0] = 150 * l;
    o[1] = 112 * l;
    o[2] = 80 * l;
    o[3] = 255 * clamp01((1 - r) * 15);
  });
  return c;
}

/** Leito de brasas: pedaços de carvão (corpo) e duas versões do brilho para cintilar. */
function coalMaps() {
  const W = 192;
  const H = 56;
  return pixels3(W, H, (x, y, base, ga, gb) => {
    const px = (x + 0.5 - W / 2) / (W * 0.48);
    const py = (y + 0.5 - H * 0.55) / (H * 0.42);
    const th = Math.atan2(py, px);
    const edge = 0.82 + 0.18 * fbm(Math.cos(th) * 2 + 3, Math.sin(th) * 2, 601, 3);
    const r = Math.hypot(px, py) / edge;
    if (r >= 1) return;
    const soft = 1 - smooth(0.6, 1, r);
    const mound = 1 - r * r;
    const [e, id] = worley(x / 8.5, y / 5.5, 611);
    const gap = 1 - smooth(0.03, 0.28, e);
    const ash = smooth(0.58, 0.8, fbm(x / 7, y / 5, 615, 3));
    const l = (0.06 + 0.1 * smooth(0, 0.6, e) * (0.6 + 0.8 * id)) * (1 - gap * 0.7);
    base[0] = 255 * lerp(l, 0.32, ash * 0.6);
    base[1] = 236 * lerp(l, 0.31, ash * 0.6);
    base[2] = 220 * lerp(l, 0.3, ash * 0.6);
    base[3] = 255 * soft;
    const surfA = smooth(0.55, 0.85, fbm(x / 6, y / 4, 612, 3)) * (0.3 + 0.7 * hash(Math.floor(id * 1e4), 1, 616));
    const surfB = smooth(0.55, 0.85, fbm(x / 6 + 9, y / 4, 613, 3)) * (0.3 + 0.7 * hash(Math.floor(id * 1e4), 2, 616));
    const pa = smooth(0.35, 0.7, fbm(x / 18, y / 9, 617, 3));
    const pb = smooth(0.35, 0.7, fbm(x / 18 + 4, y / 9, 618, 3));
    const hot = (0.3 + 0.7 * mound) * (1 - ash * 0.85);
    const ka = clamp01((gap * (0.3 + 0.7 * id) * (0.2 + 0.9 * pa) + surfA * 0.45 * pa) * hot);
    const kb = clamp01((gap * (0.3 + 0.7 * (1 - id)) * (0.2 + 0.9 * pb) + surfB * 0.45 * pb) * hot);
    if (ka > 0.01) fireRGB(0.1 + 0.6 * ka * (0.6 + 0.4 * mound), ga, ka * soft);
    if (kb > 0.01) fireRGB(0.1 + 0.6 * kb * (0.6 + 0.4 * mound), gb, kb * soft);
  });
}

/** Língua de fogo: corpo de gota com bordas rasgadas, núcleo amarelo, bordas vermelhas. */
let flameSprites: HTMLCanvasElement[] | null = null;
function flameTongues() {
  if (flameSprites) return flameSprites;
  flameSprites = [0, 1, 2, 3, 4, 5].map((k) => {
    const wisp = k >= 4; // pedaço solto: fino, pontudo nas duas pontas e mais vermelho
    const c = newCanvas(64, 160);
    pixels(c.getContext("2d")!, 64, 160, (x, y, o) => {
      const u = ((x + 0.5) / 64) * 2 - 1;
      const v = 1 - (y + 0.5) / 160;
      const prof = wisp
        ? Math.pow(Math.sin(Math.PI * Math.pow(v, 0.8)), 1.2) * 0.75
        : Math.sqrt(smooth(0, 0.2, v)) * Math.pow(1 - v, 0.85) * 0.9;
      const off = (fbm(v * 2.2, k * 3.7, 401 + k, 3) - 0.5) * 1.2 * v;
      const q = Math.abs(u - off) / Math.max(0.001, prof);
      if (q >= 1) return;
      const tear = smooth(0.3, 0.62, fbm(u * 2.4 + off, v * 3.6 - k, 420 + k, 3) + (1 - v) * 0.5);
      const streak = 0.6 + 0.55 * fbm(u * 4.5, v * 1.4 + k * 2, 430 + k, 3);
      const a = (1 - smooth(wisp ? 0.05 : 0.4, 1, q)) * tear * (1 - smooth(0.7, 1, v));
      if (a <= 0.004) return;
      const T = Math.pow(1 - q, 0.7) * (wisp ? 0.75 - 0.35 * v : 1 - v * 0.9) * streak * 1.15;
      fireRGB(T, o, a * (0.3 + 0.7 * clamp01(T * 1.2)));
    });
    return c;
  });
  return flameSprites;
}

/** Pinheiro em silhueta (camadas de galhos), como caminho. */
function spruce(g: CanvasRenderingContext2D, x: number, by: number, ht: number, wd: number, seed: number) {
  const tiers = 7 + Math.floor(rand(seed) * 5);
  const n = tiers * 4;
  const trunk = wd * 0.05;
  const low = ht * 0.06;
  g.moveTo(x - trunk, by);
  g.lineTo(x - trunk, by - low);
  for (const side of [-1, 1]) {
    for (let j = 0; j <= n; j++) {
      const k = side < 0 ? j : n - j;
      const v = k / n;
      const tier = (v * tiers + rand(seed + 3) * 0.5) % 1;
      const hw = (wd / 2) * Math.pow(1 - v, 1.1) * (1 - 0.5 * tier) * (0.8 + 0.4 * rand(seed + k * 7 + (side > 0 ? 500 : 0)));
      const droop = (1 - tier) * ht * 0.012;
      g.lineTo(x + side * Math.max(trunk, hw), by - low - v * (ht - low) + droop);
    }
    if (side < 0) g.lineTo(x + (rand(seed + 9) - 0.5) * wd * 0.04, by - ht * 1.02);
  }
  g.lineTo(x + trunk, by - low);
  g.lineTo(x + trunk, by);
  g.closePath();
}

/** Árvores grandes das bordas (perto da câmera). */
function nearTrees(w: number, h: number, hy: number): [number, number, number, number, number][] {
  return [
    [-0.04 * w, hy + h * 0.05, h * 0.62, w * 0.36, 31],
    [0.12 * w, hy + h * 0.015, h * 0.4, w * 0.22, 32],
    [0.9 * w, hy + h * 0.035, h * 0.56, w * 0.32, 33],
    [1.05 * w, hy + h * 0.07, h * 0.7, w * 0.36, 34],
  ];
}

/** Chão da clareira (cor do solo, sem luz): terra, capim e cinzas dentro do círculo, em perspectiva. */
function groundAlbedo(w: number, h: number) {
  const G = fireGeo(w, h);
  const gw = Math.ceil(w / 2);
  const gh = Math.ceil((h - G.hy) / 2);
  const c = newCanvas(gw, gh);
  pixels(c.getContext("2d")!, gw, gh, (x, y, o) => {
    const X = x * 2;
    const Y = G.hy + y * 2;
    const dy = Y - G.hy + 3;
    const z = (h * 0.3) / dy;
    const wx = ((X - G.cx) / dy) * 0.8;
    const big = fbm(wx * 1.2, z * 1.5, 301, 3);
    const fine = fbm(wx * 7, z * 9, 302, 3);
    const dw = 1 - smooth(1, 5, z);
    const grass = smooth(0.45, 0.62, big);
    const mod = 0.75 + (fine - 0.5) * 1.1 * dw + (hash(X, Y, 303) > 0.96 ? 0.25 * dw : 0);
    let r = lerp(0.5, 0.26, grass);
    let gg = lerp(0.41, 0.3, grass);
    let b = lerp(0.32, 0.19, grass);
    const e = Math.hypot((X - G.cx) / (G.m * 0.35), (Y - G.fy - G.m * 0.012) / (G.m * 0.097));
    const ash = 1 - smooth(0.7, 1, e);
    const scorch = smooth(0.85, 1.05, e) * (1 - smooth(1.1, 1.9, e));
    r = lerp(r, 0.46, ash) * (1 - 0.5 * scorch);
    gg = lerp(gg, 0.44, ash) * (1 - 0.5 * scorch);
    b = lerp(b, 0.42, ash) * (1 - 0.5 * scorch);
    o[0] = 255 * clamp01(r * mod);
    o[1] = 255 * clamp01(gg * mod);
    o[2] = 255 * clamp01(b * mod);
    o[3] = 255;
  });
  return c;
}

/** Camadas da fogueira que não dependem da cor escolhida (feitas uma vez por tamanho de tela). */
type FireLayers = {
  key: string;
  albedo: HTMLCanvasElement;
  warm: HTMLCanvasElement;
  wy0: number;
  backC: HTMLCanvasElement;
  backW: HTMLCanvasElement;
  backGA: HTMLCanvasElement;
  backGB: HTMLCanvasElement;
  frontC: HTMLCanvasElement;
  frontW: HTMLCanvasElement;
  frontG: HTMLCanvasElement;
};
let fireCache: FireLayers | null = null;

function fireLayers(w: number, h: number, d: number): FireLayers {
  const key = `${Math.round(w)}|${Math.round(h)}|${d}`;
  if (fireCache && fireCache.key === key) return fireCache;
  const G = fireGeo(w, h);
  const { m, cx, fy, hy, rx0, rw } = G;
  const albedo = groundAlbedo(w, h);
  const region = (y0: number, rh: number) => {
    const c = newCanvas(rw * d, rh * d);
    const g = c.getContext("2d")!;
    g.scale(d, d);
    g.translate(-rx0, -y0);
    return [c, g] as const;
  };

  // Luz quente no chão (já multiplicada pela cor do solo), com sombras das pedras.
  const R = Math.max(m * 0.8, w * 0.5);
  const wy0 = Math.min(hy - h * 0.03, fy - m * 0.5);
  const warm = newCanvas(w * d, (fy + m * 0.01 + R * 0.3 - wy0) * d);
  {
    const g = warm.getContext("2d")!;
    g.scale(d, d);
    g.translate(0, -wy0);
    g.fillStyle = "#000";
    g.fillRect(0, wy0, w, h);
    g.drawImage(albedo, 0, hy, w, h - hy);
    g.globalCompositeOperation = "multiply";
    g.save();
    g.translate(cx, fy + m * 0.01);
    g.scale(1, 0.3);
    const rg = g.createRadialGradient(0, 0, 0, 0, 0, R);
    rg.addColorStop(0, "rgb(255,178,96)");
    rg.addColorStop(0.18, "rgb(240,120,48)");
    rg.addColorStop(0.45, "rgb(105,40,14)");
    rg.addColorStop(0.75, "rgb(26,9,4)");
    rg.addColorStop(1, "rgb(0,0,0)");
    g.fillStyle = rg;
    g.fillRect(-w * 2, -h * 5, w * 4, h * 10);
    g.restore();
    g.globalCompositeOperation = "source-over";
    // Sombras das pedras, compridas para fora do fogo.
    for (const s of stoneList()) {
      const sx = cx + s.x * m;
      const sy = fy + s.y * m;
      const len = s.s * m * (1.3 + 0.8 * Math.max(0, Math.sin(s.a)));
      g.save();
      g.translate(sx + Math.cos(s.a) * len * 0.5, sy + Math.sin(s.a) * len * 0.3 + s.s * m * 0.1);
      g.rotate(Math.atan2(Math.sin(s.a) * 0.3, Math.cos(s.a)));
      g.scale(1, 0.32);
      const sg = g.createRadialGradient(0, 0, 0, 0, 0, len * 0.75);
      sg.addColorStop(0, "rgba(0,0,0,0.85)");
      sg.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = sg;
      g.fillRect(-len, -len, len * 2, len * 2);
      g.restore();
    }
    // Árvores da frente tapam o chão e ganham um reflexo quente bem leve na base.
    for (const [x, by, ht, wd, seed] of nearTrees(w, h, hy)) {
      g.beginPath();
      spruce(g, x, by, ht, wd, seed);
      g.fillStyle = "#000";
      g.fill();
      const tg = g.createLinearGradient(0, by, 0, by - ht * 0.45);
      const k = 0.07 * (1 - smooth(w * 0.2, w * 0.7, Math.abs(x - cx)) * 0.6);
      tg.addColorStop(0, `rgba(255,120,50,${k})`);
      tg.addColorStop(1, "rgba(255,120,50,0)");
      g.fillStyle = tg;
      g.fill();
    }
    // Ar quente brilhando em volta das chamas.
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = 0.3;
    const ar = m * 0.42;
    g.drawImage(glowSprite(24, 50, 90), cx - ar, fy - m * 0.12 - ar, ar * 2, ar * 2);
    g.globalAlpha = 0.22;
    g.drawImage(glowSprite(30, 62, 100), cx - ar * 0.55, fy - m * 0.1 - ar * 0.55, ar * 1.1, ar * 1.1);
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
  }

  const stones = stoneList();
  const sMaps = stones.map((s) => stoneMaps(1300 + s.i * 7, s.a));
  const drawStones = (g: CanvasRenderingContext2D, front: boolean, k: number) => {
    stones.forEach((s, j) => {
      if (s.front !== front) return;
      const S = s.s * m;
      g.drawImage(sMaps[j][k], cx + s.x * m - S / 2, fy + s.y * m - S * 0.62, S, S * 0.75);
    });
  };
  const back = [1, 2].map((sd) => logMaps(1400 + sd * 11, true));
  const front = [1, 2].map((sd) => logMaps(1500 + sd * 11, false));
  const cap = capSprite();
  const drawLogs = (g: CanvasRenderingContext2D, list: typeof LOGS_BACK, maps: HTMLCanvasElement[][], k: number) => {
    list.forEach(([x0, y0, x1, y1, th], j) => {
      const ax = cx + x0 * m;
      const ay = fy + y0 * m;
      const dx = (x1 - x0) * m;
      const dy = (y1 - y0) * m;
      const len = Math.hypot(dx, dy);
      const T = th * m;
      g.save();
      g.translate(ax, ay);
      g.rotate(Math.atan2(dy, dx));
      if (dx < 0) g.scale(1, -1);
      g.drawImage(maps[j][k], -T * 0.15, -T / 0.84 / 2, len + T * 0.15, T / 0.84);
      if (k === 0) g.drawImage(cap, -T * 0.32, -T * 0.5, T * 0.34, T);
      g.restore();
    });
  };
  const coal = coalMaps();
  const coalRect = (g: CanvasRenderingContext2D, c: HTMLCanvasElement) =>
    g.drawImage(c, cx - m * 0.26, fy - m * 0.09, m * 0.52, m * 0.15);

  const [backC, bc] = region(G.by0, G.bh);
  drawStones(bc, false, 0);
  coalRect(bc, coal[0]);
  drawLogs(bc, LOGS_BACK, back, 0);
  const [backW, bw] = region(G.by0, G.bh);
  drawStones(bw, false, 1);
  drawLogs(bw, LOGS_BACK, back, 1);
  const [backGA, ga] = region(G.by0, G.bh);
  coalRect(ga, coal[1]);
  drawLogs(ga, LOGS_BACK, back, 2);
  const [backGB, gb] = region(G.by0, G.bh);
  coalRect(gb, coal[2]);
  drawLogs(gb, LOGS_BACK, back, 2);
  const [frontC, fc] = region(G.fy0, G.fh);
  drawStones(fc, true, 0);
  drawLogs(fc, LOGS_FRONT, front, 0);
  const [frontW, fw] = region(G.fy0, G.fh);
  drawStones(fw, true, 1);
  drawLogs(fw, LOGS_FRONT, front, 1);
  const [frontG, fg] = region(G.fy0, G.fh);
  drawLogs(fg, LOGS_FRONT, front, 2);

  fireCache = { key, albedo, warm, wy0, backC, backW, backGA, backGB, frontC, frontW, frontG };
  return fireCache;
}

/** Noite (depende da cor): céu estrelado, lua, mata em camadas na névoa, chão ao luar. */
function fireNight(w: number, h: number, hue: number, d: number, albedo: HTMLCanvasElement) {
  const hu = step(hue, 10);
  return memo(`fnight|${Math.round(w)}|${Math.round(h)}|${hu}|${d}`, w * d, h * d, (g) => {
    g.scale(d, d);
    const { cx, hy } = fireGeo(w, h);
    const sk = g.createLinearGradient(0, 0, 0, hy);
    sk.addColorStop(0, hsla(hu + 10, 40, 2.5, 1));
    sk.addColorStop(0.5, hsla(hu + 5, 35, 6, 1));
    sk.addColorStop(1, hsla(hu, 30, 13, 1));
    g.fillStyle = sk;
    g.fillRect(0, 0, w, hy + 2);
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = 0.85;
    g.drawImage(starField(w, hy, hu, 3, 320), 0, 0);
    // Lua com halo e nuvens finas passando na frente.
    const mx = w * 0.3;
    const my = h * 0.19;
    const mr = Math.min(w, h) * 0.034;
    g.globalAlpha = 0.22;
    g.drawImage(glowSprite(hu + 20, 70, 30), mx - mr * 9, my - mr * 9, mr * 18, mr * 18);
    g.globalAlpha = 0.5;
    g.drawImage(glowSprite(hu + 20, 80, 25), mx - mr * 2.6, my - mr * 2.6, mr * 5.2, mr * 5.2);
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = 0.95;
    g.drawImage(moonSprite(hu), mx - mr, my - mr, mr * 2, mr * 2);
    g.globalAlpha = 0.16;
    const cl = tint(cloudMask(7), `fcl|${hu}`, hsla(hu, 18, 55, 1));
    g.drawImage(cl, -w * 0.2, my - h * 0.03, w * 1.5, h * 0.06);
    g.globalAlpha = 0.1;
    g.drawImage(cl, w * 0.1, h * 0.27, w * 1.6, h * 0.05);
    g.globalAlpha = 1;
    // Morros e mata ao longe (perspectiva atmosférica: mais claros e azulados).
    g.fillStyle = hsla(hu, 22, 9, 1);
    g.beginPath();
    g.moveTo(0, hy);
    for (let x = 0; x <= w + 4; x += 4) {
      const u = x / w;
      g.lineTo(x, hy - h * 0.06 - h * 0.05 * fbm(u * 2.2, 0.3, 501, 4));
    }
    g.lineTo(w, hy);
    g.fill();
    g.fillStyle = hsla(hu, 22, 7, 1);
    g.beginPath();
    for (let i = 0; i < 46; i++) {
      const x = (i / 45) * w * 1.1 - w * 0.05 + (rand(i + 520) - 0.5) * 12;
      const ht = h * (0.05 + 0.05 * rand(i + 521));
      spruce(g, x, hy - h * 0.012, ht, ht * 0.42, 530 + i);
    }
    g.fill();
    let fog = g.createLinearGradient(0, hy - h * 0.07, 0, hy + h * 0.01);
    fog.addColorStop(0, hsla(hu, 22, 16, 0));
    fog.addColorStop(1, hsla(hu, 22, 16, 0.6));
    g.fillStyle = fog;
    g.fillRect(0, hy - h * 0.07, w, h * 0.08);
    g.fillStyle = hsla(hu, 28, 3.6, 1);
    g.beginPath();
    for (let i = 0; i < 26; i++) {
      const x = (i / 25) * w * 1.1 - w * 0.05 + (rand(i + 540) - 0.5) * 18;
      const ht = h * (0.09 + 0.08 * rand(i + 541)) * (1 - 0.35 * Math.exp(-(((x - cx) / (w * 0.18)) ** 2)));
      spruce(g, x, hy + h * 0.004, ht, ht * 0.4, 550 + i);
    }
    g.fill();
    // Chão ao luar.
    g.drawImage(albedo, 0, hy, w, h - hy);
    g.globalCompositeOperation = "multiply";
    const gr = g.createLinearGradient(0, hy, 0, h);
    gr.addColorStop(0, hsla(hu, 24, 15, 1));
    gr.addColorStop(0.15, hsla(hu, 28, 12, 1));
    gr.addColorStop(0.6, hsla(hu, 35, 6, 1));
    gr.addColorStop(1, hsla(hu, 40, 3, 1));
    g.fillStyle = gr;
    g.fillRect(0, hy, w, h - hy);
    g.globalCompositeOperation = "source-over";
    fog = g.createLinearGradient(0, hy - h * 0.02, 0, hy + h * 0.035);
    fog.addColorStop(0, hsla(hu, 20, 16, 0));
    fog.addColorStop(0.5, hsla(hu, 20, 16, 0.35));
    fog.addColorStop(1, hsla(hu, 20, 16, 0));
    g.fillStyle = fog;
    g.fillRect(0, hy - h * 0.02, w, h * 0.055);
    // Árvores grandes nas bordas, quase pretas.
    g.fillStyle = hsla(hu, 30, 2.2, 1);
    g.beginPath();
    for (const [x, by, ht, wd, seed] of nearTrees(w, h, hy)) spruce(g, x, by, ht, wd, seed);
    g.fill();
    // Sombra para o texto branco (em cima e embaixo), já embutida no fundo.
    let ts = g.createLinearGradient(0, 0, 0, h * 0.16);
    ts.addColorStop(0, "rgba(0,0,0,0.4)");
    ts.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = ts;
    g.fillRect(0, 0, w, h * 0.16);
    ts = g.createLinearGradient(0, h * 0.66, 0, h);
    ts.addColorStop(0, "rgba(0,0,0,0)");
    ts.addColorStop(0.5, "rgba(0,0,0,0.3)");
    ts.addColorStop(1, "rgba(0,0,0,0.4)");
    g.fillStyle = ts;
    g.fillRect(0, h * 0.66, w, h * 0.34);
  });
}

const SPARK_HUE = [44, 34, 22, 12];
const SPARK_COL = SPARK_HUE.map((hu, i) => hsla(hu, 100, 82 - i * 8, 1));
let smokeBuf: HTMLCanvasElement | null = null;
let fireClock = -1;
let firePh = 0;

/** Irritação — Fogueira: começa viva e vai se acalmando até virar brasas quentes com poucas faíscas. */
export function ember(f: Frame) {
  const { ctx, w, h, t, breath, progress } = f;
  const d = Math.min(1.5, Math.max(1, ctx.getTransform().a || 1));
  const G = fireGeo(w, h);
  const { m, cx, fy, rx0, rw, by0, bh, fy0, fh } = G;
  const calm = smooth(0.04, 0.9, progress);
  const fs = lerp(1, 0.1, calm); // força das chamas
  // Relógio das faíscas: andam mais devagar na expiração (não avança 2x no mesmo quadro).
  if (t !== fireClock) {
    const dt = t - fireClock;
    const sp = (0.5 + 0.65 * breath) * lerp(1, 0.6, calm);
    firePh = dt > 0 && dt < 0.5 ? firePh + dt * sp : t * 0.85 * lerp(1, 0.6, calm);
    fireClock = t;
  }
  const flick = 0.82 + 0.22 * vnoise(t * 7, 1.5, 61) + 0.06 * Math.sin(t * 13.1);
  const I = clamp01((0.3 + 0.7 * fs) * (0.84 + 0.22 * breath) * flick);
  const E = clamp01((0.5 + 0.5 * breath) * (0.75 + 0.55 * calm));
  const GL = clamp01((0.45 + 0.55 * breath) * (0.75 + 0.45 * calm) * (0.92 + 0.08 * flick));

  const L = fireLayers(w, h, d);
  blit(ctx, fireNight(w, h, f.hue, d, L.albedo), 0, 0, w, h);

  // Luz do fogo: no ar, no chão (tremendo) e nas pedras/toras de trás.
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = I;
  blit(ctx, L.warm, 0, L.wy0, w, L.warm.height / d);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  blit(ctx, L.backC, rx0, by0, rw, bh);
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = I;
  blit(ctx, L.backW, rx0, by0, rw, bh);
  // Brasas e rachaduras: duas versões que se alternam devagar (cintilar do carvão).
  const sh = 0.5 + 0.5 * Math.sin(t * 0.9);
  ctx.globalAlpha = E * (0.3 + 0.55 * sh);
  blit(ctx, L.backGA, rx0, by0, rw, bh);
  ctx.globalAlpha = E * (0.85 - 0.55 * sh);
  blit(ctx, L.backGB, rx0, by0, rw, bh);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";

  // Fumaça subindo, iluminada por baixo pelo fogo e tingida pela noite em cima.
  if (!smokeBuf) smokeBuf = newCanvas(64, 128);
  const sg = smokeBuf.getContext("2d")!;
  const sm = smokeMask();
  const off = ((t * 9 * lerp(1, 0.6, calm)) % 128 + 128) % 128;
  sg.globalCompositeOperation = "copy";
  sg.drawImage(sm, 0, 128 - off, 64, 128);
  sg.globalCompositeOperation = "source-over";
  sg.drawImage(sm, 0, -off, 64, 128);
  sg.globalCompositeOperation = "source-in";
  const sgr = sg.createLinearGradient(0, 0, 0, 128);
  sgr.addColorStop(0, hsla(f.hue, 14, 30, 0));
  sgr.addColorStop(0.35, hsla(f.hue, 14, 34, 0.7));
  sgr.addColorStop(0.8, hsla(24, 40, 42, 0.9));
  sgr.addColorStop(1, "rgba(150,90,50,0)");
  sg.fillStyle = sgr;
  sg.fillRect(0, 0, 64, 128);
  ctx.globalAlpha = (0.16 + 0.14 * calm) * (0.85 + 0.15 * breath);
  const smTop = h * 0.12;
  ctx.drawImage(smokeBuf, cx - m * 0.25 + Math.sin(t * 0.13) * m * 0.03, smTop, m * 0.5, fy - m * 0.15 - smTop);
  ctx.globalAlpha = 1;

  // Chamas: línguas que tremem e se inclinam, mais pedaços que se soltam e sobem.
  ctx.globalCompositeOperation = "lighter";
  const fl = flameTongues();
  const H0 = m * 0.5 * fs * (0.8 + 0.32 * breath);
  const spread = m * 0.3 * (0.4 + 0.6 * fs);
  const baseY = fy - m * 0.04;
  const wind = Math.sin(t * 0.31) * 0.1 + Math.sin(t * 0.83) * 0.05;
  light(ctx, glowSprite(16, 52, 100), cx, fy - m * 0.03, m * 0.26, 0.28 * E * calm);
  ctx.globalAlpha = 0.55 * I;
  ctx.drawImage(glowSprite(36, 78, 100), cx - spread * 0.65, baseY - m * 0.05, spread * 1.3, m * 0.08);
  ctx.globalAlpha = 1;
  const tongue = (spr: HTMLCanvasElement, x: number, y: number, ww: number, hh: number, sk: number, a: number) => {
    if (a <= 0.01 || hh < 1) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.transform(1, 0, -sk, 1, 0, 0);
    ctx.globalAlpha = Math.min(1, a);
    ctx.drawImage(spr, -ww / 2, -hh, ww, hh);
    ctx.restore();
  };
  const NB = 9;
  for (let i = 0; i < NB; i++) {
    const p = (i / (NB - 1)) * 2 - 1 + (rand(i + 950) - 0.5) * 0.15;
    const vis = 1 - smooth(0.15 + fs * 0.9, 0.4 + fs * 0.9, Math.abs(p));
    if (vis <= 0.01) continue;
    const n1 = vnoise(t * 2.6 + i * 11.3, i, 71);
    const hh = H0 * (1 - 0.6 * p * p) * (0.45 + 0.7 * n1) * (0.85 + 0.3 * rand(i + 960));
    const ww = m * 0.17 * (0.5 + 0.5 * fs) * (0.8 + 0.4 * rand(i + 970)) * (0.85 + 0.25 * n1);
    const sk = (vnoise(t * 1.1 + i * 7.7, 2, 72) - 0.5) * 0.6 + wind;
    const x = cx + p * spread * 0.5;
    const ph = t * 5 + rand(i + 980) * 4;
    const k0 = Math.floor(ph);
    const fr = ph - k0;
    const a = 0.68 * vis;
    const mix = smooth(0.55, 1, fr); // troca de forma só no fim de cada ciclo (menos desenhos)
    tongue(fl[(k0 + i) % 4], x, baseY, ww, hh, sk, a * (1 - mix));
    tongue(fl[(k0 + i + 1) % 4], x, baseY, ww, hh, sk, a * mix);
  }
  // Núcleo largo no meio (a parte mais alta e amarela da fogueira).
  {
    const n0 = vnoise(t * 2.1, 9.5, 74);
    const ph = t * 4;
    const k0 = Math.floor(ph);
    const mix = smooth(0.55, 1, ph - k0);
    const hh = H0 * (0.85 + 0.3 * n0);
    const ww = m * 0.2 * (0.45 + 0.55 * fs);
    const sk = (n0 - 0.5) * 0.4 + wind;
    tongue(fl[k0 % 4], cx, baseY, ww, hh, sk, 0.55 * (1 - mix));
    tongue(fl[(k0 + 1) % 4], cx, baseY, ww, hh, sk, 0.55 * mix);
  }
  const NL = Math.round(lerp(10, 3, calm));
  for (let j = 0; j < NL; j++) {
    const P = 0.5 + 0.4 * rand(j + 990);
    const lp = t / P + rand(j + 991);
    const cyc = Math.floor(lp);
    const life = lp - cyc;
    const px = (hash(cyc, j, 95) - 0.5) * 1.5;
    const sk = (hash(cyc, j, 96) - 0.5) * 0.5 + wind;
    const y = baseY - H0 * (0.3 + 0.25 * (1 - px * px)) - life * H0 * 0.4;
    const x = cx + px * spread * 0.4 + sk * (baseY - y) * 0.5;
    const hh = H0 * 0.26 * (1 - 0.5 * life) * (0.7 + 0.6 * hash(cyc, j, 97));
    tongue(fl[4 + ((j + cyc) % 2)], x, y + hh * 0.5, hh * 0.34, hh, sk, Math.sin(Math.PI * life) * 0.4 * (1 - 0.5 * life));
  }

  // Toras e pedras da frente (o fogo fica atrás delas), com luz nas bordas e brasa.
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  blit(ctx, L.frontC, rx0, fy0, rw, fh);
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = I;
  blit(ctx, L.frontW, rx0, fy0, rw, fh);
  ctx.globalAlpha = GL;
  blit(ctx, L.frontG, rx0, fy0, rw, fh);
  ctx.globalAlpha = 1;
  // Chaminhas lambendo as toras da frente.
  for (let j = 0; j < 4; j++) {
    const ph = t * (1.6 + j * 0.3) + j * 1.7;
    const n = vnoise(ph, j, 98);
    const hh = m * 0.13 * (0.35 + 0.65 * fs) * (0.5 + 0.7 * n) * (0.85 + 0.25 * breath);
    const x = cx + (j - 1.5) * m * 0.055;
    tongue(fl[(j + Math.floor(t * 4)) % 4], x, fy - m * (0.03 + 0.025 * (j % 2)), hh * 0.5, hh, wind + (n - 0.5) * 0.4, 0.45 * (0.25 + 0.75 * fs) * (0.4 + 0.6 * n));
  }

  // Faíscas: sobem rodopiando, esfriam de amarelo para vermelho e se apagam.
  const ns = Math.round(lerp(34, 8, calm));
  const top = h * 0.1;
  ctx.lineCap = "round";
  const sp = (life: number, i: number, hx: number, rise: number, out: number[]) => {
    out[0] = cx + (hx - 0.5) * m * 0.28 * (0.5 + 0.5 * fs) + Math.sin(life * 6 + i + firePh * 0.4) * m * 0.05 * life + wind * life * life * m * 0.5;
    out[1] = baseY - m * 0.06 - life * rise;
  };
  // Agrupadas por cor (4) e força (3): poucos traços por quadro.
  const p0 = [0, 0];
  const p1 = [0, 0];
  const paths: Path2D[] = [];
  for (let k = 0; k < 12; k++) paths.push(new Path2D());
  for (let i = 0; i < ns; i++) {
    const lp = firePh * (0.16 + 0.16 * rand(i * 7 + 901)) + rand(i * 7 + 902);
    const cyc = Math.floor(lp);
    const life = lp - cyc;
    const hx = hash(cyc, i, 93);
    const rise = (baseY - top) * (0.3 + 0.7 * hash(cyc, i, 94)) * (0.55 + 0.45 * fs);
    sp(life, i, hx, rise, p1);
    sp(Math.max(0, life - 0.018), i, hx, rise, p0);
    const a = smooth(0, 0.05, life) * Math.pow(1 - life, 1.3) * (0.6 + 0.4 * Math.sin(t * 11 + i * 3));
    if (a < 0.03) continue;
    const c = Math.min(3, Math.floor(life * 4));
    const b = a > 0.5 ? 2 : a > 0.22 ? 1 : 0;
    const path = paths[c * 3 + b];
    path.moveTo(p0[0], p0[1]);
    path.lineTo(p1[0], p1[1]);
    ctx.globalAlpha = a * 0.45;
    ctx.drawImage(glowSprite(SPARK_HUE[c], 62, 100), p1[0] - 8, p1[1] - 8, 16, 16);
  }
  for (let k = 0; k < 12; k++) {
    const c = Math.floor(k / 3);
    ctx.globalAlpha = [0.18, 0.4, 0.75][k % 3];
    ctx.strokeStyle = SPARK_COL[c];
    ctx.lineWidth = 1.4 - c * 0.2;
    ctx.stroke(paths[k]);
  }
  ctx.globalAlpha = 1;
  // Duas brasas grandes fora de foco, perto da câmera (profundidade).
  for (let i = 0; i < 2; i++) {
    const lp = firePh * 0.05 + i * 0.5;
    const life = lp - Math.floor(lp);
    const x = cx + (i ? 1 : -1) * m * (0.25 + 0.2 * life) + Math.sin(life * 5 + i) * m * 0.05;
    const y = fy + m * 0.05 - life * h * 0.5;
    light(ctx, glowSprite(26, 55, 100), x, y, m * 0.035, Math.sin(Math.PI * life) * 0.12 * (0.5 + 0.5 * fs));
  }
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
}

// =====================================================================
/** Fundo desfocado: luzes distantes fora de foco (bokeh), em baixa resolução. */
function bokehBg(w: number, h: number, hue: number) {
  const hu = step(hue, 10);
  return memo(`bokeh|${Math.round(w)}|${Math.round(h)}|${hu}`, w / 3, h / 3, (g, cw, ch) => {
    const bg = g.createRadialGradient(cw / 2, ch * 0.42, 0, cw / 2, ch * 0.42, Math.max(cw, ch) * 0.75);
    bg.addColorStop(0, hsla(hu, 40, 13, 1));
    bg.addColorStop(0.55, hsla(hu + 20, 35, 6, 1));
    bg.addColorStop(1, hsla(hu + 30, 30, 2.5, 1));
    g.fillStyle = bg;
    g.fillRect(0, 0, cw, ch);
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < 34; i++) {
      const x = rand(i + 1000) * cw;
      const y = rand(i + 1100) * ch;
      const yy = y / ch;
      const keep = yy < 0.14 || (yy > 0.76 && yy < 0.92) ? 0.35 : 1; // poupa as áreas de texto
      const r = cw * (0.03 + rand(i + 1200) * 0.11);
      const a = (0.05 + rand(i + 1300) * 0.13) * keep;
      const hh = hu + (rand(i + 1400) - 0.5) * 100;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, hsla(hh, 60, 55, a * 0.6));
      gr.addColorStop(0.8, hsla(hh, 65, 60, a));
      gr.addColorStop(0.92, hsla(hh, 65, 65, a * 0.8));
      gr.addColorStop(1, hsla(hh, 65, 60, 0));
      g.fillStyle = gr;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }
  });
}

/** Película de sabão: cores de interferência em redemoinho, mais fortes na borda (Fresnel). */
function filmSprite(hue: number) {
  const hu = step(hue, 15);
  return memo(`film|${hu}`, 256, 256, (g, w, h) =>
    pixels(g, w, h, (x, y, o) => {
      const R = w / 2 - 1;
      const nx = (x + 0.5 - w / 2) / R;
      const ny = (y + 0.5 - h / 2) / R;
      const d = Math.sqrt(nx * nx + ny * ny);
      if (d > 1.01) return;
      const aa = clamp01((1 - d) * R + 0.5);
      const z = Math.sqrt(Math.max(0, 1 - d * d));
      const fres = 0.05 + 0.95 * Math.pow(1 - z, 2.4);
      const sx = nx * 2.2;
      const sy = ny * 2.2;
      const wx = fbm(sx + 3, sy, 21, 3);
      const wy = fbm(sx, sy + 7, 22, 3);
      const th = fbm(sx + wx * 1.8, sy + wy * 1.8, 23, 4) * 1.2 + ny * 0.3; // mais grossa embaixo
      const hh = hu + Math.sin(th * TAU * 1.3) * 70 + th * 150;
      const [r, gg, b] = rgb(hh, 0.8, 0.55 + 0.15 * Math.sin(th * TAU * 2.1));
      o[0] = r;
      o[1] = gg;
      o[2] = b;
      o[3] = 255 * aa * clamp01(fres * 0.9);
    }),
  );
}

/** Bolhinha pronta (película + contorno + brilho), para as bolhas pequenas. */
function miniBubble(hue: number) {
  const hu = step(hue, 15);
  return memo(`mini|${hu}`, 64, 64, (g) => {
    g.globalCompositeOperation = "lighter";
    g.drawImage(filmSprite(hu), 1, 1, 62, 62);
    g.strokeStyle = "rgba(255,255,255,0.35)";
    g.lineWidth = 1;
    g.beginPath();
    g.arc(32, 32, 30.5, 0, TAU);
    g.stroke();
    const sp = g.createRadialGradient(21, 19, 0, 21, 19, 7);
    sp.addColorStop(0, "rgba(255,255,255,0.9)");
    sp.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = sp;
    g.fillRect(12, 10, 18, 18);
  });
}

/** Faixa curva (setor de anel) — usada para os reflexos de janela na bolha. */
function arcBand(ctx: CanvasRenderingContext2D, cx: number, cy: number, r0: number, r1: number, a0: number, a1: number) {
  ctx.beginPath();
  ctx.arc(cx, cy, r1, a0, a1);
  ctx.arc(cx, cy, r0, a1, a0, true);
  ctx.closePath();
}

/** Respirar — Bolha: bolha de sabão realista (película furta-cor, reflexos) que enche e esvazia. */
export function bubble(f: Frame) {
  const { ctx, w, h, t, breath, hue } = f;
  const cx = w / 2;
  const cy = h * 0.42;
  const m = Math.min(w, h * 0.8);
  const r = m * (0.16 + 0.2 * breath);

  // Fundo fora de foco, com leve paralaxe.
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(bokehBg(w, h, hue), -w * 0.04 + Math.sin(t * 0.04) * w * 0.025, -h * 0.02, w * 1.08, h * 1.04);

  ctx.globalCompositeOperation = "lighter";
  light(ctx, glowSprite(hue, 60, 50), cx, cy, r * 2.4, 0.1 + 0.12 * breath);

  // Leve sombra/escurecimento dentro (a bolha "pesa" um pouco na luz de trás).
  ctx.globalCompositeOperation = "source-over";
  const inner = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r);
  inner.addColorStop(0, "rgba(0,0,0,0)");
  inner.addColorStop(1, "rgba(0,0,0,0.12)");
  ctx.fillStyle = inner;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fill();

  // Película girando em duas camadas (redemoinho de cores).
  ctx.globalCompositeOperation = "lighter";
  const film = filmSprite(hue);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(t * 0.07);
  ctx.globalAlpha = 0.85;
  ctx.drawImage(film, -r, -r, r * 2, r * 2);
  ctx.rotate(-t * 0.17);
  ctx.scale(-1, 1);
  ctx.globalAlpha = 0.4;
  ctx.drawImage(film, -r, -r, r * 2, r * 2);
  ctx.restore();
  ctx.globalAlpha = 1;

  // Contorno fino (Fresnel).
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = hsla(hue + 20, 50, 88, 0.4);
  ctx.beginPath();
  ctx.arc(cx, cy, r - 0.6, 0, TAU);
  ctx.stroke();

  // Reflexo de uma janela (4 vidros) no alto à esquerda, mais forte perto da borda.
  const a0 = Math.PI * 1.13;
  const a1 = Math.PI * 1.38;
  const am = (a0 + a1) / 2;
  const r0 = r * 0.6;
  const r1 = r * 0.88;
  const rm = (r0 + r1) / 2;
  const gapA = 0.012 + 2 / r;
  const gapR = r * 0.012 + 0.8;
  const win = ctx.createRadialGradient(cx, cy, r0, cx, cy, r1);
  win.addColorStop(0, "rgba(255,255,255,0.08)");
  win.addColorStop(1, `rgba(255,255,255,${0.42 + 0.1 * breath})`);
  ctx.fillStyle = win;
  for (const [ra, rb] of [[r0, rm - gapR], [rm + gapR, r1]]) {
    for (const [aa, ab] of [[a0, am - gapA], [am + gapA, a1]]) {
      arcBand(ctx, cx, cy, ra, rb, aa, ab);
      ctx.fill();
    }
  }
  // Reflexo do chão iluminado, embaixo à direita, colorido.
  const low = ctx.createRadialGradient(cx, cy, r * 0.78, cx, cy, r * 0.95);
  low.addColorStop(0, hsla(hue + 30, 70, 70, 0));
  low.addColorStop(1, hsla(hue + 30, 70, 70, 0.22));
  ctx.fillStyle = low;
  arcBand(ctx, cx, cy, r * 0.78, r * 0.95, Math.PI * 0.12, Math.PI * 0.42);
  ctx.fill();

  // Ponto especular forte + luz concentrada do lado oposto.
  light(ctx, glowSprite(hue + 20, 95, 20), cx - r * 0.5, cy - r * 0.56, r * 0.09 + 4, 0.9);
  light(ctx, glowSprite(hue + 40, 80, 60), cx + r * 0.42, cy + r * 0.5, r * 0.3, 0.22);

  // Bolhinhas com profundidade: perto = grandes e desfocadas; longe = pequenas e nítidas.
  const mini = miniBubble(hue);
  for (let i = 0; i < 18; i++) {
    const depth = 0.25 + rand(i + 5) * 0.75;
    const life = (t * (0.03 + depth * 0.05) + rand(i + 1)) % 1;
    const bx = rand(i + 2) * w + Math.sin(t * (0.5 + depth) + i) * 14 * depth;
    const by = h * (1.08 - life * 1.16);
    const br = 3 + depth * depth * 18;
    const yy = by / h;
    const keep = yy > 0.76 && yy < 0.92 ? 0.45 : 1;
    const a = (1 - life * 0.6) * (depth > 0.85 ? 0.35 : 0.3 + 0.6 * depth) * keep;
    ctx.globalAlpha = a;
    ctx.drawImage(mini, bx - br, by - br, br * 2, br * 2);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  textShade(f, 0.3, 0.25);
}
