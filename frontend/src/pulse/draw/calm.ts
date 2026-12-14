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
/** Carvão: corpo escuro (cor) e máscara das rachaduras incandescentes (branco). */
function coal(seed: number, glow: boolean) {
  return memo(`coal|${seed}|${glow}`, 160, 160, (g, w, h) =>
    pixels(g, w, h, (x, y, o) => {
      const dx = (x + 0.5 - w / 2) / (w * 0.44);
      const dy = (y + 0.5 - h * 0.55) / (w * 0.32);
      const r = Math.sqrt(dx * dx + dy * dy);
      const th = Math.atan2(dy, dx);
      const edgeR = 0.62 + 0.4 * fbm(Math.cos(th) * 2.4 + seed, Math.sin(th) * 2.4, seed, 4); // contorno irregular
      if (r > edgeR + 0.02) return;
      const aa = clamp01((edgeR - r) * w * 0.3 + 0.5);
      const e = clamp01(1 - r / edgeR); // 0 na borda, 1 no meio
      const ridge = 1 - Math.abs(2 * fbm(x / 20, y / 20, seed + 5, 4) - 1);
      const crack = smooth(0.9, 0.985, ridge);
      if (glow) {
        const patch = smooth(0.52, 0.8, fbm(x / 36, y / 36, seed + 9, 3));
        const under = smooth(0.25, 1, dy) * (0.5 + 0.5 * e); // embaixo, onde encosta nas outras
        o[0] = o[1] = o[2] = 255;
        o[3] = 255 * aa * clamp01(crack * (0.4 + 0.7 * e) + patch * 0.3 * (0.3 + e) + under * 0.45);
      } else {
        const dome = Math.sqrt(e);
        const top = clamp01(0.55 - dy * 0.5);
        const tex = 0.7 + 0.6 * fbm(x / 6, y / 6, seed + 2, 3);
        const ash = smooth(0.45, 0.7, fbm(x / 9, y / 9, seed + 7, 4)); // cinza clara por cima
        const lum = (0.035 + 0.1 * dome * top + 0.22 * ash * dome * top) * tex * (1 - crack * 0.7);
        o[0] = lum * 255;
        o[1] = lum * 240;
        o[2] = lum * 228;
        o[3] = 255 * aa;
      }
    }),
  );
}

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

/** Cinzas do chão (máscara branca granulada). */
function ashMask() {
  return memo("ash", 160, 64, (g, w, h) =>
    pixels(g, w, h, (x, y, o) => {
      const n = fbm(x / 9, y / 4, 81, 4);
      const sp = hash(x, y, 82) > 0.93 ? 0.6 : 0;
      o[0] = o[1] = o[2] = 255;
      o[3] = 255 * clamp01(smooth(0.35, 0.75, n) * 0.7 + sp) * smooth(0, 0.35, y / h) * (1 - smooth(0.6, 1, y / h));
    }),
  );
}

let smokeBuf: HTMLCanvasElement | null = null;

/** Irritação — Brasa: carvões em brasa com faíscas e fumaça; o calor esfria até a cor escolhida. */
export function ember(f: Frame) {
  const { ctx, w, h, t, breath, progress } = f;
  const cool = ease(progress * 1.2);
  const hue = lerp(8, f.hue, cool); // começa vermelho e esfria até a cor escolhida
  const hk = step(hue, 6);
  const cx = w / 2;
  const by = h * 0.54; // centro do monte de brasas
  const m = Math.min(w, h * 0.8);
  const heat = 1 - 0.4 * cool;
  const pulse = 0.5 + 0.5 * breath; // inspirar = soprar a brasa

  // Fundo escuro com calor no meio.
  const bg = ctx.createRadialGradient(cx, by, 0, cx, by, Math.max(w, h) * 0.75);
  bg.addColorStop(0, hsla(hue, 55, 9 + 5 * breath, 1));
  bg.addColorStop(0.35, hsla(hue + 10, 40, 4, 1));
  bg.addColorStop(1, hsla(hue + 20, 30, 1.5, 1));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Fumaça subindo atrás, iluminada por baixo (canvas pequeno com máscara de fade).
  if (!smokeBuf) smokeBuf = newCanvas(128, 256);
  const sg = smokeBuf.getContext("2d")!;
  sg.globalCompositeOperation = "copy";
  const sm = smokeMask();
  const off = (t * 14 * lerp(1, 0.5, cool)) % 256;
  sg.drawImage(sm, 0, -off + 256, 128, 256);
  sg.globalCompositeOperation = "source-over";
  sg.drawImage(sm, 0, -off, 128, 256);
  sg.globalCompositeOperation = "destination-in";
  const fm = sg.createLinearGradient(0, 0, 0, 256);
  fm.addColorStop(0, "rgba(0,0,0,0)");
  fm.addColorStop(0.45, "rgba(0,0,0,0.8)");
  fm.addColorStop(0.9, "rgba(0,0,0,1)");
  fm.addColorStop(1, "rgba(0,0,0,0)");
  sg.fillStyle = fm;
  sg.fillRect(0, 0, 128, 256);
  sg.globalCompositeOperation = "source-in";
  sg.fillStyle = hsla(hue + 10, 25, 45, 1);
  sg.fillRect(0, 0, 128, 256);
  ctx.globalAlpha = 0.2 + 0.1 * breath;
  ctx.drawImage(smokeBuf, cx - w * 0.45 + Math.sin(t * 0.1) * 10, h * 0.08, w * 0.9, by - h * 0.06);
  ctx.globalAlpha = 1;

  // Chão de cinzas iluminado pela brasa, apagando para longe.
  ctx.globalCompositeOperation = "lighter";
  const gy = by + m * 0.02;
  ctx.globalAlpha = 0.35 * pulse * heat + 0.1;
  ctx.drawImage(tint(ashMask(), `ashT|${hk}`, hsla(hue, 80, 45, 1)), -w * 0.1, gy - h * 0.03, w * 1.2, h * 0.2);
  ctx.globalAlpha = 1;
  ctx.save();
  ctx.translate(cx, gy + h * 0.02);
  ctx.scale(1, 0.22);
  const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 0.6);
  pool.addColorStop(0, hsla(hue, 90, 50, 0.4 * pulse * heat));
  pool.addColorStop(0.4, hsla(hue, 90, 40, 0.12 * pulse * heat));
  pool.addColorStop(1, hsla(hue, 90, 40, 0));
  ctx.fillStyle = pool;
  ctx.fillRect(-w * 0.6, -w * 0.6, w * 1.2, w * 1.2);
  ctx.restore();
  ctx.globalCompositeOperation = "source-over";
  // Escurece o chão longe da brasa (e protege a área do texto).
  const dark = ctx.createLinearGradient(0, gy + h * 0.06, 0, h * 0.85);
  dark.addColorStop(0, "rgba(0,0,0,0)");
  dark.addColorStop(1, "rgba(0,0,0,0.85)");
  ctx.fillStyle = dark;
  ctx.fillRect(0, gy + h * 0.06, w, h - gy);

  // Calor geral subindo.
  ctx.globalCompositeOperation = "lighter";
  light(ctx, glowSprite(hue, 60, 60), cx, by, m * (0.55 + 0.1 * breath), 0.16 * pulse * heat + 0.05);

  // Carvões (de trás para frente): corpo escuro + rachaduras que brilham com a respiração.
  const coals: [number, number, number, number][] = [
    [-0.2, -0.04, 0.22, 1],
    [0.2, -0.03, 0.24, 2],
    [0.02, -0.07, 0.32, 3],
    [-0.11, 0.04, 0.26, 4],
    [0.12, 0.06, 0.24, 5],
  ];
  for (const [dx, dy, size, seed] of coals) {
    const x = cx + dx * m;
    const y = by + dy * m;
    const s = size * m * 1.25;
    const flick = 0.8 + 0.2 * Math.sin(t * (0.6 + seed * 0.17) + seed * 2);
    const glowA = clamp01((0.35 + 0.65 * breath) * flick * heat);
    ctx.globalCompositeOperation = "source-over";
    ctx.drawImage(coal(seed, false), x - s / 2, y - s / 2, s, s);
    ctx.globalCompositeOperation = "lighter";
    const mask = coal(seed, true);
    ctx.globalAlpha = glowA;
    ctx.drawImage(tint(mask, `cgA|${seed}|${hk}`, hsla(hue, 95, 48, 1)), x - s * 0.54, y - s * 0.54, s * 1.08, s * 1.08);
    ctx.globalAlpha = glowA * glowA * (0.9 - 0.3 * cool);
    ctx.drawImage(tint(mask, `cgB|${seed}|${hk}`, hsla(hue + 30, 100, 72, 1)), x - s / 2, y - s / 2, s, s);
    ctx.globalAlpha = 1;
  }

  // Faíscas: riscos rápidos (rastro de movimento) subindo e oscilando.
  const speed = lerp(1.0, 0.45, cool);
  const count = Math.round(lerp(46, 26, cool));
  ctx.lineCap = "round";
  for (let i = 0; i < count; i++) {
    const life = (t * speed * (0.12 + rand(i) * 0.1) + rand(i + 1)) % 1;
    const x0 = cx + (rand(i + 2) - 0.5) * m * 0.55;
    const pos = (L: number): [number, number] => [
      x0 + Math.sin(t * 0.8 + i) * 34 * L + Math.sin(L * 9 + i) * 22 * (1 - 0.6 * cool) * L,
      by - m * 0.04 - L * (by - h * 0.12) * (0.55 + 0.45 * rand(i + 5)),
    ];
    const [x, y] = pos(life);
    const [tx, ty] = pos(Math.max(0, life - 0.006 * (0.6 + speed)));
    const fade = (1 - life) * (0.6 + 0.4 * Math.sin(t * 6 * (1 - cool) + i * 3)) * smooth(0, 0.05, life);
    const size = (0.8 + rand(i + 3) * 1.6) * (1 - life * 0.5);
    ctx.strokeStyle = hsla(hue + 20 + rand(i + 4) * 20, 100, 72, fade);
    ctx.lineWidth = size;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(x, y);
    ctx.stroke();
    light(ctx, glowSprite(hue + 15, 70), x, y, size * 5, fade * 0.45);
  }
  ctx.globalCompositeOperation = "source-over";
  textShade(f, 0.35, 0.3);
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
