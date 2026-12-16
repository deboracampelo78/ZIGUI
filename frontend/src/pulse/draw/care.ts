/**
 * Carinho — cenas extras com frases de carinho (a pessoa escolhe a cena no Pulso).
 *
 * - Bolhas: bolhas de sabão de verdade (película furta-cor, reflexo de janela) num jardim ensolarado;
 *   a cada respiração uma bolha nova sobe com a frase, e a anterior vai embora e estoura.
 * - Areia: praia no pôr do sol; a frase aparece escrita à mão na areia molhada, e a cada respiração
 *   uma onda passa, apaga a frase antiga e uma nova é desenhada.
 * - Cartinha: mesa de madeira na luz do abajur; a cada respiração chega um envelope com selo de
 *   coração, ele se abre e sobe um bilhete escrito à mão com a frase.
 *
 * As frases são as mesmas dos Balões (KIND), na mesma ordem, uma nova por respiração.
 *
 * Desempenho (celular): tudo o que fica parado (céu, jardim, praia, mesa) é pintado UMA vez por cor
 * numa camada do tamanho EXATO da tela e colado 1:1 (sem reescalar). Peças pesadas (película das
 * bolhas, espuma da onda, fundo da outra cor) são pintadas aos poucos, alguns ms por quadro. A cada
 * quadro só entram poucas peças prontas. Nada de degradê em tela cheia, `shadowBlur` ou filtros por
 * quadro. Tudo determinístico (sem Math.random).
 */
import { fbm, hueNear } from "./body";
import { clamp01, glowSprite, hsla, lerp, light, rand, TAU, type Frame } from "./core";
import { BALLOON_FONT, KIND } from "./feelings";

type G = CanvasRenderingContext2D;
type Img = HTMLCanvasElement;
type Steps = Generator<void, void, unknown>;
type Paint = (g: G, w: number, h: number, d: number) => Steps | void;

// ===================== Ferramentas =====================

const sm = (a: number, b: number, x: number) => {
  const k = clamp01((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
const eo = (x: number) => 1 - (1 - clamp01(x)) ** 3; // começa rápido, chega devagar
const eio = (x: number) => {
  const k = clamp01(x);
  return k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
};
/** Cores do Carinho no app (a próxima cor é preparada aos poucos antes da troca). */
const CARE_HUES = [345, 15, 290, 190];
const qh = (hue: number) => (((Math.round(hue / 5) * 5) % 360) + 360) % 360;
/** Puxa um matiz-base na direção da cor escolhida, com limite (a cena continua natural). */
const tint = (base: number, hq: number, k: number, lo: number, hi: number) => base + Math.max(lo, Math.min(hi, hueNear(base, hq) - base)) * k;
const dens = (ctx: G) => Math.min(1.5, Math.max(0.5, Math.abs(ctx.getTransform().a) || 1));

function newCanvas(w: number, h: number): Img {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

// ---------- Camadas e peças guardadas (pintura em etapas, com orçamento por quadro) ----------
interface Job { c: Img; d: number; it: Steps | null; meta?: TextMeta; born?: number }
const jobs = new Map<string, Job>();
let jobPx = 0;
const MAX_PX = 14_000_000;
let clock = NaN;
let spent = 0;
const BUDGET = 3; // ms por quadro para pintar peças "que podem esperar"

function tick(t: number) {
  if (t !== clock) {
    clock = t;
    spent = 0;
  }
}

/** O navegador adia o desenho até a camada ser usada; copiar 1 pixel força o trabalho agora. */
let tiny: G | null = null;
function rasterNow(c: Img) {
  if (!tiny) tiny = newCanvas(1, 1).getContext("2d")!;
  tiny.drawImage(c, 0, 0, 1, 1, 0, 0, 1, 1);
}

function job(key: string, cw: number, ch: number, d: number, paint: Paint): Job {
  const k = `${key}|${Math.round(cw)}x${Math.round(ch)}@${d}`;
  let j = jobs.get(k);
  if (j) {
    jobs.delete(k);
    jobs.set(k, j); // mais recente no fim
    return j;
  }
  const t0 = performance.now();
  const c = newCanvas(cw * d, ch * d);
  const g = c.getContext("2d")!;
  g.setTransform(d, 0, 0, d, 0, 0);
  j = { c, d, it: null };
  j.it = paint(g, cw, ch, d) || null;
  if (!j.it) rasterNow(c);
  spent += performance.now() - t0;
  jobs.set(k, j);
  jobPx += c.width * c.height;
  for (const [kk, v] of jobs) {
    if (jobPx <= MAX_PX) break;
    if (kk === k) continue;
    jobs.delete(kk);
    jobPx -= v.c.width * v.c.height;
  }
  return j;
}

/** Avança a pintura: `force` termina na hora; senão só dentro do orçamento. Pronto → a camada. */
function run(j: Job, force: boolean, limit = BUDGET): Job | null {
  if (!j.it) return j;
  if (!force && spent >= limit) return null;
  for (;;) {
    const t0 = performance.now();
    const done = j.it.next().done;
    rasterNow(j.c); // o desenho de verdade acontece agora (e entra na conta deste quadro)
    spent += performance.now() - t0;
    if (done) {
      j.it = null;
      return j;
    }
    if (!force && spent >= limit) return null;
  }
}

/** Peça que pode esperar: só começa a ser pintada se ainda sobra orçamento neste quadro. */
function lazy(key: string, cw: number, ch: number, d: number, paint: Paint): Job | null {
  if (spent >= BUDGET && !jobs.has(`${key}|${Math.round(cw)}x${Math.round(ch)}@${d}`)) return null;
  return run(job(key, cw, ch, d, paint), false);
}

/**
 * Fundo da cena: se a cor nova ainda está sendo pintada, usa o último fundo pronto (reserva). Sem
 * reserva (cena acabou de abrir), pinta em etapas maiores (~12 ms por quadro) e aparece suavemente,
 * em vez de travar a tela de uma vez.
 */
const spare = new Map<string, Job>();
const FIRST_MS = 12;
function backdrop(ctx: G, role: string, j: Job, t: number, base: string) {
  const sp = spare.get(role);
  let r = run(j, false, sp ? BUDGET : FIRST_MS);
  if (r) {
    if (!sp && r.born === undefined) r.born = t;
    spare.set(role, r);
  } else r = sp ?? null;
  const fade = r && r.born !== undefined && t >= r.born ? clamp01((t - r.born) / 0.4) : 1;
  if (!r || fade < 1) {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }
  put(ctx, r, 0, 0, fade);
}

/** Prepara aos poucos o fundo da próxima cor do Carinho. */
function prewarm(hue: number, make: (hq: number) => Job | null) {
  if (spent >= BUDGET) return;
  let best = 0;
  let bd = 999;
  CARE_HUES.forEach((h, i) => {
    const dd = Math.abs(hueNear(hue, h) - hue);
    if (dd < bd) {
      bd = dd;
      best = i;
    }
  });
  if (bd > 8) return; // cor fora da lista: nada a adiantar
  const j = make(CARE_HUES[(best + 1) % CARE_HUES.length]);
  if (j) run(j, false);
}

/** Cola 1:1 com os pixels da tela (rápido); se a escala não bater, reescala. */
function put(ctx: G, j: Job | null, x: number, y: number, alpha = 1) {
  if (!j || alpha <= 0.004) return;
  const T = ctx.getTransform();
  ctx.globalAlpha = Math.min(1, alpha);
  if (Math.abs(T.a - j.d) < 1e-3 && Math.abs(T.d - j.d) < 1e-3 && T.b === 0 && T.c === 0) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(j.c, Math.round(T.e + x * T.a), Math.round(T.f + y * T.d));
    ctx.setTransform(T);
  } else ctx.drawImage(j.c, x, y, j.c.width / j.d, j.c.height / j.d);
  ctx.globalAlpha = 1;
}
/** Cola só um pedaço (em pixels da peça) 1:1. */
function putPart(ctx: G, j: Job, sx: number, sy: number, sw: number, sh: number, x: number, y: number, alpha = 1) {
  sw = Math.min(sw, j.c.width - sx);
  sh = Math.min(sh, j.c.height - sy);
  if (alpha <= 0.004 || sw < 1 || sh < 1) return;
  const T = ctx.getTransform();
  ctx.globalAlpha = Math.min(1, alpha);
  if (Math.abs(T.a - j.d) < 1e-3 && Math.abs(T.d - j.d) < 1e-3 && T.b === 0 && T.c === 0) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(j.c, sx, sy, sw, sh, Math.round(T.e + x * T.a) + sx, Math.round(T.f + y * T.d) + sy, sw, sh);
    ctx.setTransform(T);
  } else ctx.drawImage(j.c, sx, sy, sw, sh, x + sx / j.d, y + sy / j.d, sw / j.d, sh / j.d);
  ctx.globalAlpha = 1;
}
/** Sprite centrado, reescalado (para peças pequenas). */
function spr(ctx: G, img: Img, x: number, y: number, rx: number, ry: number, alpha: number) {
  if (alpha <= 0.004 || rx <= 0.2 || ry <= 0.2) return;
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.drawImage(img, x - rx, y - ry, rx * 2, ry * 2);
  ctx.globalAlpha = 1;
}

// ---------- Sprites pequenos (independentes da tela) ----------
const smalls = new Map<string, Img>();
function small(key: string, n: number, paint: (g: G, n: number) => void): Img {
  let c = smalls.get(key);
  if (!c) {
    if (smalls.size > 120) smalls.clear();
    c = newCanvas(n, n);
    paint(c.getContext("2d")!, n);
    smalls.set(key, c);
  }
  return c;
}
/** Disco macio (folhagem desfocada, nuvem): miolo cheio, borda bem suave. */
function disc(hue: number, s: number, l: number) {
  return small(`disc|${Math.round(hue)}|${s}|${l}`, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, hsla(hue, s, l, 1));
    r.addColorStop(0.45, hsla(hue, s, l, 0.85));
    r.addColorStop(0.8, hsla(hue, s, l, 0.25));
    r.addColorStop(1, hsla(hue, s, l, 0));
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
}
/** Bokeh (luz fora de foco): miolo uniforme e borda um pouco mais clara, como numa lente. */
function bokeh(hue: number, s: number, l: number) {
  return small(`bokeh|${Math.round(hue)}|${s}|${l}`, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 31);
    r.addColorStop(0, hsla(hue, s, l, 0.5));
    r.addColorStop(0.75, hsla(hue, s, l, 0.6));
    r.addColorStop(0.9, hsla(hue, s, Math.min(97, l + 10), 0.85));
    r.addColorStop(0.97, hsla(hue, s, l, 0.35));
    r.addColorStop(1, hsla(hue, s, l, 0));
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
}
/** Brilho longo e macio (luz no ar). */
function haze(hue: number, s: number, l: number) {
  return small(`haze|${Math.round(hue)}|${s}|${l}`, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (let i = 0; i <= 12; i++) {
      const r = i / 12;
      gr.addColorStop(r, hsla(hue, s, l + (100 - l) * 0.5 * Math.exp(-r * 10), (0.6 * Math.exp(-r * 6) + 0.4 * (1 - r) ** 2) * (1 - r ** 3)));
    }
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
  });
}
/** Grão fino (textura de papel/areia), 128×128, cinza transparente. */
function grain() {
  return small("grain", 128, (g, n) => {
    const img = g.createImageData(n, n);
    for (let i = 0; i < n * n; i++) {
      const v = rand(i * 0.731 + 0.17);
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v > 0.5 ? 255 : 0;
      img.data[i * 4 + 3] = Math.abs(v - 0.5) * 2 * 255;
    }
    g.putImageData(img, 0, 0);
  });
}
function grainFill(g: G, x: number, y: number, w: number, h: number, alpha: number) {
  const p = g.createPattern(grain(), "repeat");
  if (!p) return;
  g.save();
  g.globalAlpha = alpha;
  g.fillStyle = p;
  g.fillRect(x, y, w, h);
  g.restore();
}
/** Escurece o topo (texto branco de cima) e a faixa 78–90% (texto branco de baixo). */
function uiShade(g: G, W: number, H: number, top: number, band: number) {
  const a = g.createLinearGradient(0, 0, 0, H * 0.16);
  a.addColorStop(0, `rgba(0,0,0,${top})`);
  a.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = a;
  g.fillRect(0, 0, W, H * 0.16);
  const b = g.createLinearGradient(0, H * 0.7, 0, H);
  b.addColorStop(0, "rgba(0,0,0,0)");
  b.addColorStop(0.3, `rgba(0,0,0,${band})`);
  b.addColorStop(0.75, `rgba(0,0,0,${band})`);
  b.addColorStop(1, `rgba(0,0,0,${band * 0.8})`);
  g.fillStyle = b;
  g.fillRect(0, H * 0.7, W, H * 0.3);
}
function rrect(g: G | Path2D, x: number, y: number, w: number, h: number, r: number) {
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
/** Desfoca uma pintura (fundo fora de foco) sem filtro: pinta pequeno e amplia. */
function paintBlurred(g: G, x: number, y: number, W: number, H: number, k: number, paint: (s: G) => void) {
  const c = newCanvas(W / k, H / k);
  const s = c.getContext("2d")!;
  s.scale(1 / k, 1 / k);
  s.translate(-x, -y);
  paint(s);
  g.save();
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  g.drawImage(c, x, y, W, H);
  g.restore();
}

// ---------- Frases e respiração ----------
const phrase = (n: number) => KIND[((n % KIND.length) + KIND.length) % KIND.length];
const fontsOk = () => typeof document !== "undefined" && (document as Document).fonts?.status === "loaded";

function wrapWords(g: G, text: string, maxW: number): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const wd of text.split(" ")) {
    const tryL = cur ? `${cur} ${wd}` : wd;
    if (cur && g.measureText(tryL).width > maxW) {
      lines.push(cur);
      cur = wd;
    } else cur = tryL;
  }
  if (cur) lines.push(cur);
  return lines;
}
/** Maior fonte em que a frase cabe na largura, em até `maxLines` linhas. */
function fit(g: G, text: string, maxW: number, maxLines: number, size: number, min: number) {
  let lines: string[] = [];
  for (; size >= min; size -= 2) {
    g.font = `800 ${size}px ${BALLOON_FONT}`;
    lines = wrapWords(g, text, maxW);
    if (lines.length <= maxLines && lines.every((l) => g.measureText(l).width <= maxW * 1.04)) break;
  }
  size = Math.max(size, min);
  g.font = `800 ${size}px ${BALLOON_FONT}`;
  return { size, lines };
}
/** Escreve uma linha letra por letra, com um tremidinho de mão (determinístico). */
function handLine(g: G, line: string, cx: number, y: number, size: number, seed: number, wob: number, draw: (ch: string) => void) {
  const full = g.measureText(line).width;
  const chars = [...line];
  const adv = chars.map((c) => g.measureText(c).width);
  const sum = adv.reduce((a, b) => a + b, 0) || 1;
  const k = full / sum;
  let x = cx - full / 2;
  chars.forEach((ch, i) => {
    const a = adv[i] * k;
    if (ch !== " ") {
      g.save();
      g.translate(x + a / 2, y + (rand(seed + i * 1.7) - 0.5) * size * 0.07 * wob + Math.sin(i * 0.8 + seed) * size * 0.025 * wob);
      g.rotate((rand(seed + i * 2.3) - 0.5) * 0.12 * wob);
      draw(ch);
      g.restore();
    }
    x += a;
  });
}

interface TextMeta { lines: [number, number, number, number][] } // por linha: x0, x1, y0, y1 (pixels da peça)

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
/** Ciclo atual (n = índice da frase; -1 antes da primeira inspiração) e o começo de qualquer ciclo. */
function cycles(f: Frame) {
  const { starts, period } = breathCycles(f);
  let n = -1;
  for (let i = 0; i < starts.length && starts[i] <= f.t; i++) n = i;
  const at = (k: number) => (k >= 0 && k < starts.length ? starts[k] : k < 0 ? (starts[0] ?? 0) + k * period : starts[starts.length - 1] + (k - starts.length + 1) * period);
  return { n, P: period, at };
}

// =====================================================================================
// BOLHAS
// =====================================================================================

const bubbleD = (w: number, h: number) => Math.round(Math.min(w * 0.72, h * 0.36, 340));

/** Película da bolha (interferência em filme fino): cores do arco-íris girando, mais grossa embaixo. */
function filmPaint(seed: number, shift = 0, withShine = false): Paint {
  return function* (g, cw, _ch, d) {
    const S = g.canvas.width;
    g.setTransform(1, 0, 0, 1, 0, 0);
    const img = g.createImageData(S, S);
    const dd = img.data;
    const c = S / 2;
    const R = S / 2 - 1;
    const lim = (1 + 1.5 / R) ** 2;
    for (let y = 0; y < S; y++) {
      const ny = (y + 0.5 - c) / R;
      for (let x = 0; x < S; x++) {
        const nx = (x + 0.5 - c) / R;
        const r2 = nx * nx + ny * ny;
        if (r2 >= lim) continue;
        const r = Math.sqrt(r2);
        const z = Math.sqrt(Math.max(0, 1 - r2));
        const q = fbm(nx * 1.2 + 9 + shift, ny * 1.2 + 5 - shift * 0.6, 256, 256, 3, seed);
        const sw = fbm(nx * 2.1 + q * 2.6 + 13, ny * 2.1 + q * 1.8 + 7, 256, 256, 3, seed + 5);
        const th = Math.max(0, 0.5 + 0.34 * ny + 0.62 * (sw - 0.5) + 0.05 * Math.sin(ny * 12 + q * 7));
        const te = th * (0.72 + 0.28 * z) * 3.4 * Math.PI;
        const sr = Math.sin(te) ** 2;
        const sg = Math.sin(te / 0.8) ** 2;
        const sb = Math.sin(te / 0.66) ** 2;
        const env = 0.8 + 0.2 * clamp01(0.5 - ny * 0.7);
        const mx = Math.max(sr, sg, sb);
        let a = 0.03 + 0.5 * (1 - z) ** 2.6 + 0.11 * mx;
        a *= 0.25 + 0.75 * clamp01(th / 0.16); // filme fininho (preto) quase some
        a *= clamp01((1 - r) * R + 0.6);
        const i = (y * S + x) * 4;
        dd[i] = (0.22 + 0.78 * sr) * env * 255;
        dd[i + 1] = (0.22 + 0.78 * sg) * env * 255;
        dd[i + 2] = (0.25 + 0.75 * sb) * env * 255;
        dd[i + 3] = Math.min(1, a) * 255;
      }
      if (y % 12 === 11) yield;
    }
    g.putImageData(img, 0, 0);
    if (withShine) {
      g.setTransform(d, 0, 0, d, 0, 0);
      shinePaint(g, cw);
    }
  };
}

function panes(g: G, x: number, y: number, ww: number, hh: number, rot: number, a: number) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  const gap = ww * 0.07;
  const pw = (ww - gap) / 2;
  const ph = (hh - gap) / 2;
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 2; j++) {
      const px = -ww / 2 + i * (pw + gap);
      const py = -hh / 2 + j * (ph + gap);
      const b = pw * 0.12; // vidro curvo: lados abaulados
      g.beginPath();
      g.moveTo(px, py);
      g.quadraticCurveTo(px + pw / 2, py - b, px + pw, py);
      g.quadraticCurveTo(px + pw + b, py + ph / 2, px + pw, py + ph);
      g.quadraticCurveTo(px + pw / 2, py + ph + b, px, py + ph);
      g.quadraticCurveTo(px - b, py + ph / 2, px, py);
      const lg = g.createLinearGradient(px, py, px + pw * 0.6, py + ph);
      lg.addColorStop(0, `rgba(255,255,255,${a})`);
      lg.addColorStop(1, `rgba(255,255,255,${a * 0.3})`);
      g.fillStyle = lg;
      g.fill();
    }
  }
  g.restore();
}

/** Brilhos da bolha: borda acesa, reflexo de janela, arco do céu e ponto de sol (por cima da película). */
function shinePaint(g: G, D: number) {
  const c = D / 2;
  const R = D / 2 - 0.6;
  const rg = g.createRadialGradient(c, c, R * 0.78, c, c, R);
  rg.addColorStop(0, "rgba(255,255,255,0)");
  rg.addColorStop(0.7, "rgba(255,255,255,0.04)");
  rg.addColorStop(0.93, "rgba(255,255,255,0.2)");
  rg.addColorStop(1, "rgba(255,255,255,0.5)");
  g.fillStyle = rg;
  g.beginPath();
  g.arc(c, c, R, 0, TAU);
  g.fill();
  g.save();
  g.beginPath();
  g.arc(c, c, R, 0, TAU);
  g.clip();
  panes(g, c - R * 0.44, c - R * 0.46, R * 0.36, R * 0.28, -0.5, 0.75);
  panes(g, c + R * 0.52, c + R * 0.5, R * 0.15, R * 0.11, -0.5, 0.28);
  g.lineCap = "round";
  g.strokeStyle = "rgba(255,255,255,0.22)";
  g.lineWidth = R * 0.05;
  g.beginPath();
  g.arc(c, c, R * 0.88, -1.15, -0.3);
  g.stroke();
  g.strokeStyle = "rgba(255,240,220,0.12)";
  g.lineWidth = R * 0.08;
  g.beginPath();
  g.arc(c, c, R * 0.86, 1.9, 2.6);
  g.stroke();
  const sp = g.createRadialGradient(c - R * 0.12, c - R * 0.62, 0, c - R * 0.12, c - R * 0.62, R * 0.09);
  sp.addColorStop(0, "rgba(255,255,255,0.95)");
  sp.addColorStop(0.35, "rgba(255,250,235,0.6)");
  sp.addColorStop(1, "rgba(255,250,235,0)");
  g.fillStyle = sp;
  g.fillRect(c - R * 0.25, c - R * 0.75, R * 0.26, R * 0.26);
  g.restore();
  g.strokeStyle = "rgba(255,255,255,0.45)";
  g.lineWidth = 1;
  g.beginPath();
  g.arc(c, c, R - 0.5, 0, TAU);
  g.stroke();
}

/** Frase da bolha: branca, gorda, com contorno escuro macio. */
function bubbleTextPaint(text: string): Paint {
  return (g, cw, ch) => {
    const { size, lines } = fit(g, text, cw * 0.84, 3, 36, 22);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineJoin = "round";
    const lh = size * 1.1;
    const y0 = ch / 2 - ((lines.length - 1) * lh) / 2;
    // contorno escuro macio (camadas de traço, mais largas e mais fracas por fora)
    for (const [lw, a] of [[0.5, 0.07], [0.36, 0.1], [0.24, 0.18], [0.14, 0.3]]) {
      g.strokeStyle = `rgba(15,30,55,${a})`;
      g.lineWidth = size * lw;
      lines.forEach((l, i) => g.strokeText(l, cw / 2, y0 + i * lh + 1));
    }
    lines.forEach((l, i) => {
      g.fillStyle = "rgba(255,255,255,0.98)";
      g.fillText(l, cw / 2, y0 + i * lh);
    });
  };
}

/** Jardim ensolarado fora de foco: céu claro, sol, folhagem e flores em bokeh. */
function gardenPaint(hq: number): Paint {
  return function* (g, W, H) {
    const sk = tint(205, hq, 0.3, -45, 45);
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, hsla(sk + 8, 46, 24, 1));
    sky.addColorStop(0.13, hsla(sk + 4, 48, 38, 1));
    sky.addColorStop(0.36, hsla(sk, 50, 56, 1));
    sky.addColorStop(0.54, hsla(sk - 12, 42, 67, 1));
    sky.addColorStop(0.64, hsla(46, 62, 72, 1));
    sky.addColorStop(0.76, hsla(92, 32, 40, 1));
    sky.addColorStop(1, hsla(118, 36, 12, 1));
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "lighter";
    spr(g, haze(44, 100, 78), W * 0.86, H * 0.25, W * 0.95, W * 0.95, 0.5);
    g.globalCompositeOperation = "source-over";
    // nuvenzinhas desfocadas
    for (let i = 0; i < 6; i++) spr(g, disc(sk - 10, 30, 90), W * rand(i + 11.3), H * (0.3 + rand(i + 12.1) * 0.18), W * (0.25 + rand(i + 3.7) * 0.2), H * 0.035, 0.22);
    yield;
    // copas das árvores ao longe (desfocadas), depois folhagem mais perto e mais escura
    for (let i = 0; i < 46; i++) {
      const k = i / 46;
      const x = W * (rand(i + 21.7) * 1.2 - 0.1);
      const y = H * (0.6 + k * 0.3 + (rand(i + 22.9) - 0.5) * 0.05);
      const r = W * (0.09 + rand(i + 23.3) * 0.12) * (1 + k * 0.6);
      spr(g, disc(92 + rand(i + 24.1) * 40, 30 + rand(i + 25.3) * 20, 34 - k * 22 + rand(i + 26.1) * 10), x, y, r, r * 0.8, 0.9);
      if (i % 10 === 9) yield;
    }
    yield;
    // folhas iluminadas pelo sol (bokeh amarelo-verde) e flores (na cor escolhida, brancas e amarelas)
    for (let i = 0; i < 34; i++) {
      const x = W * rand(i + 31.1);
      const y = H * (0.58 + rand(i + 32.3) * 0.24);
      const r = W * (0.015 + rand(i + 33.7) ** 2 * 0.05);
      spr(g, bokeh(70 + rand(i + 34.1) * 25, 70, 62), x, y, r, r, 0.35 + rand(i + 35.3) * 0.35);
    }
    for (let i = 0; i < 26; i++) {
      const x = W * rand(i + 41.9);
      const y = H * (0.66 + rand(i + 42.3) * 0.3);
      const r = W * (0.012 + rand(i + 43.1) ** 2 * 0.045) * (0.7 + (y / H - 0.6));
      const kind = i % 3;
      const hh = kind === 0 ? hq : kind === 1 ? 48 : hq + 30;
      spr(g, bokeh(hh, kind === 1 ? 90 : 75, kind === 2 ? 88 : 66), x, y, r, r, 0.45 + rand(i + 44.9) * 0.4);
    }
    // brilhos de sol no ar perto do sol
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < 12; i++) {
      const a = rand(i + 51.7) * TAU;
      const rr = W * (0.1 + rand(i + 52.1) * 0.45);
      const r = W * (0.01 + rand(i + 53.3) * 0.035);
      spr(g, bokeh(44 + rand(i + 54.1) * 20, 80, 78), W * 0.86 + Math.cos(a) * rr, H * 0.25 + Math.sin(a) * rr * 0.8, r, r, 0.12 + rand(i + 55.3) * 0.15);
    }
    g.globalCompositeOperation = "source-over";
    yield;
    // capim desfocado bem na frente
    for (let i = 0; i < 26; i++) {
      const x = W * rand(i + 61.3);
      const len = H * (0.06 + rand(i + 62.9) * 0.1);
      const lean = (rand(i + 63.1) - 0.5) * W * 0.12;
      g.strokeStyle = hsla(100 + rand(i + 64.7) * 20, 35, 8 + rand(i + 65.3) * 8, 0.8);
      g.lineWidth = 3 + rand(i + 66.1) * 6;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(x, H + 4);
      g.quadraticCurveTo(x + lean * 0.3, H - len * 0.6, x + lean, H - len);
      g.stroke();
    }
    uiShade(g, W, H, 0.4, 0.3);
  };
}

const gardenJob = (hq: number, w: number, h: number, d: number) => job(`garden|${hq}`, w, h, d, gardenPaint(hq));

/** Bolha grande (película girando de leve + brilhos), em escala `sc`. */
function drawBubble(ctx: G, film: Job | null, flow: Job | null, k: number, shine: Job, x: number, y: number, D: number, sc: number, rot: number, a: number) {
  if (a <= 0.01) return;
  const s = D * sc;
  if (film && flow && Math.abs(sc - 1) < 1e-3) {
    // no tamanho certo: duas películas prontas se misturando (1:1, barato) = cores escorrendo
    put(ctx, film, x - D / 2, y - D / 2, a * (1 - k));
    put(ctx, flow, x - D / 2, y - D / 2, a * k);
  } else if (film) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, a);
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.drawImage(film.c, -s / 2, -s / 2, s, s);
    ctx.restore();
    ctx.globalAlpha = 1;
  }
  if (Math.abs(sc - 1) < 1e-3) put(ctx, shine, x - D / 2, y - D / 2, a);
  else spr(ctx, shine.c, x, y, s / 2, s / 2, a);
}

/** Carinho — Bolhas de sabão com frases. */
export function careBubbles(f: Frame) {
  const { ctx, w, h, t, breath, hue } = f;
  tick(t);
  const d = dens(ctx);
  const hq = qh(hue);
  backdrop(ctx, "garden", gardenJob(hq, w, h, d), t, "#1d2a3a");

  // O sol respira.
  ctx.globalCompositeOperation = "lighter";
  light(ctx, haze(46, 100, 80), w * 0.86, h * 0.25, w * (0.18 + 0.04 * breath), 0.1 + 0.14 * breath);
  ctx.globalCompositeOperation = "source-over";

  const D = bubbleD(w, h);
  const film = run(job("film|a", D, D, d, filmPaint(17)), false);
  const flow = film ? run(job("film|b", D, D, d, filmPaint(17, 0.45)), false) : null;
  const fk = 0.5 - 0.5 * Math.cos(t * 0.45);
  const shine = lazy("shine", D, D, d, (g) => shinePaint(g, D));
  const tinyFilm = run(job("film|s", 72, 72, 1.5, filmPaint(29, 0, true)), false);

  // Bolhinhas pequenas subindo ao fundo.
  if (tinyFilm) {
    for (let i = 0; i < 8; i++) {
      const life = (t * (0.022 + rand(i + 140) * 0.02) + rand(i + 141)) % 1;
      const x = w * (0.06 + rand(i + 142) * 0.88) + Math.sin(t * 0.6 + i * 1.3) * w * 0.03;
      const y = h * (0.82 - life * 0.66);
      const s = 12 + rand(i + 143) * 26;
      const a = sm(0, 0.12, life) * (1 - sm(0.82, 1, life)) * 0.9;
      spr(ctx, tinyFilm.c, x, y, s / 2, s / 2, a);
    }
  }

  // As bolhas com frases: a nova sobe até o meio; a anterior sobe para o lado, menor, e estoura.
  const { n, P, at } = cycles(f);
  for (const k of [n - 1, n]) {
    if (k < 0 || !shine) continue;
    const u = (t - at(k)) / P;
    if (u < 0) continue;
    const side = k % 2 ? 1 : -1;
    const sway = Math.sin(t * 0.7 + k * 2.1) * w * 0.014;
    const bob = Math.sin(t * 1.1 + k) * h * 0.005;
    let x: number;
    let y: number;
    let sc: number;
    let ta: number;
    let a = 1;
    let pop = 0;
    if (u < 1) {
      const e = eo((u - 0.04) / 0.36);
      y = lerp(h * 1.2, h * 0.47, e) - h * 0.025 * sm(0.4, 1, u) + bob * e;
      x = w * 0.5 + sway * e;
      sc = 1;
      ta = sm(h * 0.74, h * 0.62, y);
    } else {
      const z = (u - 1) / 0.75;
      if (z >= 1.25) continue;
      const k2 = 1 - (1 - clamp01(z / 0.92)) ** 2;
      y = lerp(h * 0.445, h * 0.23, k2) + bob;
      x = w * 0.5 + side * w * 0.22 * k2 + sway;
      sc = lerp(1, 0.48, k2) * (1 + 0.012 * breath);
      ta = 1 - sm(0, 0.28, z);
      pop = sm(0.92, 1, z);
      a = 1 - pop;
    }
    const rot = 0.35 * Math.sin(t * 0.23 + k * 1.7);
    drawBubble(ctx, film, flow, fk, shine, x, y, D, sc * (1 + 0.1 * pop), rot, a);
    // brilho do sol na bolha (respira)
    ctx.globalCompositeOperation = "lighter";
    const R = (D * sc) / 2;
    light(ctx, glowSprite(50, 100, 90), x - R * 0.12, y - R * 0.62, R * (0.16 + 0.06 * breath), (0.35 + 0.35 * breath) * a);
    // estouro: gotinhas brilhando que se espalham
    if (pop > 0 || (u >= 1 && (u - 1) / 0.75 >= 1)) {
      const sp = clamp01(((u - 1) / 0.75 - 0.92) / 0.33);
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * TAU + rand(k * 3.1 + i) * 0.5;
        const rr = R * (0.9 + sp * 0.7 * (0.6 + rand(k + i * 1.3) * 0.6));
        light(ctx, glowSprite(40 + i * 30, 85, 85), x + Math.cos(ang) * rr, y + Math.sin(ang) * rr + sp * sp * 12, 3 + 3 * (1 - sp), (1 - sp) * 0.9);
      }
    }
    ctx.globalCompositeOperation = "source-over";
    if (ta > 0.01 && a > 0.01) {
      const tj = run(job(`btext|${phrase(k)}|${fontsOk()}`, D * 0.86, D * 0.62, d, bubbleTextPaint(phrase(k))), true)!;
      if (Math.abs(sc - 1) < 1e-3) put(ctx, tj, x - D * 0.43, y - D * 0.31 + D * 0.02, ta * a);
      else spr(ctx, tj.c, x, y + D * 0.02 * sc, D * 0.43 * sc, D * 0.31 * sc, ta * a);
    }
  }

  // Pólen e brilhos no ar.
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 10; i++) {
    const life = (t * (0.012 + rand(i + 170) * 0.015) + rand(i + 171)) % 1;
    const x = rand(i + 172) * w + Math.sin(t * 0.3 + i * 1.7) * 16;
    const y = h * (0.7 - life * 0.55);
    const tw = 0.6 + 0.4 * Math.sin(t * (1 + rand(i + 173) * 2) + i);
    light(ctx, glowSprite(50, 90, 92), x, y, 1.8 + rand(i + 174) * 2.4, Math.sin(life * Math.PI) * tw * (0.4 + 0.3 * breath));
  }
  ctx.globalCompositeOperation = "source-over";

  // Adianta o que vem: frase da próxima bolha e o fundo da próxima cor.
  for (const k of [n, n + 1]) if (k >= 0 && spent < BUDGET) run(job(`btext|${phrase(k)}|${fontsOk()}`, D * 0.86, D * 0.62, d, bubbleTextPaint(phrase(k))), false);
  prewarm(hue, (h2) => gardenJob(h2, w, h, d));
}

// =====================================================================================
// AREIA
// =====================================================================================

const HZ = 0.34; // horizonte
const SHORE = 0.53; // beira d'água
const WET = 0.765; // fim da areia molhada
const SUNX = 0.7;
const TXT_Y = 0.635; // centro da frase
const TXT_H = 0.17;
const PEAK = 0.755; // até onde a onda grande chega

/** Pôr do sol na praia: céu, sol, mar com caminho de luz, areia molhada espelhando o céu, areia seca. */
function beachPaint(hq: number): Paint {
  return function* (g, W, H) {
    const sk = tint(26, hq, 0.35, -60, 40);
    const hi = tint(252, hq, 0.3, -60, 60);
    const hz = H * HZ;
    const sky = g.createLinearGradient(0, 0, 0, hz);
    sky.addColorStop(0, hsla(hi, 42, 13, 1));
    sky.addColorStop(0.32, hsla(hi + 22, 32, 25, 1));
    sky.addColorStop(0.6, hsla(sk - 28, 42, 44, 1));
    sky.addColorStop(0.84, hsla(sk - 6, 72, 60, 1));
    sky.addColorStop(1, hsla(sk + 12, 92, 73, 1));
    g.fillStyle = sky;
    g.fillRect(0, 0, W, hz + 1);
    g.globalCompositeOperation = "lighter";
    spr(g, haze(sk + 10, 100, 70), W * SUNX, hz, W * 0.75, H * 0.2, 0.55);
    g.globalCompositeOperation = "source-over";
    // nuvens finas, compridas, acesas por baixo
    for (let i = 0; i < 9; i++) {
      const y = hz * (0.38 + rand(i + 1.3) * 0.5);
      const x = W * rand(i + 2.7);
      const cw = W * (0.35 + rand(i + 3.1) * 0.5);
      const ch = H * (0.006 + rand(i + 4.9) * 0.01);
      const lit = (y / hz) ** 2;
      spr(g, disc(sk - 30 + lit * 25, 40 + lit * 40, 30 + lit * 32), x, y, cw / 2, ch, 0.55);
      spr(g, disc(sk + 8, 90, 70), x, y + ch * 0.6, cw * 0.4, ch * 0.45, 0.35 * lit);
    }
    yield;
    // sol meio mergulhado
    const sr = W * 0.06;
    g.save();
    g.beginPath();
    g.rect(0, 0, W, hz);
    g.clip();
    const sd = g.createRadialGradient(W * SUNX, hz, 0, W * SUNX, hz, sr);
    sd.addColorStop(0, "rgba(255,250,230,1)");
    sd.addColorStop(0.7, hsla(sk + 22, 100, 80, 1));
    sd.addColorStop(1, hsla(sk + 12, 100, 68, 0.9));
    g.fillStyle = sd;
    g.beginPath();
    g.arc(W * SUNX, hz + sr * 0.15, sr, 0, TAU);
    g.fill();
    g.restore();
    // mar
    const sea0 = hz;
    const sea1 = H * SHORE;
    const sea = g.createLinearGradient(0, sea0, 0, sea1);
    sea.addColorStop(0, hsla(sk + 6, 55, 58, 1));
    sea.addColorStop(0.12, hsla(sk - 20, 35, 42, 1));
    sea.addColorStop(0.6, hsla(hueNear(205, hi) * 0.4 + 205 * 0.6, 26, 30, 1));
    sea.addColorStop(1, hsla(195, 22, 40, 1));
    g.fillStyle = sea;
    g.fillRect(0, sea0, W, sea1 - sea0 + 1);
    // ondulações (linhas mais claras e mais escuras, mais espaçadas perto de nós)
    for (let i = 0; i < 70; i++) {
      const k = (i + rand(i + 5.5)) / 70;
      const y = sea0 + (sea1 - sea0) * k ** 1.6;
      const n = 2 + Math.floor(rand(i + 6.1) * 4);
      for (let s = 0; s < n; s++) {
        const x = W * rand(i * 7 + s + 7.3);
        const len = W * (0.05 + rand(i * 5 + s + 8.1) * 0.3) * (0.5 + k);
        g.fillStyle = rand(i * 3 + s) > 0.45 ? hsla(sk + 5, 60, 72, 0.08 + 0.1 * (1 - k)) : hsla(220, 30, 15, 0.14);
        g.fillRect(x - len / 2, y, len, 0.6 + k * 1.6);
      }
    }
    // caminho de luz do sol no mar
    for (let i = 0; i < 160; i++) {
      const k = rand(i + 9.9) ** 1.3;
      const y = sea0 + (sea1 - sea0) * k;
      const spread = W * (0.015 + 0.12 * k);
      const x = W * SUNX + (rand(i + 10.3) + rand(i + 11.9) - 1) * spread;
      const len = 3 + k * 16 * rand(i + 12.7);
      g.fillStyle = hsla(sk + 20, 100, 82, (0.25 + 0.5 * rand(i + 13.1)) * (1 - k * 0.5));
      g.fillRect(x - len / 2, y, len, 0.7 + k * 1.2);
    }
    yield;
    // areia molhada: base + reflexo do céu + rastro do sol
    const wet0 = sea1;
    const wet1 = H * WET;
    const wg = g.createLinearGradient(0, wet0, 0, wet1);
    wg.addColorStop(0, hsla(sk - 4, 40, 50, 1));
    wg.addColorStop(0.45, hsla(sk - 2, 34, 44, 1));
    wg.addColorStop(1, hsla(28, 32, 38, 1));
    g.fillStyle = wg;
    g.fillRect(0, wet0, W, wet1 - wet0 + 1);
    const refl = g.createLinearGradient(0, wet0, 0, wet1);
    refl.addColorStop(0, hsla(sk + 12, 90, 72, 0.45));
    refl.addColorStop(0.35, hsla(sk - 10, 60, 56, 0.22));
    refl.addColorStop(1, hsla(hi + 22, 30, 30, 0.15));
    g.fillStyle = refl;
    g.fillRect(0, wet0, W, wet1 - wet0 + 1);
    g.globalCompositeOperation = "lighter";
    spr(g, haze(sk + 15, 100, 70), W * SUNX, wet0 + (wet1 - wet0) * 0.25, W * 0.12, (wet1 - wet0) * 0.55, 0.5);
    spr(g, haze(sk + 15, 100, 75), W * SUNX, wet0 + 4, W * 0.3, H * 0.02, 0.35);
    g.globalCompositeOperation = "source-over";
    // marquinhas de água e brilho (faixas finas horizontais)
    for (let i = 0; i < 60; i++) {
      const y = wet0 + (wet1 - wet0) * rand(i + 14.3);
      const x = W * rand(i + 15.1);
      const len = W * (0.04 + rand(i + 16.7) * 0.2);
      g.fillStyle = rand(i + 17.3) > 0.5 ? hsla(sk + 10, 80, 75, 0.06) : hsla(25, 40, 20, 0.07);
      g.fillRect(x - len / 2, y, len, 1 + rand(i + 18.1) * 1.5);
    }
    grainFill(g, 0, wet0, W, wet1 - wet0, 0.05);
    // a água rasa se mistura à areia na beira (sem linha dura)
    const sb = g.createLinearGradient(0, wet0 - H * 0.012, 0, wet0 + H * 0.04);
    sb.addColorStop(0, hsla(195, 22, 40, 0));
    sb.addColorStop(0.25, hsla(195, 20, 44, 0.75));
    sb.addColorStop(0.55, hsla(sk, 40, 58, 0.35));
    sb.addColorStop(1, hsla(sk, 40, 58, 0));
    g.fillStyle = sb;
    g.fillRect(0, wet0 - H * 0.012, W, H * 0.052);
    yield;
    // areia seca: mais clara e fosca, com ondinhas de vento; perto de nós na sombra
    const dg = g.createLinearGradient(0, wet1, 0, H);
    dg.addColorStop(0, hsla(32, 42, 52, 1));
    dg.addColorStop(0.3, hsla(30, 36, 38, 1));
    dg.addColorStop(1, hsla(24, 30, 16, 1));
    g.fillStyle = dg;
    g.beginPath();
    g.moveTo(0, wet1);
    for (let x = 0; x <= W; x += 6) g.lineTo(x, wet1 + Math.sin(x * 0.02 + 1) * 3 + (fbm(x * 0.01, 0.3, 256, 256, 2, 4) - 0.5) * 10);
    g.lineTo(W, H);
    g.lineTo(0, H);
    g.closePath();
    g.fill();
    // linha da maré (espuma seca)
    g.strokeStyle = "rgba(255,240,220,0.18)";
    g.lineWidth = 1.2;
    g.beginPath();
    for (let x = 0; x <= W; x += 6) {
      const y = wet1 + Math.sin(x * 0.02 + 1) * 3 + (fbm(x * 0.01, 0.3, 256, 256, 2, 4) - 0.5) * 10 - 1;
      if (x) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();
    for (let i = 0; i < 26; i++) {
      const y = wet1 + (H - wet1) * (0.05 + rand(i + 19.9) * 0.9);
      const x = W * rand(i + 20.3);
      const len = W * (0.1 + rand(i + 21.1) * 0.3);
      g.strokeStyle = "rgba(255,225,190,0.07)";
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(x - len / 2, y);
      g.quadraticCurveTo(x, y - 4, x + len / 2, y);
      g.stroke();
      g.strokeStyle = "rgba(40,20,10,0.1)";
      g.beginPath();
      g.moveTo(x - len / 2, y + 2);
      g.quadraticCurveTo(x, y - 2, x + len / 2, y + 2);
      g.stroke();
    }
    grainFill(g, 0, wet1, W, H - wet1, 0.08);
    uiShade(g, W, H, 0.3, 0.42);
  };
}
const beachJob = (hq: number, w: number, h: number, d: number) => job(`beach|${hq}`, w, h, d, beachPaint(hq));

/** Onda: lâmina de água translúcida com renda de espuma, e a borda de espuma na frente (embaixo). */
function wavePaint(): Paint {
  return function* (g) {
    const W = g.canvas.width;
    const H = g.canvas.height;
    g.setTransform(1, 0, 0, 1, 0, 0);
    const img = g.createImageData(W, H);
    const dd = img.data;
    const edge = new Float32Array(W);
    for (let x = 0; x < W; x++) {
      const u = x / W;
      edge[x] = 0.86 + 0.1 * (fbm(u * 4 + 2, 0.5, 256, 256, 3, 61) - 0.5) + 0.01 * Math.sin(u * 37);
    }
    const sc = H / 0.28; // pixels por "altura de tela"
    for (let y = 0; y < H; y++) {
      const v = (y + 0.5) / H;
      for (let x = 0; x < W; x++) {
        const dv = v - edge[x];
        if (dv > 0.035) continue;
        const X = x / sc;
        const Y = y / sc;
        const n = fbm(X * 9 + 3, Y * 24 + 1, 256, 256, 3, 70);
        const lace = 1 - sm(0, 0.055, Math.abs(n - 0.5));
        const near = sm(-0.45, -0.02, dv);
        const band = sm(-0.045, -0.012, dv) * (1 - sm(-0.004, 0.008, dv));
        const n2 = fbm(X * 30 + 5, Y * 60, 256, 256, 2, 80);
        const foam = clamp01(lace * near * 0.75 + band * (0.55 + 0.6 * n2));
        const sheet = sm(0.0, 0.4, v) * (dv < 0 ? 1 : 1 - sm(0, 0.035, dv));
        const wa = (dv < 0 ? 0.2 + 0.12 * near : 0.18) * sheet;
        const fa = foam * sm(0.02, 0.3, v);
        const a = 1 - (1 - wa) * (1 - fa);
        if (a < 0.004) continue;
        const i = (y * W + x) * 4;
        const wr = dv < 0 ? 190 : 70;
        const wg = dv < 0 ? 218 : 55;
        const wb = dv < 0 ? 222 : 45;
        dd[i] = (wr * wa * (1 - fa) + 252 * fa) / a;
        dd[i + 1] = (wg * wa * (1 - fa) + 250 * fa) / a;
        dd[i + 2] = (wb * wa * (1 - fa) + 244 * fa) / a;
        dd[i + 3] = a * 255;
      }
      if (y % 8 === 7) yield;
    }
    g.putImageData(img, 0, 0);
  };
}

/** Frase escrita na areia: sulco com sombra em cima e borda acesa embaixo, em perspectiva (achatada). */
function sandTextPaint(text: string, blurred: boolean): Paint {
  return (g, cw, ch, d) => {
    const sq = 0.7;
    const { size, lines } = fit(g, text, cw * 0.84, 2, 56, 32);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineJoin = "round";
    const lh = size * 1.06;
    const ys = lines.map((_, i) => (i - (lines.length - 1) / 2) * lh);
    const meta: TextMeta = { lines: [] };
    const draw = (dx: number, dy: number, style: string, stroke = 0) => {
      lines.forEach((l, i) => {
        g.save();
        g.translate(cw / 2, ch / 2);
        g.scale(1, sq);
        g.rotate(-0.025);
        handLine(g, l, 0, ys[i], size, 11 + i * 37 + text.length, 1, (c) => {
          if (stroke) {
            g.strokeStyle = style;
            g.lineWidth = stroke;
            g.strokeText(c, dx, dy);
          } else {
            g.fillStyle = style;
            g.fillText(c, dx, dy);
          }
        });
        g.restore();
      });
    };
    draw(0, 0, "rgba(255,228,190,0.12)", size * 0.26); // areia empurrada para os lados, pegando luz
    draw(0, 2.6, "rgba(255,236,200,0.6)"); // parede de baixo do sulco, acesa
    draw(0, -1.8, "rgba(50,26,14,0.6)"); // parede de cima, na sombra
    draw(0, 0.3, "hsla(24, 40%, 22%, 0.82)"); // fundo do sulco (úmido, escuro)
    draw(0, -0.6, "rgba(30,15,8,0.25)");
    lines.forEach((l, i) => {
      const lw = g.measureText(l).width;
      const top = i === 0 ? 0 : ch / 2 + ((ys[i - 1] + ys[i]) / 2) * sq;
      const bot = i === lines.length - 1 ? ch : ch / 2 + ((ys[i] + ys[i + 1]) / 2) * sq;
      meta.lines.push([Math.floor((cw / 2 - lw / 2 - size * 0.15) * d), Math.ceil((cw / 2 + lw / 2 + size * 0.15) * d), Math.floor(top * d), Math.ceil(bot * d)]);
    });
    if (blurred) {
      // versão "lavada" (borrada) para o rastro que a onda deixa
      const c = g.canvas;
      const s = newCanvas(c.width / 6, c.height / 6);
      const sg = s.getContext("2d")!;
      sg.drawImage(c, 0, 0, s.width, s.height);
      g.save();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, c.width, c.height);
      g.imageSmoothingQuality = "high";
      g.drawImage(s, 0, 0, c.width, c.height);
      g.restore();
    }
    textMeta = meta;
  };
}
let textMeta: TextMeta | null = null;
function sandText(text: string, w: number, h: number, d: number, blurred: boolean, force: boolean) {
  textMeta = null;
  const j = job(`stext|${text}|${blurred}|${fontsOk()}`, w * 0.94, h * TXT_H, d, sandTextPaint(text, blurred));
  if (textMeta) j.meta = textMeta;
  return run(j, force);
}

/** Carinho — Frase escrita na areia da praia, apagada pela onda a cada respiração. */
export function careSand(f: Frame) {
  const { ctx, w, h, t, breath, hue } = f;
  tick(t);
  const d = dens(ctx);
  const hq = qh(hue);
  const sk = tint(26, hq, 0.35, -60, 40);
  backdrop(ctx, "beach", beachJob(hq, w, h, d), t, "#1c1420");

  // Sol que respira e brilhos no mar.
  ctx.globalCompositeOperation = "lighter";
  light(ctx, haze(sk + 12, 100, 74), w * SUNX, h * HZ, w * (0.22 + 0.05 * breath), 0.18 + 0.14 * breath);
  const g0 = h * HZ;
  const g1 = h * SHORE;
  for (let i = 0; i < 26; i++) {
    const k = rand(i + 200.3) ** 1.2;
    const tw = Math.sin(t * (1.6 + rand(i + 201.1) * 2.5) + i * 2.1);
    if (tw < 0.3) continue;
    const y = g0 + (g1 - g0) * k;
    const x = w * SUNX + (rand(i + 202.7) + rand(i + 203.3) - 1) * w * (0.02 + 0.1 * k) + Math.sin(t * 0.5 + i) * 3;
    light(ctx, glowSprite(sk + 20, 85, 92), x, y, 2 + 4 * k, (tw - 0.3) * (0.6 + 0.4 * breath));
  }
  ctx.globalCompositeOperation = "source-over";

  const { n, P, at } = cycles(f);
  const tx = w * 0.03;
  const ty = h * (TXT_Y - TXT_H / 2);
  const tTop = h * (TXT_Y - TXT_H * 0.3);
  const tBot = h * (TXT_Y + TXT_H * 0.3);

  // Onda grande do ciclo (do ciclo 1 em diante): sobe, cobre a frase antiga e volta.
  const wash = (k: number) => {
    if (k < 1) return null;
    const wp = (t - (at(k) - 0.1 * P)) / (0.36 * P);
    if (wp < 0 || wp > 1) return { wp, edge: h * SHORE, a: 0, cover: wp > 1 ? 1 : 0 };
    const up = wp < 0.3 ? 1 - (1 - wp / 0.3) ** 2.2 : 1 - eio((wp - 0.3) / 0.7);
    const edge = h * (SHORE + (PEAK - SHORE) * up);
    const reach = h * (SHORE + (PEAK - SHORE) * (wp < 0.3 ? up : 1));
    return { wp, edge, a: 1 - sm(0.5, 1, wp) * 0.9, cover: sm(tTop, tBot, reach) };
  };
  const cur = wash(n);
  const next = wash(n + 1);

  // Frases: a atual (desenhando-se) e a anterior (sendo apagada pela onda).
  const drawPhrase = (k: number, reveal: number, alpha: number) => {
    if (k < 0 || alpha <= 0.01 || reveal <= 0) return;
    const j = sandText(phrase(k), w, h, d, false, true)!;
    const meta = j.meta;
    if (!meta || reveal >= 1) {
      put(ctx, j, tx, ty, alpha);
      return;
    }
    const tot = meta.lines.reduce((s, l) => s + (l[1] - l[0]), 0);
    let left = reveal * tot;
    for (const [x0, x1, y0, y1] of meta.lines) {
      const lw = x1 - x0;
      const part = Math.min(lw, left);
      left -= part;
      if (part <= 0) break;
      putPart(ctx, j, 0, y0, x0 + Math.round(part), y1 - y0, tx, ty, alpha);
      if (part < lw) {
        // a ponta do dedo: um brilhinho úmido onde a letra está nascendo
        ctx.globalCompositeOperation = "lighter";
        light(ctx, glowSprite(sk + 25, 70, 88), tx + (x0 + part) / j.d, ty + (y0 + y1) / 2 / j.d, 9, 0.5);
        ctx.globalCompositeOperation = "source-over";
      }
    }
  };
  if (n >= 0) {
    const s = at(n) + (n === 0 ? 0.06 : 0.2) * P;
    const reveal = clamp01((t - s) / (0.26 * P));
    const erased = next ? next.cover : 0;
    drawPhrase(n, reveal, 1 - erased);
    if (next && erased > 0.01) {
      const gj = sandText(phrase(n), w, h, d, true, true);
      put(ctx, gj, tx, ty, 0.45 * erased * (1 - sm(0.45, 1, next.wp)));
    }
  }
  if (n >= 1 && cur && cur.cover < 1) {
    drawPhrase(n - 1, 1, 1 - cur.cover);
    const gj = sandText(phrase(n - 1), w, h, d, true, true);
    put(ctx, gj, tx, ty, 0.45 * cur.cover * (1 - sm(0.45, 1, cur.wp)));
  } else if (n >= 1 && cur && cur.wp <= 1) {
    const gj = sandText(phrase(n - 1), w, h, d, true, true);
    put(ctx, gj, tx, ty, 0.45 * (1 - sm(0.45, 1, cur.wp)));
  }

  // Ondas: a marola que acompanha a respiração e a onda grande do ciclo.
  const WH = h * 0.28;
  const wave = run(job("wave", w, WH, d, wavePaint()), false);
  if (wave) {
    const lap = h * (SHORE + 0.004 + 0.024 * breath + 0.004 * Math.sin(t * 0.9));
    put(ctx, wave, 0, lap - WH * 0.86, 0.75);
    for (const wv of [cur, next]) {
      if (wv && wv.a > 0.01 && wv.wp >= 0 && wv.wp <= 1) put(ctx, wave, 0, wv.edge - WH * 0.86, wv.a);
    }
  }

  // Brilhos de sol na areia molhada.
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 10; i++) {
    const tw = Math.sin(t * (1.2 + rand(i + 220.1) * 2) + i * 1.9);
    if (tw < 0.5) continue;
    const x = w * SUNX + (rand(i + 221.3) - 0.5) * w * 0.35;
    const y = h * (SHORE + 0.02 + rand(i + 222.9) * 0.18);
    light(ctx, glowSprite(sk + 25, 80, 92), x, y, 2.5 + rand(i + 223.7) * 2, (tw - 0.5) * 1.4 * (0.6 + 0.4 * breath));
  }
  ctx.globalCompositeOperation = "source-over";

  if (spent < BUDGET) sandText(phrase(n + 1), w, h, d, false, false);
  if (spent < BUDGET) sandText(phrase(n), w, h, d, true, false);
  prewarm(hue, (h2) => beachJob(h2, w, h, d));
}

// =====================================================================================
// CARTINHA
// =====================================================================================

function letterGeo(w: number, h: number) {
  const EW = Math.round(Math.min(w * 0.8, 360));
  const EH = Math.round(EW * 0.62);
  const ex = Math.round((w - EW) / 2);
  const ey = Math.round(h * 0.73 - EH);
  const CW = EW - 24;
  const CH = EH - 16;
  return { EW, EH, ex, ey, CW, CH, PAD: 30 };
}
const paperHue = (hq: number) => hq;

/** Mesa de madeira na luz quente do abajur, fundo desfocado com luzinhas, caneca e florzinha. */
function deskPaint(hq: number): Paint {
  return function* (g, W, H, d) {
    const top = H * 0.36;
    // fundo (parede, janela, prateleira, luzinhas) bem desfocado
    paintBlurred(g, 0, 0, W, top + 30, 6, (s) => {
      const wall = s.createLinearGradient(0, 0, 0, top + 30);
      wall.addColorStop(0, hsla(24, 28, 7, 1));
      wall.addColorStop(0.6, hsla(26, 30, 14, 1));
      wall.addColorStop(1, hsla(28, 34, 19, 1));
      s.fillStyle = wall;
      s.fillRect(0, 0, W, top + 30);
      const sky = tint(225, hq, 0.35, -60, 60);
      const win = s.createLinearGradient(0, H * 0.03, 0, H * 0.3);
      win.addColorStop(0, hsla(sky, 28, 15, 1));
      win.addColorStop(1, hsla(sky - 20, 30, 28, 1));
      s.fillStyle = win;
      s.fillRect(W * 0.56, H * 0.04, W * 0.4, H * 0.27);
      s.fillStyle = hsla(26, 30, 9, 1);
      s.fillRect(W * 0.75, H * 0.04, W * 0.025, H * 0.27);
      s.fillRect(W * 0.56, H * 0.17, W * 0.4, H * 0.012);
      s.fillStyle = hsla(28, 30, 12, 1);
      s.fillRect(0, H * 0.22, W * 0.4, H * 0.015);
      for (let i = 0; i < 5; i++) {
        s.fillStyle = hsla(hq + i * 40, 25, 18 + i * 3, 1);
        s.fillRect(W * (0.04 + i * 0.06), H * (0.15 + rand(i + 300.3) * 0.03), W * 0.045, H * 0.07);
      }
    });
    yield;
    // luzinhas penduradas (bokeh)
    for (let i = 0; i < 18; i++) {
      const k = i / 17;
      const x = W * (-0.05 + k * 1.1);
      const y = H * (0.15 + 0.07 * Math.sin(k * Math.PI) + (rand(i + 310.1) - 0.5) * 0.02);
      const r = W * (0.025 + rand(i + 311.3) * 0.03);
      const warm = i % 3 !== 1;
      spr(g, bokeh(warm ? 40 : hq, warm ? 90 : 75, warm ? 70 : 66), x, y, r, r, 0.5 + rand(i + 312.7) * 0.35);
    }
    g.globalCompositeOperation = "lighter";
    spr(g, haze(36, 90, 60), W * 0.5, H * 0.2, W * 0.7, H * 0.12, 0.25);
    g.globalCompositeOperation = "source-over";
    yield;
    // tampo de madeira (tábuas que fogem para o fundo)
    const wm = yield* woodMap(W, d);
    const rows = Math.ceil((H - top) / 2);
    for (let r = 0; r < rows; r++) {
      const y = top + r * 2;
      const depth = (y - top) / (H - top); // 0 longe, 1 perto
      const s = lerp(0.78, 1.25, depth);
      const sy = Math.min(wm.height - 1, Math.floor(depth * (wm.height - 1)));
      g.drawImage(wm, 0, sy, wm.width, 1, W / 2 - (W / 2) * s, y, W * s, 2.2);
      if (r % 100 === 99) yield;
    }
    yield;
    // luz do abajur na mesa e sombra longe / perto
    g.globalCompositeOperation = "lighter";
    spr(g, haze(34, 90, 56), W * 0.52, H * 0.56, W * 0.75, H * 0.32, 0.38);
    g.globalCompositeOperation = "source-over";
    const far = g.createLinearGradient(0, top, 0, top + H * 0.12);
    far.addColorStop(0, "rgba(15,8,4,0.6)");
    far.addColorStop(1, "rgba(15,8,4,0)");
    g.fillStyle = far;
    g.fillRect(0, top, W, H * 0.12);
    g.fillStyle = "rgba(255,210,160,0.12)";
    g.fillRect(0, top, W, 1.2);
    const side = g.createLinearGradient(0, 0, W, 0);
    side.addColorStop(0, "rgba(10,5,2,0.45)");
    side.addColorStop(0.25, "rgba(10,5,2,0)");
    side.addColorStop(0.75, "rgba(10,5,2,0)");
    side.addColorStop(1, "rgba(10,5,2,0.45)");
    g.fillStyle = side;
    g.fillRect(0, top, W, H - top);
    yield;
    // caneca (esquerda) e florzinha num vasinho (direita), um pouco fora de foco
    paintBlurred(g, 0, H * 0.18, W, H * 0.3, 2.2, (s) => {
      mug(s, W * 0.14, H * 0.41 - W * 0.13, W * 0.085, hq);
      vase(s, W * 0.9, H * 0.41 - W * 0.13, W * 0.05, hq);
    });
    yield;
    uiShade(g, W, H, 0.45, 0.4);
  };
}

const woods = new Map<string, Img>();
/** Textura de madeira (veios compridos), uma linha por profundidade; independe da cor. */
function* woodMap(W: number, d: number): Generator<void, Img, unknown> {
  const key = `${Math.round(W)}@${d}`;
  let c = woods.get(key);
  if (c) return c;
  const Wp = Math.ceil(W * d);
  const Hp = 96;
  c = newCanvas(Wp, Hp);
  const g = c.getContext("2d")!;
  const img = g.createImageData(Wp, Hp);
  const dd = img.data;
  const planks = 4.2;
  for (let y = 0; y < Hp; y++) {
    for (let x = 0; x < Wp; x++) {
      const u = x / Wp;
      const pu = u * planks + 0.35;
      const p = Math.floor(pu);
      const fx = pu - p;
      const gx = x / d;
      const ring = gx * 0.07 + fbm(gx * 0.01 + p * 3, y * 0.035, 256, 256, 3, 90 + p) * 7 + p * 3.1;
      const stripe = 0.5 + 0.5 * Math.sin(ring * TAU);
      const fine = fbm(gx * 0.35, y * 0.25, 256, 256, 2, 95);
      const tint = (rand(p + 0.37) - 0.5) * 0.16;
      let v = 0.62 + 0.2 * (stripe ** 3 - 0.3) + 0.16 * (fine - 0.5) + tint;
      const gap = Math.min(fx, 1 - fx) * (W / planks);
      if (gap < 1.4) v *= 0.35 + 0.45 * (gap / 1.4);
      else if (gap < 3) v *= 1.06;
      const i = (y * Wp + x) * 4;
      dd[i] = Math.min(255, 150 * v);
      dd[i + 1] = Math.min(255, 92 * v);
      dd[i + 2] = Math.min(255, 54 * v);
      dd[i + 3] = 255;
    }
    if (y % 16 === 15) yield;
  }
  g.putImageData(img, 0, 0);
  if (woods.size > 4) woods.clear();
  woods.set(key, c);
  return c;
}

function mug(g: G, x: number, y: number, r: number, hq: number) {
  const hh = r * 1.5;
  // sombra
  g.fillStyle = "rgba(20,10,4,0.4)";
  g.beginPath();
  g.ellipse(x + r * 0.2, y + hh + r * 0.1, r * 1.2, r * 0.3, 0, 0, TAU);
  g.fill();
  const body = g.createLinearGradient(x - r, 0, x + r, 0);
  body.addColorStop(0, hsla(hq, 30, 30, 1));
  body.addColorStop(0.55, hsla(hq, 38, 62, 1));
  body.addColorStop(0.8, hsla(hq, 40, 76, 1));
  body.addColorStop(1, hsla(hq, 30, 50, 1));
  // alça
  g.strokeStyle = hsla(hq, 32, 40, 1);
  g.lineWidth = r * 0.18;
  g.beginPath();
  g.ellipse(x - r * 1.05, y + hh * 0.45, r * 0.3, r * 0.42, 0, 0, TAU);
  g.stroke();
  g.fillStyle = body;
  g.beginPath();
  g.moveTo(x - r, y);
  g.lineTo(x - r, y + hh);
  g.ellipse(x, y + hh, r, r * 0.28, 0, Math.PI, 0, true);
  g.lineTo(x + r, y);
  g.closePath();
  g.fill();
  g.fillStyle = hsla(hq, 30, 82, 1);
  g.beginPath();
  g.ellipse(x, y, r, r * 0.28, 0, 0, TAU);
  g.fill();
  const cof = g.createLinearGradient(x - r, y, x + r, y);
  cof.addColorStop(0, "hsla(24, 50%, 14%, 1)");
  cof.addColorStop(1, "hsla(26, 45%, 30%, 1)");
  g.fillStyle = cof;
  g.beginPath();
  g.ellipse(x, y + r * 0.03, r * 0.9, r * 0.23, 0, 0, TAU);
  g.fill();
  g.fillStyle = "rgba(255,220,170,0.25)";
  g.beginPath();
  g.ellipse(x + r * 0.3, y + r * 0.02, r * 0.3, r * 0.06, 0, 0, TAU);
  g.fill();
}

function vase(g: G, x: number, y: number, r: number, hq: number) {
  const hh = r * 2.6;
  g.fillStyle = "rgba(20,10,4,0.35)";
  g.beginPath();
  g.ellipse(x - r * 0.3, y + hh, r * 1.4, r * 0.3, 0, 0, TAU);
  g.fill();
  // haste e folha
  g.strokeStyle = "hsla(110, 35%, 30%, 1)";
  g.lineWidth = r * 0.12;
  g.beginPath();
  g.moveTo(x, y + hh * 0.5);
  g.quadraticCurveTo(x - r * 0.2, y - hh * 0.3, x - r * 0.4, y - hh * 0.75);
  g.stroke();
  g.fillStyle = "hsla(105, 40%, 34%, 1)";
  g.beginPath();
  g.ellipse(x + r * 0.35, y - hh * 0.2, r * 0.55, r * 0.2, -0.6, 0, TAU);
  g.fill();
  // flor
  const fx = x - r * 0.4;
  const fy = y - hh * 0.8;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    g.fillStyle = hsla(hq, 70, 62 + (i % 2) * 8, 1);
    g.beginPath();
    g.ellipse(fx + Math.cos(a) * r * 0.42, fy + Math.sin(a) * r * 0.3, r * 0.38, r * 0.26, a, 0, TAU);
    g.fill();
  }
  g.fillStyle = "hsla(45, 90%, 60%, 1)";
  g.beginPath();
  g.arc(fx, fy, r * 0.2, 0, TAU);
  g.fill();
  // vidro
  const glass = g.createLinearGradient(x - r, 0, x + r, 0);
  glass.addColorStop(0, "rgba(200,230,240,0.15)");
  glass.addColorStop(0.3, "rgba(255,255,255,0.4)");
  glass.addColorStop(0.6, "rgba(200,230,240,0.12)");
  glass.addColorStop(1, "rgba(255,255,255,0.3)");
  g.fillStyle = glass;
  g.beginPath();
  g.moveTo(x - r * 0.35, y);
  g.quadraticCurveTo(x - r * 1.1, y + hh * 0.6, x - r * 0.8, y + hh);
  g.lineTo(x + r * 0.8, y + hh);
  g.quadraticCurveTo(x + r * 1.1, y + hh * 0.6, x + r * 0.35, y);
  g.closePath();
  g.fill();
}
const deskJob = (hq: number, w: number, h: number, d: number) => job(`desk|${hq}`, w, h, d, deskPaint(hq));

/** Fundo do envelope (forro de dentro, com bolinhas) e a sombra dele na mesa. */
function envBackPaint(hq: number, EW: number, EH: number, P: number): Paint {
  return (g, _w, _h, d) => {
    const ph = paperHue(hq);
    g.save();
    g.shadowColor = "rgba(25,12,4,0.55)";
    g.shadowBlur = 22 * d;
    g.shadowOffsetY = 10 * d;
    g.fillStyle = hsla(ph, 45, 66, 1);
    g.fillRect(P, P, EW, EH);
    g.restore();
    g.fillStyle = hsla(ph, 45, 66, 1);
    g.fillRect(P, P, EW, EH);
    for (let i = 0; i < 90; i++) {
      g.fillStyle = hsla(ph, 50, 80, 0.7);
      g.beginPath();
      g.arc(P + ((i % 15) + 0.5 + ((Math.floor(i / 15) % 2) * 0.5)) * (EW / 15), P + (Math.floor(i / 15) + 0.5) * (EH / 6), 1.6, 0, TAU);
      g.fill();
    }
    const sh = g.createLinearGradient(0, P, 0, P + EH * 0.6);
    sh.addColorStop(0, "rgba(30,10,10,0.45)");
    sh.addColorStop(1, "rgba(30,10,10,0.05)");
    g.fillStyle = sh;
    g.fillRect(P, P, EW, EH);
  };
}

/** Frente do envelope (bolso com as dobras laterais e de baixo). */
function envFrontPaint(hq: number, EW: number, EH: number, P: number): Paint {
  return (g) => {
    const ph = paperHue(hq);
    const x0 = P;
    const y0 = P;
    const vx = x0 + EW / 2;
    const vy = y0 + EH * 0.54;
    const pocket = new Path2D();
    pocket.moveTo(x0, y0);
    pocket.lineTo(vx, vy);
    pocket.lineTo(x0 + EW, y0);
    pocket.lineTo(x0 + EW, y0 + EH);
    pocket.lineTo(x0, y0 + EH);
    pocket.closePath();
    const base = g.createLinearGradient(0, y0, 0, y0 + EH);
    base.addColorStop(0, hsla(ph, 36, 80, 1));
    base.addColorStop(1, hsla(ph, 30, 68, 1));
    g.fillStyle = base;
    g.fill(pocket);
    g.save();
    g.clip(pocket);
    // dobras laterais (um pouco mais escuras)
    g.fillStyle = hsla(ph, 30, 40, 0.1);
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(vx - EW * 0.04, y0 + EH * 0.58);
    g.lineTo(x0, y0 + EH);
    g.fill();
    g.beginPath();
    g.moveTo(x0 + EW, y0);
    g.lineTo(vx + EW * 0.04, y0 + EH * 0.58);
    g.lineTo(x0 + EW, y0 + EH);
    g.fill();
    // dobra de baixo, mais clara, com sombrinha na borda
    const bf = new Path2D();
    bf.moveTo(x0, y0 + EH);
    bf.lineTo(vx, y0 + EH * 0.46);
    bf.lineTo(x0 + EW, y0 + EH);
    bf.closePath();
    g.save();
    g.shadowColor = "rgba(60,30,20,0.3)";
    g.shadowBlur = 6;
    g.shadowOffsetY = -1;
    const bfg = g.createLinearGradient(0, y0 + EH * 0.46, 0, y0 + EH);
    bfg.addColorStop(0, hsla(ph, 40, 85, 1));
    bfg.addColorStop(1, hsla(ph, 34, 73, 1));
    g.fillStyle = bfg;
    g.fill(bf);
    g.restore();
    grainFill(g, x0, y0, EW, EH, 0.05);
    // luz do abajur de cima
    const lt = g.createRadialGradient(vx, y0 - EH * 0.2, 0, vx, y0 - EH * 0.2, EW * 0.7);
    lt.addColorStop(0, "rgba(255,225,170,0.18)");
    lt.addColorStop(1, "rgba(255,225,170,0)");
    g.fillStyle = lt;
    g.fillRect(x0, y0, EW, EH);
    g.restore();
    // borda do bolso (o papel tem espessura)
    g.strokeStyle = "rgba(255,255,255,0.55)";
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x0, y0 + 0.5);
    g.lineTo(vx, vy + 0.5);
    g.lineTo(x0 + EW, y0 + 0.5);
    g.stroke();
    g.strokeStyle = hsla(ph, 30, 50, 0.35);
    g.lineWidth = 1;
    g.strokeRect(x0 + 0.5, y0 + 0.5, EW - 1, EH - 1);
  };
}

function heartPath(g: G | Path2D, cx: number, cy: number, s: number) {
  g.moveTo(cx, cy + s * 0.85);
  g.bezierCurveTo(cx - s * 1.25, cy + s * 0.05, cx - s * 0.7, cy - s * 0.95, cx, cy - s * 0.35);
  g.bezierCurveTo(cx + s * 0.7, cy - s * 0.95, cx + s * 1.25, cy + s * 0.05, cx, cy + s * 0.85);
  g.closePath();
}

/** Selo de cera com um coração em relevo. */
function sealPaint(hq: number): Paint {
  return (g, cw) => {
    const c = cw / 2;
    const R = cw * 0.36;
    g.fillStyle = "rgba(40,10,10,0.35)";
    g.beginPath();
    g.ellipse(c + 1, c + 2.5, R * 1.02, R * 0.95, 0, 0, TAU);
    g.fill();
    g.beginPath();
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * TAU;
      const rr = R * (1 + 0.06 * Math.sin(a * 5 + 1) + 0.04 * Math.sin(a * 9));
      if (i) g.lineTo(c + Math.cos(a) * rr, c + Math.sin(a) * rr);
      else g.moveTo(c + rr, c);
    }
    const wax = g.createRadialGradient(c - R * 0.35, c - R * 0.4, R * 0.1, c, c, R * 1.05);
    wax.addColorStop(0, hsla(hq, 75, 62, 1));
    wax.addColorStop(0.6, hsla(hq, 70, 42, 1));
    wax.addColorStop(1, hsla(hq, 65, 28, 1));
    g.fillStyle = wax;
    g.fill();
    const hp = new Path2D();
    heartPath(hp, c, c + R * 0.05, R * 0.5);
    g.fillStyle = hsla(hq, 70, 32, 1);
    g.fill(hp);
    g.save();
    g.translate(-0.8, -0.8);
    g.strokeStyle = hsla(hq, 80, 70, 0.8);
    g.lineWidth = 1;
    g.stroke(hp);
    g.restore();
    g.fillStyle = "rgba(255,255,255,0.55)";
    g.beginPath();
    g.ellipse(c - R * 0.45, c - R * 0.45, R * 0.22, R * 0.1, -0.7, 0, TAU);
    g.fill();
  };
}

/** Bilhete: papel creme com a frase escrita à mão (tinta escura) e um coraçãozinho. */
function cardPaint(text: string, CW: number, CH: number, P: number): Paint {
  return (g, _w, _h, d) => {
    const x0 = P;
    const y0 = P;
    const p = new Path2D();
    rrect(p, x0, y0, CW, CH, 5);
    g.save();
    g.shadowColor = "rgba(30,15,5,0.4)";
    g.shadowBlur = 14 * d;
    g.shadowOffsetY = 5 * d;
    g.fillStyle = "hsl(42, 40%, 82%)";
    g.fill(p);
    g.restore();
    const pg = g.createLinearGradient(0, y0, 0, y0 + CH);
    pg.addColorStop(0, "hsl(43, 48%, 85%)");
    pg.addColorStop(1, "hsl(37, 36%, 75%)");
    g.fillStyle = pg;
    g.fill(p);
    g.save();
    g.clip(p);
    grainFill(g, x0, y0, CW, CH, 0.045);
    g.restore();
    // escrita à mão
    const maxW = CW * 0.84;
    const { size, lines } = fit(g, text, maxW, 3, 38, 24);
    g.textAlign = "center";
    g.textBaseline = "middle";
    const lh = size * 1.18;
    const cy = y0 + CH * 0.36;
    const yA = cy - ((lines.length - 1) * lh) / 2;
    lines.forEach((l, i) => {
      handLine(g, l, x0 + CW / 2, yA + i * lh, size, 3 + i * 17 + text.length, 0.8, (c) => {
        g.fillStyle = "hsla(225, 70%, 9%, 1)";
        g.fillText(c, 0, 0);
      });
    });
    // coraçãozinho desenhado
    const hy = yA + (lines.length - 1) * lh + size * 0.95;
    const hp = new Path2D();
    heartPath(hp, x0 + CW / 2, hy, size * 0.32);
    g.strokeStyle = "hsla(350, 60%, 50%, 0.85)";
    g.lineWidth = 2;
    g.stroke(hp);
  };
}

/** Carinho — Cartinha que se abre com um bilhete a cada respiração. */
export function careLetter(f: Frame) {
  const { ctx, w, h, t, breath, hue } = f;
  tick(t);
  const d = dens(ctx);
  const hq = qh(hue);
  backdrop(ctx, "desk", deskJob(hq, w, h, d), t, "#140c08");

  // Vapor da caneca.
  const vap = haze(30, 15, 85);
  for (let i = 0; i < 4; i++) {
    const life = (t * 0.16 + i / 4) % 1;
    const x = w * 0.14 + Math.sin(t * 0.8 + i * 2 + life * 4) * w * 0.02 * (0.5 + life);
    const y = h * 0.41 - w * 0.15 - life * h * 0.12;
    spr(ctx, vap, x, y, w * (0.03 + life * 0.05), h * (0.03 + life * 0.03), Math.sin(life * Math.PI) * 0.22);
  }

  const G0 = letterGeo(w, h);
  const { EW, EH, ex, ey, CW, CH, PAD } = G0;
  // (o envelope entra de fora da tela: dá tempo de pintar as peças aos poucos)
  const back = lazy(`envb|${hq}`, EW + PAD * 2, EH + PAD * 2, d, envBackPaint(hq, EW, EH, PAD));
  const front = back && lazy(`envf|${hq}`, EW + PAD * 2, EH + PAD * 2, d, envFrontPaint(hq, EW, EH, PAD));
  const seal = front && lazy(`seal|${hq}`, 44, 44, d, sealPaint(hq));
  const ph = paperHue(hq);

  const { n, P, at } = cycles(f);
  const one = (k: number, u: number) => {
    if (!back || !front || !seal) return;
    // entrada/saída na horizontal
    const inK = k === 0 ? eio(u / 0.12) : eio(u / 0.16);
    const outK = eio((u - 1) / 0.16);
    const dx = Math.round((1 - inK) * w * 1.05 - outK * w * 1.05);
    if (Math.abs(dx) >= w + 10) return;
    const alpha = 1 - outK * 0.6;
    const bx = ex + dx;
    const by = ey;
    // tampa: 1 = fechada, -1 = aberta
    const open = eio((u - 0.24) / 0.14);
    const cosA = 1 - 2 * open;
    const rise = eo((u - 0.36) / 0.24) * CH * 0.8;
    const float = Math.round(Math.sin(t * 0.9 + k) * 1.5 - breath * 2) * (rise > 1 ? 1 : 0);
    put(ctx, back, bx - PAD, by - PAD, alpha);
    const flap = () => {
      const tipY = by + EH * 0.56 * cosA;
      const p = new Path2D();
      p.moveTo(bx, by);
      p.lineTo(bx + EW / 2, tipY);
      p.lineTo(bx + EW, by);
      p.closePath();
      ctx.globalAlpha = alpha;
      if (cosA >= 0) {
        // sombra da tampa no bolso
        ctx.strokeStyle = "rgba(60,25,15,0.14)";
        ctx.lineWidth = 3;
        ctx.save();
        ctx.translate(0, 1.5);
        ctx.stroke(p);
        ctx.restore();
        ctx.fillStyle = hsla(ph, 36, 77 - (1 - cosA) * 12, 1);
      } else ctx.fillStyle = hsla(ph, 45, 64 + -cosA * 6, 1);
      ctx.fill(p);
      ctx.strokeStyle = cosA >= 0 ? "rgba(255,255,255,0.5)" : hsla(ph, 40, 80, 0.6);
      ctx.lineWidth = 1;
      ctx.stroke(p);
      ctx.globalAlpha = 1;
      if (cosA > 0.08) {
        const sy = by + EH * 0.56 * cosA - 4 * cosA;
        const ss = 22;
        spr(ctx, seal.c, bx + EW / 2, sy, ss, ss * cosA, alpha);
      }
    };
    if (cosA < 0) flap();
    if (rise > 0.5) {
      const card = run(job(`card|${phrase(k)}|${fontsOk()}`, CW + PAD * 2, CH + PAD * 2, d, cardPaint(phrase(k), CW, CH, PAD)), true)!;
      const cy = Math.round(by + 8 - rise + float);
      // só a parte do bilhete acima do fundo do envelope
      const vis = Math.max(0, Math.min(card.c.height, Math.round((by + EH - 6 - (cy - PAD)) * card.d)));
      putPart(ctx, card, 0, 0, card.c.width, vis, bx + 12 - PAD, cy - PAD, alpha);
    }
    put(ctx, front, bx - PAD, by - PAD, alpha);
    if (cosA >= 0) flap();
    // o selo brilha antes de abrir
    const pulse = sm(0.14, 0.21, u) * (1 - sm(0.22, 0.3, u));
    if (pulse > 0.01) {
      ctx.globalCompositeOperation = "lighter";
      light(ctx, glowSprite(hq, 80, 72), bx + EW / 2, by + EH * 0.56 - 4, 26 + 16 * pulse, 0.45 * pulse);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + k;
        const rr = 18 + 26 * pulse;
        light(ctx, glowSprite(hq + 20, 80, 85), bx + EW / 2 + Math.cos(a) * rr, by + EH * 0.56 - 4 + Math.sin(a) * rr, 3, pulse * 0.8);
      }
      ctx.globalCompositeOperation = "source-over";
    }
  };
  for (const k of [n - 1, n]) {
    if (k < 0) continue;
    const u = (t - at(k)) / P;
    if (u < 0 || u > 1.17) continue;
    one(k, u);
  }

  // Luz do abajur que respira e poeirinha no ar.
  ctx.globalCompositeOperation = "lighter";
  light(ctx, haze(36, 90, 60), w * 0.5, h * 0.64, w * (0.3 + 0.04 * breath), 0.04 + 0.07 * breath);
  for (let i = 0; i < 12; i++) {
    const life = (t * (0.01 + rand(i + 400.1) * 0.012) + rand(i + 401.3)) % 1;
    const x = w * (0.15 + rand(i + 402.7) * 0.7) + Math.sin(t * 0.3 + i * 1.7) * 12;
    const y = h * (0.12 + life * 0.3);
    light(ctx, glowSprite(40, 80, 90), x, y, 1.4 + rand(i + 403.9) * 1.6, Math.sin(life * Math.PI) * (0.3 + 0.25 * breath));
  }
  ctx.globalCompositeOperation = "source-over";

  for (const k of [n, n + 1]) if (k >= 0 && spent < BUDGET) run(job(`card|${phrase(k)}|${fontsOk()}`, CW + PAD * 2, CH + PAD * 2, d, cardPaint(phrase(k), CW, CH, PAD)), false);
  prewarm(hue, (h2) => {
    // fundo primeiro; pronto ele, as peças do envelope na próxima cor
    const bj = deskJob(h2, w, h, d);
    if (bj.it) return bj;
    lazy(`envb|${h2}`, EW + PAD * 2, EH + PAD * 2, d, envBackPaint(h2, EW, EH, PAD));
    lazy(`envf|${h2}`, EW + PAD * 2, EH + PAD * 2, d, envFrontPaint(h2, EW, EH, PAD));
    lazy(`seal|${h2}`, 44, 44, d, sealPaint(h2));
    return null;
  });
}
