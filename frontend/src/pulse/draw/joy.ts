/**
 * Te alegrar — cenas extras (a pessoa escolhe no Pulso): Arco-íris, Pipas e Borboletas.
 *
 * Dia claro, luz morna e cores de verdade (nada infantil): campo depois da chuva com o arco-íris
 * aparecendo, pipas num céu de verão e borboletas num jardim ensolarado.
 *
 * Desempenho (celular), mesma receita do "Bom dia" (morning.ts): tudo o que não se mexe (céu,
 * colinas, grama, nuvens, arco-íris) é pintado UMA vez numa camada do tamanho EXATO da tela (ou da
 * peça) e colado 1:1, sem escala. A cada quadro só entram peças pequenas: nuvens andando, pipas,
 * borboletas, flores balançando, brilhos. Quase tudo independe da cor escolhida (a troca de cor
 * desenha a cena duas vezes e reaproveita as mesmas camadas); a cor entra nos detalhes (pipas,
 * borboletas, flores, brilho das gotas). Tudo determinístico (sem Math.random).
 */
import { fbm, hueNear, smooth } from "./body";
import { clamp01, ease, glowSprite, hsla, lerp, light, rand, TAU, type Frame } from "./core";

type G = CanvasRenderingContext2D;
type C = HTMLCanvasElement;

function newCanvas(w: number, h: number): C {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

// ===================== Camadas guardadas =====================

const layers = new Map<string, C>();
let layerPx = 0;
const LAYER_PX = 9_000_000; // ~36 MB no máximo
let clockT = NaN;
let spent = 0;
const BUDGET_MS = 4; // peças "que podem esperar" só entram num quadro que ainda não pintou nada pesado

function frameStart(t: number) {
  if (t !== clockT) {
    clockT = t;
    spent = 0;
  }
}

/**
 * Camada pintada uma vez (em pixels de tela: `d` = densidade) e guardada. Se `optional` e o quadro
 * já gastou o orçamento de pintura, devolve null (pinta num próximo quadro).
 */
function baked(key: string, cw: number, ch: number, d: number, paint: (g: G) => void, optional = false): C | null {
  const hit = layers.get(key);
  if (hit) {
    layers.delete(key);
    layers.set(key, hit); // mais recente no fim (os antigos saem primeiro)
    return hit;
  }
  if (optional && spent > BUDGET_MS) return null;
  const t0 = performance.now();
  const c = newCanvas(cw * d, ch * d);
  const g = c.getContext("2d")!;
  g.setTransform(d, 0, 0, d, 0, 0);
  paint(g);
  rasterNow(c);
  layers.set(key, c);
  layerPx += c.width * c.height;
  for (const [k, v] of layers) {
    if (layerPx <= LAYER_PX) break;
    if (k === key) continue;
    layers.delete(k);
    layerPx -= v.width * v.height;
  }
  spent += performance.now() - t0;
  return c;
}

/** Força o navegador a pintar a camada agora (copia 1 pixel para um canvas minúsculo). */
let tiny: G | null = null;
function rasterNow(c: C) {
  if (!tiny) tiny = newCanvas(1, 1).getContext("2d")!;
  tiny.drawImage(c, 0, 0, 1, 1, 0, 0, 1, 1);
}

const dens = (ctx: G) => Math.min(1.5, ctx.getTransform().a || 1);
const qh = (hue: number) => Math.round(hue / 2) * 2;

/** Cola uma camada 1:1 com os pixels da tela (rápido). Se a escala não bate, cai no desenho escalado. */
function put(ctx: G, c: C | null, x: number, y: number, d: number, alpha = 1) {
  if (!c || alpha <= 0.004) return;
  const m = ctx.getTransform();
  ctx.globalAlpha = Math.min(1, alpha);
  if (Math.abs(m.a - d) < 1e-3 && Math.abs(m.d - d) < 1e-3 && m.b === 0 && m.c === 0) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(c, Math.round(m.e + x * d), Math.round(m.f + y * d));
    ctx.setTransform(m);
  } else {
    ctx.drawImage(c, x, y, c.width / d, c.height / d);
  }
  ctx.globalAlpha = 1;
}

// ---------- Máscaras de ruído (independentes da cor; feitas uma vez) ----------
const maps = new Map<string, C[]>();
function alphaMaps(key: string, W: number, H: number, n: number, fn: (u: number, v: number, o: Float32Array) => void): C[] {
  let m = maps.get(key);
  if (m) return m;
  const cs: C[] = [];
  const imgs: ImageData[] = [];
  for (let k = 0; k < n; k++) {
    const c = newCanvas(W, H);
    cs.push(c);
    imgs.push(c.getContext("2d")!.createImageData(W, H));
  }
  const o = new Float32Array(n);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      o.fill(0);
      fn((x + 0.5) / W, (y + 0.5) / H, o);
      const i = (y * W + x) * 4;
      for (let k = 0; k < n; k++) {
        const dd = imgs[k].data;
        dd[i] = dd[i + 1] = dd[i + 2] = 255;
        dd[i + 3] = Math.max(0, Math.min(1, o[k])) * 255;
      }
    }
  }
  for (let k = 0; k < n; k++) cs[k].getContext("2d")!.putImageData(imgs[k], 0, 0);
  if (maps.size > 24) maps.clear();
  m = cs;
  maps.set(key, m);
  return m;
}

/** Máscara pintada de uma cor (canvas de rascunho reaproveitado: use na hora). */
let scratchC: C | null = null;
function tinted(mask: C, color: string): C {
  if (!scratchC) scratchC = newCanvas(mask.width, mask.height);
  const c = scratchC;
  if (c.width !== mask.width || c.height !== mask.height) {
    c.width = mask.width;
    c.height = mask.height;
  }
  const g = c.getContext("2d")!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = "copy";
  g.drawImage(mask, 0, 0);
  g.globalCompositeOperation = "source-in";
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = "source-over";
  return c;
}

// ---------- Brilhos macios (sprites pequenos) ----------
const glows = new Map<string, C>();
function glow(hue: number, sat: number, l: number): C {
  const key = `${Math.round(hue / 3) * 3}|${sat}|${l}`;
  let c = glows.get(key);
  if (!c) {
    if (glows.size > 60) glows.clear();
    c = newCanvas(128, 128);
    const g = c.getContext("2d")!;
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (let i = 0; i <= 12; i++) {
      const r = i / 12;
      const a = (0.6 * Math.exp(-r * 6) + 0.4 * (1 - r) * (1 - r)) * (1 - r * r * r);
      gr.addColorStop(r, hsla(Math.round(hue / 3) * 3, sat, l + (100 - l) * 0.45 * Math.exp(-r * 10), a));
    }
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    glows.set(key, c);
  }
  return c;
}
function blob(ctx: G, img: C, x: number, y: number, rx: number, ry: number, alpha: number) {
  if (alpha <= 0.005 || rx <= 0.3 || ry <= 0.3) return;
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.drawImage(img, x - rx, y - ry, rx * 2, ry * 2);
  ctx.globalAlpha = 1;
}

// ===================== Peças comuns =====================

/** Cor de pétala/asa puxada para a cor escolhida, mas sempre perto do rosa-lilás (nunca verde-folha). */
const petalHue = (q: number) => Math.round(lerp(320, hueNear(320, q), 0.65));


/** Escurece a faixa de baixo (onde ficam o texto e os botões). */
function uiShade(g: G, w: number, h: number, from = 0.7, a = 0.45) {
  const ug = g.createLinearGradient(0, h * from, 0, h);
  ug.addColorStop(0, "rgba(8,12,10,0)");
  ug.addColorStop(0.5, `rgba(8,12,10,${a * 0.7})`);
  ug.addColorStop(1, `rgba(8,12,10,${a})`);
  g.fillStyle = ug;
  g.fillRect(0, h * from, w, h * (1 - from) + 1);
}
/** Escurece de leve o topo (barra de progresso e botões de cima continuam legíveis). */
function topShade(g: G, w: number, h: number, a = 0.3) {
  const tg = g.createLinearGradient(0, 0, 0, h * 0.18);
  tg.addColorStop(0, `rgba(10,16,30,${a})`);
  tg.addColorStop(1, "rgba(10,16,30,0)");
  g.fillStyle = tg;
  g.fillRect(0, 0, w, h * 0.18);
}

/** Linha de colina (u = 0..1 na largura) → caminho fechado até o chão. */
function landPath(w: number, h: number, yOf: (x: number) => number, step = 4) {
  const p = new Path2D();
  p.moveTo(-4, h + 4);
  for (let x = -4; x <= w + 8; x += step) p.lineTo(x, yOf(x));
  p.lineTo(w + 8, h + 4);
  p.closePath();
  return p;
}

/** Folhas de grama finas (textura do campo), em lotes de poucas cores. */
function grassStrokes(g: G, w: number, top: (x: number) => number, bottom: number, n: number, seed: number, colors: string[], len0: number, len1: number, lean = 0.25) {
  g.lineCap = "round";
  for (let c = 0; c < colors.length; c++) {
    g.strokeStyle = colors[c];
    g.beginPath();
    for (let i = c; i < n; i += colors.length) {
      const x = rand(seed + i * 1.37) * (w + 20) - 10;
      const y0 = top(x);
      const k = Math.pow(rand(seed + i * 2.71), 0.8); // mais folhas perto (embaixo)
      const y = lerp(y0 + 2, bottom, k);
      const L = lerp(len0, len1, (y - y0) / Math.max(1, bottom - y0)) * (0.6 + 0.6 * rand(seed + i * 3.1));
      const dx = (rand(seed + i * 5.3) - 0.5 + lean) * L * 0.6;
      g.lineWidth = 0.6 + 1.1 * ((y - y0) / Math.max(1, bottom - y0));
      g.moveTo(x, y);
      g.quadraticCurveTo(x + dx * 0.2, y - L * 0.6, x + dx, y - L);
    }
    g.stroke();
  }
}

/** Florzinhas do campo (pontinhos) com perspectiva. */
function meadowDots(g: G, w: number, top: (x: number) => number, bottom: number, n: number, seed: number, colors: string[], r0: number, r1: number) {
  for (let c = 0; c < colors.length; c++) {
    g.fillStyle = colors[c];
    g.beginPath();
    for (let i = c; i < n; i += colors.length) {
      const x = rand(seed + i * 1.91) * w;
      const y0 = top(x);
      const k = Math.pow(rand(seed + i * 4.13), 1.3);
      const y = lerp(y0 + 3, bottom, k);
      const r = lerp(r0, r1, k) * (0.7 + 0.6 * rand(seed + i * 6.7));
      g.moveTo(x + r, y);
      g.ellipse(x, y, r, r * 0.7, 0, 0, TAU);
    }
    g.fill();
  }
}

// ---------- Nuvens fofas (cúmulos) ----------

/** Máscaras de um cúmulo: corpo (sombra) e parte iluminada (luz que atravessa pouco "algodão"). */
function cumulusMaps(seed: number) {
  // Bolos de algodão de tamanhos variados: grandes no meio, pequenos nas pontas, base achatada.
  const cs: [number, number, number][] = [];
  for (let i = 0; i < 18; i++) {
    const k = rand(seed + i * 1.3);
    const cx = 0.22 + 1.56 * k;
    const dome = clamp01(1 - Math.abs(cx - 1) / 0.9);
    const r = (0.06 + 0.22 * dome * dome) * (0.6 + 0.6 * rand(seed + i * 3.7));
    const cy = 0.8 - r * 0.7 - 0.3 * dome * dome * rand(seed + i * 7.1);
    cs.push([cx, cy, r]);
  }
  const field = (X: number, Y: number) => {
    let m = -1;
    for (const [cx, cy, r] of cs) {
      const dx = X - cx;
      const dy = Y - cy;
      const dd = r - Math.sqrt(dx * dx + dy * dy); // (Math.hypot é bem mais lento)
      if (dd > m) m = dd;
    }
    return m;
  };
  return alphaMaps(`cu${seed}`, 200, 100, 2, (u, v, o) => {
    const X = u * 2;
    const Y = v;
    const f0 = field(X, Y);
    if (f0 < -0.11 || Y > 0.9) return; // longe demais da nuvem: nem calcula o ruído
    const nz = fbm(X * 3.2, Y * 3.2, 1e6, 1e6, 5, seed + 31);
    const fine = fbm(X * 11, Y * 11, 1e6, 1e6, 3, seed + 37);
    const f = f0 + (nz - 0.5) * 0.16 + (fine - 0.5) * 0.05;
    const bottom = smooth(0.84, 0.7, Y + (nz - 0.5) * 0.08);
    const a = smooth(-0.02, 0.07, f) * bottom * (0.75 + 0.25 * smooth(0, 0.1, f));
    if (a <= 0.003) return;
    // Luz de cima à direita: soma quanto "algodão" há no caminho até a borda (profundidade ótica).
    let depth = 0;
    for (let j = 1; j <= 4; j++) {
      const ff = field(X + j * 0.033, Y - j * 0.06) + (nz - 0.5) * 0.16;
      if (ff > 0) depth += Math.min(ff, 0.08) * 1.5;
    }
    const lit = Math.exp(-depth * 9) * (1 - 0.5 * smooth(0.5, 0.82, Y)) * (0.8 + 0.4 * fine);
    o[0] = a;
    o[1] = a * clamp01(lit);
  });
}

/** Cúmulo pintado no tamanho exato (cw × ch em pixels CSS). */
function cloudSprite(seed: number, cw: number, ch: number, d: number, shadow: string, litC: string) {
  const W = Math.round(cw);
  const H = Math.round(ch);
  return baked(`cloud${seed}|${W}x${H}|${shadow}|${litC}@${d}`, W, H, d, (g) => {
    const [m0, m1] = cumulusMaps(seed);
    g.drawImage(tinted(m0, shadow), 0, 0, W, H);
    g.drawImage(tinted(m1, litC), 0, 0, W, H);
  }, true);
}

interface Cloud {
  seed: number;
  y: number; // fração da altura (topo da nuvem)
  sw: number; // largura (fração da largura da tela, com limite pela altura)
  speed: number; // px/s
  x0: number;
  a: number;
}

function drawClouds(ctx: G, w: number, h: number, t: number, d: number, list: Cloud[], shadow: string, litC: string, alpha = 1) {
  for (const c of list) {
    const cw = Math.min(w * c.sw, h * c.sw * 0.62);
    const ch = cw * 0.5;
    const spr = cloudSprite(c.seed, cw, ch, d, shadow, litC);
    if (!spr) continue;
    const span = w + cw;
    const x = ((((c.x0 * span + t * c.speed) % span) + span) % span) - cw;
    put(ctx, spr, x, h * c.y, d, c.a * alpha);
  }
}

// =====================================================================================
// 1) ARCO-ÍRIS — campo depois da chuva; o céu abre e o arco-íris aparece
// =====================================================================================

/** Manchas suaves de luz e sombra num terreno (quebra a cor lisa). Só na hora de pintar camadas. */
function mottleMaps() {
  return alphaMaps("mottle", 256, 128, 2, (u, v, o) => {
    const n = fbm(u * 6, v * 3, 6, 1e6, 5, 91);
    o[0] = smooth(0.48, 0.72, n);
    o[1] = smooth(0.5, 0.25, n);
  });
}
function mottle(g: G, clip: Path2D, x: number, y: number, w: number, h: number, dark: string, lite: string, aD: number, aL: number) {
  const [mD, mL] = mottleMaps();
  g.save();
  g.clip(clip);
  g.globalAlpha = aD;
  g.drawImage(tinted(mD, dark), x, y, w, h);
  g.globalAlpha = aL;
  g.drawImage(tinted(mL, lite), x, y, w, h);
  g.globalAlpha = 1;
  g.restore();
}

/** Fileira de árvores e moitas ao longe: copas irregulares feitas de muitos tufos de folhas. */
function treeRow(g: G, w: number, yOf: (x: number) => number, n: number, seed: number, k0: number, k1: number, dark: string, lite: string, xs?: number[]) {
  const body = new Path2D();
  const lit = new Path2D();
  for (let j = 0; j < n; j++) {
    const x0 = xs ? xs[j] : rand(seed + j * 3.3) * w;
    const k = lerp(k0, k1, rand(seed + j * 5.1));
    const tall = rand(seed + j * 7.7) < 0.3;
    const m = 7 + Math.floor(rand(seed + j * 9.9) * 9);
    for (let i = 0; i < m; i++) {
      const ux = rand(seed + j * 13 + i * 1.7) * 2 - 1; // -1..1 na largura da copa
      const hgt = (tall ? 2.4 : 1.5) * Math.sqrt(1 - ux * ux * 0.85);
      const uy = rand(seed + j * 17 + i * 2.3) * hgt;
      const bx = x0 + ux * k * (tall ? 0.8 : 1.4);
      const by = yOf(bx) + 2 - uy * k;
      const br = k * (0.28 + 0.3 * rand(seed + j * 19 + i * 3.1));
      body.moveTo(bx + br, by);
      body.ellipse(bx, by, br, br * 0.85, 0, 0, TAU);
      if (uy > hgt * 0.45 && ux < 0.4) {
        lit.moveTo(bx - br * 0.25 + br * 0.5, by - br * 0.3);
        lit.ellipse(bx - br * 0.25, by - br * 0.3, br * 0.5, br * 0.4, 0, 0, TAU);
      }
    }
  }
  g.fillStyle = dark;
  g.fill(body);
  g.fillStyle = lite;
  g.fill(lit);
}

function rbGeo(w: number, h: number) {
  const R = Math.min(w * 0.66, h * 0.38);
  return { cx: w * 0.56, cy: h * 0.7, R, bw: R * 0.095, R2: R * 1.33 };
}
const rbFar = (w: number, h: number, x: number) => {
  const u = x / w;
  return h * (0.588 - 0.02 * Math.sin(u * 5.1 + 1.2) - 0.011 * Math.sin(u * 11.3 + 0.4));
};
const rbMid = (w: number, h: number, x: number) => {
  const u = x / w;
  return h * (0.635 - 0.026 * Math.sin(u * 3.3 + 2.2) - 0.009 * Math.sin(u * 8.7 + 1));
};
const rbNear = (w: number, h: number, x: number) => {
  const u = x / w;
  return h * (0.712 - 0.022 * Math.sin(u * 2.4 + 0.3) - 0.006 * Math.sin(u * 6.9 + 2));
};

/** Céu nublado (manto) e a massa de chuva indo embora (com borda iluminada). */
function rbSkyMaps() {
  return alphaMaps("rbSky", 256, 192, 3, (u, v, o) => {
    const n = fbm(u * 3, v * 2.2, 1e6, 1e6, 5, 61);
    const n2 = fbm(u * 7 + 5, v * 5, 1e6, 1e6, 4, 67);
    // 0: manto cinza (começo): quase tudo coberto, com variações.
    o[0] = smooth(0.25, 0.7, n + 0.15 - v * 0.15) * (0.75 + 0.25 * n2);
    // 1: nuvem de chuva que se afasta (alto, à direita).
    const mass = n * 0.9 + 0.55 * smooth(0.25, 1, u) - 0.75 * smooth(0.15, 0.85, v) + 0.1 * (n2 - 0.5);
    o[1] = smooth(0.42, 0.62, mass);
    // 2: borda da massa (onde a luz bate).
    o[2] = o[1] * (1 - smooth(0.5, 0.72, mass + 0.03)) * (0.6 + 0.6 * n2);
  });
}

/** Paisagem inteira (céu + colinas + campo), versão do começo (r = 0) ou do céu aberto (r = 1). */
function paintRainbowBack(g: G, w: number, h: number, r: number) {
  const hy = h * 0.62;
  // Céu.
  const gr = g.createLinearGradient(0, 0, 0, hy);
  if (r < 0.5) {
    gr.addColorStop(0, hsla(216, 14, 36, 1));
    gr.addColorStop(0.5, hsla(212, 14, 54, 1));
    gr.addColorStop(1, hsla(206, 16, 70, 1));
  } else {
    gr.addColorStop(0, hsla(213, 40, 34, 1));
    gr.addColorStop(0.45, hsla(206, 42, 54, 1));
    gr.addColorStop(0.8, hsla(196, 34, 70, 1));
    gr.addColorStop(1, hsla(42, 48, 80, 1));
  }
  g.fillStyle = gr;
  g.fillRect(0, 0, w, hy + 2);
  const [over, mass, rim] = rbSkyMaps();
  if (r < 0.5) {
    g.globalAlpha = 0.6;
    g.drawImage(tinted(over, hsla(218, 12, 40, 1)), 0, 0, w, hy);
    g.globalAlpha = 0.3;
    g.drawImage(tinted(mass, hsla(220, 14, 32, 1)), 0, 0, w, hy);
    g.globalAlpha = 1;
  } else {
    // Luz do sol (fora da tela, à esquerda e atrás de nós).
    g.globalCompositeOperation = "lighter";
    const sg = g.createRadialGradient(-w * 0.1, -h * 0.02, 0, -w * 0.1, -h * 0.02, Math.max(w, h) * 0.75);
    sg.addColorStop(0, hsla(40, 70, 62, 0.35));
    sg.addColorStop(0.4, hsla(36, 60, 55, 0.12));
    sg.addColorStop(1, hsla(36, 60, 50, 0));
    g.fillStyle = sg;
    g.fillRect(0, 0, w, hy);
    g.globalCompositeOperation = "source-over";
    // Massa de chuva indo embora: fundo escuro onde o arco-íris brilha.
    g.globalAlpha = 0.72;
    g.drawImage(tinted(mass, hsla(222, 15, 38, 1)), 0, 0, w, hy);
    g.globalAlpha = 0.5;
    g.drawImage(tinted(rim, hsla(36, 45, 82, 1)), 0, 0, w, hy);
    g.globalAlpha = 1;
  }
  topShade(g, w, h, 0.3);

  // Colinas ao longe (azuladas, com névoa da chuva).
  const far = landPath(w, h, (x) => rbFar(w, h, x));
  g.fillStyle = r < 0.5 ? hsla(190, 10, 44, 1) : hsla(170, 20, 48, 1);
  g.fill(far);
  treeRow(g, w, (x) => rbFar(w, h, x) + 1, 22, 450, 1.6 * (h / 860), 3.2 * (h / 860), r < 0.5 ? hsla(190, 10, 38, 1) : hsla(165, 20, 40, 1), "rgba(0,0,0,0)");
  const mist = g.createLinearGradient(0, h * 0.56, 0, h * 0.66);
  mist.addColorStop(0, hsla(200, 20, 85, 0));
  mist.addColorStop(0.7, hsla(200, 20, 85, r < 0.5 ? 0.3 : 0.22));
  mist.addColorStop(1, hsla(200, 20, 85, 0));
  g.fillStyle = mist;
  g.fillRect(0, h * 0.56, w, h * 0.1);

  // Colina do meio com árvores redondas.
  const mid = landPath(w, h, (x) => rbMid(w, h, x));
  const mg = g.createLinearGradient(0, h * 0.6, 0, h * 0.72);
  if (r < 0.5) {
    mg.addColorStop(0, hsla(140, 14, 36, 1));
    mg.addColorStop(1, hsla(135, 16, 26, 1));
  } else {
    mg.addColorStop(0, hsla(105, 34, 46, 1));
    mg.addColorStop(1, hsla(120, 30, 30, 1));
  }
  g.fillStyle = mg;
  g.fill(mid);
  const s = h / 860;
  mottle(g, mid, 0, h * 0.58, w, h * 0.16, r < 0.5 ? hsla(150, 20, 18, 1) : hsla(130, 35, 18, 1), r < 0.5 ? hsla(100, 15, 55, 1) : hsla(70, 50, 62, 1), 0.3, 0.12);
  treeRow(g, w, (x) => rbMid(w, h, x), 26, 500, 5 * s, 9 * s, r < 0.5 ? hsla(150, 16, 22, 1) : hsla(135, 32, 19, 1), r < 0.5 ? hsla(130, 12, 34, 0.5) : hsla(85, 40, 40, 0.55));

  // Campo da frente.
  const near = landPath(w, h, (x) => rbNear(w, h, x));
  const ng = g.createLinearGradient(0, h * 0.68, 0, h);
  if (r < 0.5) {
    ng.addColorStop(0, hsla(110, 18, 38, 1));
    ng.addColorStop(0.35, hsla(118, 20, 26, 1));
    ng.addColorStop(1, hsla(125, 22, 11, 1));
  } else {
    ng.addColorStop(0, hsla(88, 44, 50, 1));
    ng.addColorStop(0.35, hsla(100, 40, 34, 1));
    ng.addColorStop(1, hsla(118, 36, 12, 1));
  }
  g.fillStyle = ng;
  g.fill(near);
  mottle(g, near, 0, h * 0.68, w, h * 0.32, r < 0.5 ? hsla(130, 22, 14, 1) : hsla(120, 36, 16, 1), r < 0.5 ? hsla(100, 18, 50, 1) : hsla(65, 55, 62, 1), 0.3, 0.12);
  // Luz batendo mais à esquerda (o sol vem de lá).
  if (r >= 0.5) {
    g.save();
    g.clip(near);
    g.globalCompositeOperation = "lighter";
    const lg = g.createRadialGradient(0, h * 0.72, 0, 0, h * 0.72, w * 0.9);
    lg.addColorStop(0, hsla(50, 60, 50, 0.16));
    lg.addColorStop(1, hsla(50, 60, 50, 0));
    g.fillStyle = lg;
    g.fillRect(0, h * 0.6, w, h * 0.4);
    g.restore();
  }
  g.save();
  g.clip(near);
  const top = (x: number) => rbNear(w, h, x);
  const cols = r < 0.5
    ? [hsla(110, 20, 44, 0.5), hsla(120, 22, 20, 0.55), hsla(100, 16, 34, 0.5)]
    : [hsla(80, 50, 60, 0.45), hsla(115, 38, 20, 0.5), hsla(95, 42, 42, 0.5), hsla(60, 50, 70, 0.3)];
  grassStrokes(g, w, top, h * 1.02, Math.round(w * 5), 700, cols, 3 * s, 26 * s, 0.1);
  g.restore();
  uiShade(g, w, h, 0.7, 0.5);
}

/** Arco-íris (primário + secundário fraquinho), recortado pela colina do meio. */
function rainbowLayer(w: number, h: number, d: number) {
  const { cx, cy, R, bw, R2 } = rbGeo(w, h);
  const x0 = Math.max(0, Math.floor(cx - R2 - bw * 2));
  const x1 = Math.min(w, Math.ceil(cx + R2 + bw * 2));
  const y0 = Math.max(0, Math.floor(cy - R2 - bw * 2));
  const y1 = Math.ceil(h * 0.68);
  const cw = x1 - x0;
  const ch = y1 - y0;
  return {
    x0, y0,
    c: baked(`rb|${w}x${h}@${d}`, cw, ch, d, (g) => {
      g.translate(-x0, -y0);
      // Céu um pouco mais claro por dentro do arco (acontece de verdade).
      const ig = g.createRadialGradient(cx, cy, R * 0.55, cx, cy, R - bw);
      ig.addColorStop(0, "rgba(255,255,255,0)");
      ig.addColorStop(1, "rgba(255,250,240,0.1)");
      g.fillStyle = ig;
      g.beginPath();
      g.arc(cx, cy, R - bw, 0, TAU);
      g.fill();
      // Faixas de cor: vermelho por fora, violeta por dentro.
      // Faixas bem distintas (com pequenos patamares em cada cor), bordas ainda macias.
      const spec: [number, number][] = [[0, 356], [0.1, 2], [0.2, 26], [0.3, 34], [0.38, 52], [0.46, 56], [0.55, 115], [0.63, 128], [0.72, 205], [0.82, 222], [0.9, 268], [1, 276]];
      const hueAt = (s: number) => {
        for (let i = 1; i < spec.length; i++) {
          if (s <= spec[i][0]) {
            const k = (s - spec[i - 1][0]) / (spec[i][0] - spec[i - 1][0]);
            return lerp(spec[i - 1][1], spec[i][1], k);
          }
        }
        return 276;
      };
      const N = 36;
      const band = (rad: number, width: number, alpha: number, flip: boolean) => {
        g.lineWidth = (width / N) * 1.8;
        for (let i = 0; i <= N; i++) {
          const s = i / N;
          const hh = hueAt(flip ? 1 - s : s);
          const a = alpha * Math.pow(Math.sin(Math.PI * clamp01(s * 0.92 + 0.04)), 0.7);
          // Saturação alta; amarelo mais claro, azul/violeta um pouco mais escuros (como no céu de verdade).
          const L = hh > 40 && hh < 70 ? 62 : hh > 180 ? 58 : hh > 90 ? 50 : 56;
          g.strokeStyle = hsla(hh, hh > 90 && hh < 180 ? 72 : 95, L, a);
          g.beginPath();
          g.arc(cx, cy, rad - s * width, Math.PI, TAU);
          g.stroke();
        }
      };
      band(R, bw, 0.9, false);
      band(R2 + bw * 1.5, bw * 1.5, 0.1, true);
      // Some aos pés (névoa) e fica mais fraco à direita.
      g.globalCompositeOperation = "destination-in";
      const vg = g.createLinearGradient(0, cy - R2, 0, h * 0.64);
      vg.addColorStop(0, "rgba(0,0,0,1)");
      vg.addColorStop(0.6, "rgba(0,0,0,0.9)");
      vg.addColorStop(1, "rgba(0,0,0,0.35)");
      g.fillStyle = vg;
      g.fillRect(x0, y0, cw, ch);
      const hg = g.createLinearGradient(cx - R2, 0, cx + R2, 0);
      hg.addColorStop(0, "rgba(0,0,0,0.85)");
      hg.addColorStop(0.35, "rgba(0,0,0,1)");
      hg.addColorStop(1, "rgba(0,0,0,0.55)");
      g.fillStyle = hg;
      g.fillRect(x0, y0, cw, ch);
      g.globalCompositeOperation = "destination-out";
      g.fill(landPath(w, h, (x) => rbMid(w, h, x) + 2));
      g.globalCompositeOperation = "source-over";
    }, true),
  };
}

/** Florzinhas do campo na cor escolhida (faixa de baixo, barata). */
function rbFlowers(w: number, h: number, d: number, q: number) {
  const y0 = Math.floor(h * 0.68);
  return {
    y0,
    c: baked(`rbFl|${q}|${w}x${h}@${d}`, w, h - y0, d, (g) => {
      g.translate(0, -y0);
      const top = (x: number) => rbNear(w, h, x) + 4;
      const s = h / 860;
      meadowDots(g, w, top, h * 0.9, Math.round(w * 0.9), 900,
        [hsla(50, 30, 92, 0.85), hsla(petalHue(q), 55, 72, 0.8), hsla(48, 85, 62, 0.85), hsla(q, 45, 76, 0.75)], 0.7 * s, 3.2 * s);
      uiShade(g, w, h, 0.7, 0.5);
    }, true),
  };
}

interface Blade {
  x: number;
  hgt: number;
  lean: number;
  wid: number;
  drop: boolean;
}
const BLADES: Blade[] = Array.from({ length: 26 }, (_, i) => {
  const side = i % 2 === 0 ? 0 : 1;
  const x = side === 0 ? rand(i + 70) * 0.26 : 1 - rand(i + 70) * 0.26;
  return {
    x,
    hgt: 0.1 + 0.12 * rand(i + 90) * (1 - Math.abs(x - (side === 0 ? 0 : 1)) * 2.2),
    lean: (side === 0 ? 1 : -1) * (0.15 + 0.35 * rand(i + 110)),
    wid: 0.006 + 0.006 * rand(i + 130),
    drop: rand(i + 150) < 0.45,
  };
});

const RB_CLOUDS: Cloud[] = [
  { seed: 3, y: 0.08, sw: 0.62, speed: 4, x0: 0.15, a: 0.85 },
  { seed: 5, y: 0.3, sw: 0.4, speed: 6, x0: 0.62, a: 0.8 },
];

/** Arco-íris: campo depois da chuva; o céu abre aos poucos e o arco-íris vai ficando mais vivo. */
export function joyRainbow(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  frameStart(t);
  const d = dens(ctx);
  const q = qh(hue);
  const k = ease(clamp01(progress * 1.8)); // céu abrindo (acompanha o arco-íris)
  // Arco-íris aparecendo: já bem visível por volta de 20–25% da sessão e depois ainda mais vivo.
  const vis = 0.72 * smooth(0.03, 0.22, progress) + 0.28 * smooth(0.22, 0.85, progress);

  const E = baked(`rbE|${w}x${h}@${d}`, w, h, d, (g) => paintRainbowBack(g, w, h, 0));
  const L = baked(`rbL|${w}x${h}@${d}`, w, h, d, (g) => paintRainbowBack(g, w, h, 1), k < 0.04);
  if (k < 0.999 || !L) put(ctx, E, 0, 0, d);
  put(ctx, L, 0, 0, d, L ? k : 0);

  // Nuvens claras andando devagar.
  // Nuvens claras andando devagar (cinzentas no começo, brancas com o sol).
  if (k < 0.98) drawClouds(ctx, w, h, t, d, RB_CLOUDS, hsla(214, 12, 50, 1), hsla(210, 10, 76, 1), 0.7 * (1 - k));
  if (k > 0.02) drawClouds(ctx, w, h, t, d, RB_CLOUDS, hsla(214, 22, 70, 1), hsla(40, 40, 96, 1), k);

  // Arco-íris.
  if (vis > 0.01) {
    const rb = rainbowLayer(w, h, d);
    put(ctx, rb.c, rb.x0, rb.y0, d, vis * (0.82 + 0.18 * breath));
    ctx.globalCompositeOperation = "lighter";
    put(ctx, rb.c, rb.x0, rb.y0, d, vis * (0.06 + 0.2 * breath));
    ctx.globalCompositeOperation = "source-over";
  }

  // Luz do sol que respira (canto de cima à esquerda).
  ctx.globalCompositeOperation = "lighter";
  const sunTint = hueNear(42, q) * 0.15 + 42 * 0.85;
  blob(ctx, glow(sunTint, 60, 62), 0, h * 0.06, w * 0.55, h * 0.3, k * (0.08 + 0.12 * breath));

  // Últimos pingos de chuva (só no começo).
  const rainA = 1 - smooth(0.05, 0.3, progress);
  if (rainA > 0.01) {
    ctx.strokeStyle = hsla(205, 20, 85, 0.22 * rainA);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 46; i++) {
      const sp = 260 + 140 * rand(i + 3);
      const x = rand(i + 11) * (w + 40) - (t * 20) % 40;
      const y = (rand(i + 17) * h + t * sp) % (h * 0.95);
      ctx.moveTo(x, y);
      ctx.lineTo(x - 2, y + 12);
    }
    ctx.stroke();
  }

  // Gotas brilhando na grama (mais com o sol).
  const spark = glowSprite(hueNear(50, q) * 0.3 + 50 * 0.7, 88, 40);
  for (let i = 0; i < 38; i++) {
    const x = rand(i * 3.1 + 40) * w;
    const y0 = rbNear(w, h, x) + 4;
    const y = lerp(y0, h * 0.86, Math.pow(rand(i * 5.7 + 41), 0.9));
    const fl = Math.pow(Math.max(0, Math.sin(t * (0.8 + rand(i + 42) * 1.2) + rand(i + 43) * TAU)), 6);
    if (fl < 0.03) continue;
    const z = (y - y0) / (h * 0.15);
    light(ctx, spark, x, y, (1.6 + 3.2 * z) * (0.9 + 0.25 * breath), fl * (0.25 + 0.6 * k));
  }
  ctx.globalCompositeOperation = "source-over";

  // Florzinhas coloridas.
  const fl = rbFlowers(w, h, d, q);
  put(ctx, fl.c, 0, fl.y0, d, 0.55 + 0.45 * k);

  // Capim alto nos cantos, com gotas penduradas.
  const s = h / 860;
  ctx.fillStyle = hsla(125, 30, 9, 0.95);
  ctx.beginPath();
  const drops: [number, number, number][] = [];
  for (let i = 0; i < BLADES.length; i++) {
    const b = BLADES[i];
    const bx = b.x * w;
    const H = b.hgt * h;
    const sway = Math.sin(t * 0.8 + i * 1.3) * 3 * s + Math.sin(t * 1.9 + i) * 1 * s;
    const tx = bx + b.lean * H + sway;
    const ty = h - H;
    const bw = b.wid * w;
    ctx.moveTo(bx - bw, h + 2);
    ctx.quadraticCurveTo(bx - bw * 0.4 + b.lean * H * 0.2, h - H * 0.55, tx, ty);
    ctx.quadraticCurveTo(bx + bw * 0.6 + b.lean * H * 0.3, h - H * 0.5, bx + bw, h + 2);
    ctx.closePath();
    if (b.drop) drops.push([tx - b.lean * 2 * s, ty + 3 * s, i]);
  }
  ctx.fill();
  // Gotas: corpo translúcido, reflexo claro e um brilho que acende no inspirar.
  ctx.fillStyle = hsla(195, 30, 78, 0.35);
  ctx.beginPath();
  for (const [x, y] of drops) {
    ctx.moveTo(x + 2.4 * s, y);
    ctx.arc(x, y, 2.4 * s, 0, TAU);
  }
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.beginPath();
  for (const [x, y] of drops) {
    ctx.moveTo(x - 0.7 * s + 0.8 * s, y - 0.8 * s);
    ctx.arc(x - 0.7 * s, y - 0.8 * s, 0.8 * s, 0, TAU);
  }
  ctx.fill();
  ctx.globalCompositeOperation = "lighter";
  for (const [x, y, i] of drops) {
    const tw = 0.5 + 0.5 * Math.sin(t * 1.3 + i * 2.1);
    light(ctx, spark, x - 0.6 * s, y - 0.8 * s, (4 + 3 * breath) * s, (0.2 + 0.5 * k) * tw * (0.6 + 0.4 * breath));
  }
  ctx.globalCompositeOperation = "source-over";
}

// =====================================================================================
// 2) PIPAS — céu azul de verão, nuvens fofas e pipas balançando ao vento
// =====================================================================================

const kCrest = (w: number, h: number, x: number) => {
  const u = x / w;
  return h * (0.805 - 0.07 * Math.exp(-Math.pow((u - 0.74) / 0.36, 2)) - 0.008 * Math.sin(u * 7 + 1));
};
const kFar = (w: number, h: number, x: number) => {
  const u = x / w;
  return h * (0.735 - 0.014 * Math.sin(u * 4.2 + 0.7) - 0.008 * Math.sin(u * 10.5 + 2.1));
};

function cirrusMap() {
  return alphaMaps("kCirrus", 256, 128, 1, (u, v, o) => {
    const n = fbm(u * 2 + v * 0.6, v * 9, 1e6, 1e6, 5, 83);
    o[0] = smooth(0.5, 0.75, n) * smooth(0, 0.3, v) * smooth(1, 0.6, v) * 0.7;
  });
}

function paintKiteBack(g: G, w: number, h: number) {
  const hz = h * 0.74;
  const gr = g.createLinearGradient(0, 0, 0, hz);
  gr.addColorStop(0, hsla(213, 54, 38, 1));
  gr.addColorStop(0.35, hsla(207, 56, 53, 1));
  gr.addColorStop(0.75, hsla(198, 52, 69, 1));
  gr.addColorStop(1, hsla(46, 46, 82, 1));
  g.fillStyle = gr;
  g.fillRect(0, 0, w, hz + 2);
  // Sol alto à direita (fora da tela): luz morna entrando.
  g.globalCompositeOperation = "lighter";
  const sg = g.createRadialGradient(w * 1.05, -h * 0.04, 0, w * 1.05, -h * 0.04, Math.max(w, h) * 0.7);
  sg.addColorStop(0, hsla(45, 70, 70, 0.4));
  sg.addColorStop(0.3, hsla(42, 60, 60, 0.14));
  sg.addColorStop(1, hsla(40, 60, 55, 0));
  g.fillStyle = sg;
  g.fillRect(0, 0, w, hz);
  g.globalCompositeOperation = "source-over";
  // Fiapos de nuvem bem altos.
  g.globalAlpha = 0.35;
  g.drawImage(tinted(cirrusMap()[0], hsla(205, 40, 92, 1)), -w * 0.1, h * 0.06, w * 1.3, h * 0.22);
  g.globalAlpha = 1;
  topShade(g, w, h, 0.32);

  // Morros ao longe (azulados pela distância).
  g.fillStyle = hsla(185, 22, 60, 1);
  g.fill(landPath(w, h, (x) => kFar(w, h, x)));
  g.fillStyle = hsla(150, 20, 50, 0.9);
  g.fill(landPath(w, h, (x) => kFar(w, h, x) + h * 0.016 + Math.sin(x * 0.02) * 2));

  // Morro de verão (capim dourado-esverdeado).
  const hill = landPath(w, h, (x) => kCrest(w, h, x));
  const hg = g.createLinearGradient(0, h * 0.72, 0, h);
  hg.addColorStop(0, hsla(70, 46, 54, 1));
  hg.addColorStop(0.3, hsla(85, 42, 38, 1));
  hg.addColorStop(1, hsla(105, 36, 12, 1));
  g.fillStyle = hg;
  g.fill(hill);
  const s = h / 860;
  // Árvore solitária na crista + sombra para a esquerda (o sol está à direita).
  const tx = w * 0.84;
  const ty = kCrest(w, h, tx);
  g.save();
  g.clip(hill);
  g.fillStyle = hsla(100, 40, 18, 0.45);
  g.beginPath();
  g.ellipse(tx - 30 * s, ty + 4 * s, 40 * s, 5 * s, 0, 0, TAU);
  g.fill();
  const top = (x: number) => kCrest(w, h, x);
  grassStrokes(g, w, top, h * 1.02, Math.round(w * 5), 1200,
    [hsla(62, 55, 66, 0.45), hsla(95, 40, 22, 0.5), hsla(78, 45, 46, 0.5), hsla(50, 60, 74, 0.3)], 3 * s, 28 * s, -0.2);
  meadowDots(g, w, (x) => kCrest(w, h, x) + 4, h * 0.95, Math.round(w * 0.5), 1300,
    [hsla(52, 85, 66, 0.85), hsla(45, 25, 94, 0.8)], 0.7 * s, 2.6 * s);
  g.restore();
  g.strokeStyle = hsla(28, 30, 16, 1);
  g.lineCap = "round";
  g.lineWidth = 3.2 * s;
  g.beginPath();
  g.moveTo(tx, ty + 2 * s);
  g.quadraticCurveTo(tx + 1.5 * s, ty - 12 * s, tx - 1 * s, ty - 24 * s);
  g.moveTo(tx, ty - 12 * s);
  g.lineWidth = 1.8 * s;
  g.quadraticCurveTo(tx + 5 * s, ty - 18 * s, tx + 8 * s, ty - 26 * s);
  g.stroke();
  // Copa: muitos tufos pequenos dentro de uma elipse; os de cima à direita pegam sol.
  const crown = new Path2D();
  const lit = new Path2D();
  const cx = tx;
  const cy = ty - 34 * s;
  for (let i = 0; i < 70; i++) {
    const a = rand(i + 1440) * TAU;
    const rr = Math.sqrt(rand(i + 1450));
    const bx = cx + Math.cos(a) * rr * 19 * s;
    const by = cy + Math.sin(a) * rr * 14 * s;
    const br = (3 + 3.5 * rand(i + 1460)) * s;
    crown.moveTo(bx + br, by);
    crown.ellipse(bx, by, br, br * 0.85, 0, 0, TAU);
    if (Math.cos(a) * 0.6 - Math.sin(a) > 0.3 && rr > 0.4) {
      lit.moveTo(bx + br * 0.2 + br * 0.55, by - br * 0.25);
      lit.ellipse(bx + br * 0.2, by - br * 0.25, br * 0.55, br * 0.45, 0, 0, TAU);
    }
  }
  g.fillStyle = hsla(112, 32, 16, 1);
  g.fill(crown);
  g.fillStyle = hsla(78, 45, 40, 0.75);
  g.fill(lit);
  uiShade(g, w, h, 0.72, 0.5);
}

interface Kite {
  bx: number;
  by: number;
  size: number; // fração da largura (com limite pela altura)
  cols: [number, number, number][]; // dois tons: [matiz, saturação, luz]
  lag: number;
  ph: number;
  ax: number; // onde a linha termina (fração da largura, embaixo)
  haze: number;
}

/** Pipa losango: 4 panos (dois tons), varetas, linha e rabiola com laços. */
function drawKite(ctx: G, f: Frame, K: Kite, i: number) {
  const { w, h, t } = f;
  const S = Math.min(w * K.size, h * K.size * 0.6);
  const b = f.breathAt(t - K.lag);
  const x = w * K.bx + Math.sin(t * 0.33 + K.ph) * w * 0.045 + Math.sin(t * 0.87 + K.ph * 2) * w * 0.012;
  const y = h * K.by + (0.5 - b) * h * 0.1 + Math.sin(t * 0.52 + K.ph) * h * 0.012;
  const vx = Math.cos(t * 0.33 + K.ph) * 0.33 * 0.045 * w;
  const rot = 0.12 * Math.sin(t * 0.61 + K.ph) + 0.05 * Math.sin(t * 1.7 + K.ph) + vx * 0.004 - 0.12;
  const cs = Math.cos(rot);
  const sn = Math.sin(rot);
  const P = (lx: number, ly: number): [number, number] => [x + lx * cs - ly * sn, y + lx * sn + ly * cs];
  const T = P(0, -0.8 * S);
  const B = P(0, 1.4 * S);
  const Lp = P(-0.78 * S, 0);
  const Rp = P(0.78 * S, 0);
  const Cp = P(0, 0);
  const bridle = P(0, 0.35 * S);
  const hz = K.haze;
  const [c0, c1] = K.cols;
  const h0 = c0[0];
  // dl = sombra/luz do pano; o ar (haze) clareia e tira a cor das pipas de longe.
  const col = (c: [number, number, number], dl: number) => hsla(c[0], c[1] * (1 - 0.35 * hz), lerp(c[2] + dl, 78, hz * 0.5), 1);

  // Linha até a pessoa (lá embaixo, fora da tela), com barriga para o lado do vento.
  const ax = w * K.ax;
  const ay = h + 30;
  ctx.strokeStyle = hsla(40, 30, 92, 0.42 * (1 - 0.4 * hz));
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(bridle[0], bridle[1]);
  ctx.quadraticCurveTo(lerp(bridle[0], ax, 0.55) + w * 0.06, lerp(bridle[1], ay, 0.5) + h * 0.05, ax, ay);
  ctx.stroke();

  // Rabiola: desce e é levada pelo vento (para a direita), ondulando.
  const N = 15;
  const seg = S * 0.3;
  let px = B[0];
  let py = B[1];
  const pts: [number, number][] = [[px, py]];
  for (let j = 1; j <= N; j++) {
    const a = Math.PI / 2 - 0.55 - 0.25 * (j / N) + 0.35 * Math.sin(t * 2.6 - j * 0.55 + K.ph) * (0.3 + 0.7 * j / N) + rot * 0.8;
    px += Math.cos(a) * seg;
    py += Math.sin(a) * seg;
    pts.push([px, py]);
  }
  ctx.strokeStyle = hsla(30, 15, 25, 0.55 * (1 - 0.4 * hz));
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let j = 1; j <= N; j++) ctx.lineTo(pts[j][0], pts[j][1]);
  ctx.stroke();
  // Laços (gravatinhas) ao longo da rabiola.
  for (let j = 3; j <= N; j += 3) {
    const [qx, qy] = pts[j];
    const [ox, oy] = pts[j - 1];
    const ang = Math.atan2(qy - oy, qx - ox) + Math.PI / 2;
    const bs = S * 0.26 * (1 - 0.35 * j / N);
    const ca = Math.cos(ang) * bs;
    const sa = Math.sin(ang) * bs;
    const flut = 0.55 + 0.45 * Math.sin(t * 5 + j + i);
    ctx.fillStyle = col(j % 2 ? c0 : c1, -2);
    ctx.beginPath();
    ctx.moveTo(qx, qy);
    ctx.lineTo(qx + ca - sa * 0.35 * flut, qy + sa + ca * 0.35 * flut);
    ctx.lineTo(qx + ca + sa * 0.35 * flut, qy + sa - ca * 0.35 * flut);
    ctx.closePath();
    ctx.moveTo(qx, qy);
    ctx.lineTo(qx - ca - sa * 0.35 * flut, qy - sa + ca * 0.35 * flut);
    ctx.lineTo(qx - ca + sa * 0.35 * flut, qy - sa - ca * 0.35 * flut);
    ctx.closePath();
    ctx.fill();
  }

  // Panos (o vento enche o tecido: bordas levemente curvas); luz vem de cima à direita.
  const tri = (a: [number, number], b2: [number, number], c: [number, number], color: string, bulge: number) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    const mx = (a[0] + b2[0]) / 2 + (b2[1] - a[1]) * bulge;
    const my = (a[1] + b2[1]) / 2 - (b2[0] - a[0]) * bulge;
    ctx.quadraticCurveTo(mx, my, b2[0], b2[1]);
    ctx.lineTo(c[0], c[1]);
    ctx.closePath();
    ctx.fill();
  };
  tri(T, Rp, Cp, col(c0, 4), -0.04); // cima-direita (mais claro)
  tri(Lp, T, Cp, col(c1, 0), -0.04);
  tri(Rp, B, Cp, col(c1, -6), -0.03);
  tri(B, Lp, Cp, col(c0, -12), -0.03); // baixo-esquerda (sombra)
  // Brilho do sol atravessando o pano.
  ctx.globalCompositeOperation = "lighter";
  ctx.fillStyle = hsla(48, 70, 70, 0.12 + 0.08 * b);
  ctx.beginPath();
  ctx.moveTo(T[0], T[1]);
  ctx.lineTo(Rp[0], Rp[1]);
  ctx.lineTo(Cp[0], Cp[1]);
  ctx.closePath();
  ctx.fill();
  ctx.globalCompositeOperation = "source-over";
  // Varetas e borda.
  ctx.strokeStyle = hsla(30, 25, 18, 0.7 * (1 - 0.5 * hz));
  ctx.lineWidth = Math.max(0.7, S * 0.03);
  ctx.beginPath();
  ctx.moveTo(T[0], T[1]);
  ctx.lineTo(B[0], B[1]);
  const bow = P(0, -0.06 * S);
  ctx.moveTo(Lp[0], Lp[1]);
  ctx.quadraticCurveTo(bow[0], bow[1], Rp[0], Rp[1]);
  ctx.stroke();
  ctx.strokeStyle = hsla(h0, 40, 22, 0.55 * (1 - 0.5 * hz));
  ctx.lineWidth = Math.max(0.8, S * 0.03);
  ctx.beginPath();
  ctx.moveTo(T[0], T[1]);
  ctx.lineTo(Rp[0], Rp[1]);
  ctx.lineTo(B[0], B[1]);
  ctx.lineTo(Lp[0], Lp[1]);
  ctx.closePath();
  ctx.stroke();
}

const KITE_CLOUDS: Cloud[] = [
  { seed: 11, y: 0.15, sw: 0.62, speed: 5, x0: 0.1, a: 0.95 },
  { seed: 13, y: 0.33, sw: 0.44, speed: 7, x0: 0.55, a: 0.95 },
  { seed: 17, y: 0.5, sw: 0.34, speed: 4, x0: 0.25, a: 0.9 },
  { seed: 19, y: 0.6, sw: 0.24, speed: 3, x0: 0.8, a: 0.85 },
  { seed: 23, y: 0.66, sw: 0.16, speed: 2, x0: 0.45, a: 0.8 },
];

interface Tuft {
  x: number;
  hgt: number;
  lean: number;
}
const TUFTS: Tuft[] = Array.from({ length: 40 }, (_, i) => ({
  x: rand(i + 1500),
  hgt: 0.04 + 0.06 * rand(i + 1530),
  lean: (rand(i + 1560) - 0.3) * 0.5,
}));

/** Pipas: céu azul de verão; inspirar = as pipas sobem, soltar = descem devagar. */
export function joyKites(f: Frame) {
  const { ctx, w, h, t, breath, hue } = f;
  frameStart(t);
  const d = dens(ctx);
  const q = qh(hue);

  put(ctx, baked(`kB|${w}x${h}@${d}`, w, h, d, (g) => paintKiteBack(g, w, h)), 0, 0, d);

  // Brilho do sol que respira (canto de cima à direita).
  ctx.globalCompositeOperation = "lighter";
  blob(ctx, glow(46, 65, 66), w, 0, w * 0.5, h * 0.24, 0.1 + 0.1 * breath);
  ctx.globalCompositeOperation = "source-over";

  drawClouds(ctx, w, h, t, d, KITE_CLOUDS, hsla(212, 26, 74, 1), hsla(44, 45, 97, 1));

  // Três pipas: a de longe mais clarinha (ar no meio).
  const kites: Kite[] = [
    { bx: 0.56, by: 0.15, size: 0.06, cols: [[218, 62, 40], [48, 88, 58]], lag: 0.8, ph: 4.1, ax: 0.6, haze: 0.4 },
    { bx: 0.72, by: 0.29, size: 0.09, cols: [[8, 72, 52], [44, 40, 90]], lag: 0.4, ph: 2.0, ax: 0.42, haze: 0.15 },
    { bx: 0.34, by: 0.38, size: 0.13, cols: [[q, 66, 52], [42, 90, 58]], lag: 0, ph: 0.3, ax: 0.3, haze: 0 },
  ];
  for (let i = 0; i < kites.length; i++) drawKite(ctx, f, kites[i], i);

  // Sementes de dente-de-leão levadas pelo vento.
  ctx.globalCompositeOperation = "lighter";
  const seedS = glowSprite(45, 92, 20);
  for (let i = 0; i < 14; i++) {
    const sp = 14 + 12 * rand(i + 1600);
    const x = ((rand(i + 1610) * (w + 60) + t * sp) % (w + 60)) - 30;
    const y = h * (0.3 + 0.5 * rand(i + 1620)) + Math.sin(t * 0.7 + i) * 14 - t * 2 % 40;
    light(ctx, seedS, x, y, 2.2 + 1.5 * rand(i + 1630), 0.35 + 0.25 * Math.sin(t + i));
  }
  ctx.globalCompositeOperation = "source-over";

  // Capim da frente balançando ao vento.
  const s = h / 860;
  ctx.fillStyle = hsla(100, 34, 10, 0.92);
  ctx.beginPath();
  for (let i = 0; i < TUFTS.length; i++) {
    const tf = TUFTS[i];
    const bx = tf.x * w;
    const H = tf.hgt * h;
    const sway = (Math.sin(t * 1.1 + bx * 0.02) * 4 + Math.sin(t * 2.3 + i) * 1.5) * s;
    const tx = bx + tf.lean * H + sway + 3 * s;
    const bw = 2.2 * s;
    ctx.moveTo(bx - bw, h + 2);
    ctx.quadraticCurveTo(bx + tf.lean * H * 0.3, h - H * 0.6, tx, h - H);
    ctx.quadraticCurveTo(bx + bw + tf.lean * H * 0.3, h - H * 0.5, bx + bw, h + 2);
    ctx.closePath();
  }
  ctx.fill();
}

// =====================================================================================
// 3) BORBOLETAS — jardim ensolarado, flores e borboletas voando
// =====================================================================================

const bMeadow = (w: number, h: number, x: number) => {
  const u = x / w;
  return h * (0.585 - 0.012 * Math.sin(u * 3.7 + 0.8) - 0.006 * Math.sin(u * 9.1 + 2));
};

function paintButterflyBack(g: G, w: number, h: number) {
  const s = h / 860;
  const m = Math.max(w, h);
  // Fundo desfocado (lente com foco nas flores): copas no alto, clareira de luz no meio, campo embaixo.
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, hsla(168, 26, 15, 1));
  gr.addColorStop(0.2, hsla(150, 20, 26, 1));
  gr.addColorStop(0.42, hsla(50, 34, 62, 1));
  gr.addColorStop(0.55, hsla(72, 28, 55, 1));
  gr.addColorStop(0.75, hsla(98, 32, 34, 1));
  gr.addColorStop(1, hsla(115, 32, 12, 1));
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
  // Céu claro aparecendo entre as folhas.
  for (let i = 0; i < 10; i++) {
    const x = rand(i + 1990) * w;
    const y = h * (0.12 + 0.25 * rand(i + 1995));
    const r = (50 + 70 * rand(i + 1997)) * s;
    g.globalAlpha = 0.3;
    g.drawImage(glow(195, 30, 82), x - r * 1.4, y - r, r * 2.8, r * 2);
  }
  // Folhagem desfocada: manchas grandes escuras (sombra) e algumas claras (folhas no sol).
  for (let i = 0; i < 40; i++) {
    const x = rand(i + 2000) * w;
    const y = Math.pow(rand(i + 2010), 1.6) * h * 0.42;
    const r = (45 + 100 * rand(i + 2020)) * s;
    const kind = rand(i + 2030);
    const img = kind < 0.55 ? glow(165, 28, 12) : kind < 0.8 ? glow(120, 25, 22) : glow(70, 45, 52);
    g.globalAlpha = kind < 0.55 ? 0.6 : kind < 0.8 ? 0.5 : 0.3;
    g.drawImage(img, x - r * 1.3, y - r, r * 2.6, r * 2);
  }
  // Arbustos ao fundo, atrás do campo (desfocados).
  for (let i = 0; i < 24; i++) {
    const x = rand(i + 2050) * w;
    const r = (30 + 50 * rand(i + 2055)) * s;
    const y = bMeadow(w, h, x) - r * 0.35;
    g.globalAlpha = 0.45;
    g.drawImage(glow(rand(i + 2060) < 0.5 ? 130 : 95, 30, rand(i + 2065) < 0.5 ? 20 : 30), x - r * 1.5, y - r, r * 3, r * 2);
  }
  g.globalAlpha = 1;
  // Sol entrando pelo alto à esquerda + raios bem discretos.
  g.globalCompositeOperation = "lighter";
  const sx = w * 0.24;
  const sy = h * 0.22;
  const sg = g.createRadialGradient(sx, sy, 0, sx, sy, m * 0.5);
  sg.addColorStop(0, hsla(46, 75, 72, 0.32));
  sg.addColorStop(0.15, hsla(44, 65, 62, 0.14));
  sg.addColorStop(0.5, hsla(42, 60, 55, 0.04));
  sg.addColorStop(1, hsla(42, 60, 55, 0));
  g.fillStyle = sg;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 5; i++) {
    const a = 0.45 + i * 0.22 + (rand(i + 2100) - 0.5) * 0.12;
    const len = m * 0.8;
    const spread = 0.025 + 0.035 * rand(i + 2110);
    const rg = g.createLinearGradient(sx, sy, sx + Math.cos(a) * len, sy + Math.sin(a) * len);
    rg.addColorStop(0, hsla(46, 60, 70, 0.045));
    rg.addColorStop(1, hsla(46, 60, 70, 0));
    g.fillStyle = rg;
    g.beginPath();
    g.moveTo(sx, sy);
    g.lineTo(sx + Math.cos(a - spread) * len, sy + Math.sin(a - spread) * len);
    g.lineTo(sx + Math.cos(a + spread) * len, sy + Math.sin(a + spread) * len);
    g.closePath();
    g.fill();
  }
  // Bokeh: discos de luz desfocados entre as folhas (borda um pouco mais viva).
  for (let i = 0; i < 16; i++) {
    const x = rand(i + 2200) * w;
    const y = Math.pow(rand(i + 2210), 1.1) * h * 0.48;
    const r = (6 + 20 * rand(i + 2220)) * s;
    const hh = 42 + 18 * rand(i + 2230);
    const bg = g.createRadialGradient(x, y, 0, x, y, r);
    const a = 0.06 + 0.1 * rand(i + 2240);
    bg.addColorStop(0, hsla(hh, 50, 82, a * 0.6));
    bg.addColorStop(0.85, hsla(hh, 50, 84, a));
    bg.addColorStop(1, hsla(hh, 50, 84, 0));
    g.fillStyle = bg;
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
  }
  g.globalCompositeOperation = "source-over";
  topShade(g, w, h, 0.25);

  // Campo do meio com flores ao longe (pequenas, macias).
  const field = landPath(w, h, (x) => bMeadow(w, h, x));
  g.save();
  g.clip(field);
  const fg = g.createLinearGradient(0, h * 0.56, 0, h);
  fg.addColorStop(0, hsla(80, 40, 50, 0.85));
  fg.addColorStop(0.3, hsla(95, 38, 36, 1));
  fg.addColorStop(1, hsla(112, 36, 11, 1));
  g.fillStyle = fg;
  g.fillRect(0, h * 0.55, w, h * 0.45);
  const top = (x: number) => bMeadow(w, h, x);
  grassStrokes(g, w, top, h * 1.02, Math.round(w * 4.5), 2300,
    [hsla(75, 50, 62, 0.4), hsla(105, 40, 20, 0.5), hsla(90, 40, 42, 0.5)], 2.5 * s, 30 * s, 0.05);
  meadowDots(g, w, (x) => bMeadow(w, h, x) + 2, h * 0.9, Math.round(w * 1.1), 2400,
    [hsla(50, 25, 95, 0.85), hsla(50, 90, 62, 0.85), hsla(300, 35, 78, 0.7), hsla(20, 70, 70, 0.6)], 0.8 * s, 4 * s);
  g.restore();
  // Bruma de luz na linha do campo.
  const mg = g.createLinearGradient(0, h * 0.53, 0, h * 0.63);
  mg.addColorStop(0, hsla(55, 60, 80, 0));
  mg.addColorStop(0.5, hsla(55, 60, 80, 0.18));
  mg.addColorStop(1, hsla(55, 60, 80, 0));
  g.fillStyle = mg;
  g.fillRect(0, h * 0.53, w, h * 0.1);
  uiShade(g, w, h, 0.72, 0.5);
}

// ---------- Flores da frente (onde as borboletas pousam) ----------

interface Flower {
  x: number;
  y: number; // cabeça da flor (frações)
  r: number; // raio da flor (fração da largura, com limite)
  kind: 0 | 1 | 2; // 0 margarida, 1 cosmos (cor escolhida), 2 flor-amarela
  ph: number;
}
const FLOWERS: Flower[] = [
  { x: 0.15, y: 0.69, r: 0.07, kind: 0, ph: 0.2 },
  { x: 0.4, y: 0.655, r: 0.058, kind: 1, ph: 1.7 },
  { x: 0.64, y: 0.71, r: 0.075, kind: 0, ph: 3.1 },
  { x: 0.87, y: 0.66, r: 0.06, kind: 1, ph: 4.4 },
  { x: 0.3, y: 0.75, r: 0.07, kind: 2, ph: 5.2 },
  { x: 0.8, y: 0.765, r: 0.078, kind: 1, ph: 2.6 },
  { x: 0.05, y: 0.62, r: 0.045, kind: 2, ph: 0.9 },
  { x: 0.53, y: 0.615, r: 0.045, kind: 0, ph: 3.8 },
]

const flowerR = (w: number, h: number, F: Flower) => Math.min(w * F.r, h * F.r * 0.55);

/** Cabeça da flor vista de leve de cima (sprite pequeno por cor). */
function flowerSprite(kind: number, q: number, R: number, d: number) {
  const Rr = Math.round(R);
  const S = Rr * 2 + 4;
  return baked(`fl${kind}|${kind === 1 ? q : 0}|${Rr}@${d}`, S, S, d, (g) => {
    const c = S / 2;
    const n = kind === 0 ? 16 : kind === 1 ? 8 : 10;
    const petal = kind === 0 ? hsla(48, 30, 95, 1) : kind === 1 ? hsla(petalHue(q), 55, 70, 1) : hsla(47, 90, 60, 1);
    const petalB = kind === 0 ? hsla(220, 15, 80, 1) : kind === 1 ? hsla(petalHue(q), 50, 56, 1) : hsla(38, 85, 48, 1);
    g.save();
    g.translate(c, c);
    g.scale(1, 0.62); // perspectiva
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rand(i + kind * 30) * 0.12;
      const pl = Rr * (0.92 + 0.12 * rand(i + 40 + kind));
      const pw = kind === 0 ? Rr * 0.16 : kind === 1 ? Rr * 0.34 : Rr * 0.26;
      g.save();
      g.rotate(a);
      const pg = g.createLinearGradient(0, 0, pl, 0);
      pg.addColorStop(0, petalB);
      pg.addColorStop(0.45, petal);
      pg.addColorStop(1, petal);
      g.fillStyle = pg;
      g.beginPath();
      g.ellipse(pl * 0.52, 0, pl * 0.5, pw, 0, 0, TAU);
      g.fill();
      g.restore();
    }
    // Miolo.
    const cr = kind === 1 ? Rr * 0.22 : Rr * 0.3;
    const cg = g.createRadialGradient(-cr * 0.3, -cr * 0.3, 0, 0, 0, cr);
    cg.addColorStop(0, hsla(50, 90, 62, 1));
    cg.addColorStop(1, hsla(35, 80, 36, 1));
    g.fillStyle = cg;
    g.beginPath();
    g.arc(0, 0, cr, 0, TAU);
    g.fill();
    g.restore();
  }, true);
}

/** Posição da cabeça da flor no instante t (balança com a brisa). */
function flowerHead(w: number, h: number, F: Flower, t: number): [number, number] {
  const s = h / 860;
  return [F.x * w + (Math.sin(t * 0.7 + F.ph) * 3 + Math.sin(t * 1.6 + F.ph * 2) * 1.2) * s, F.y * h + Math.sin(t * 0.9 + F.ph) * 0.8 * s];
}

function drawFlowers(ctx: G, w: number, h: number, t: number, d: number, q: number) {
  const s = h / 860;
  // Hastes e folhas (um só caminho).
  ctx.strokeStyle = hsla(105, 35, 22, 1);
  ctx.lineCap = "round";
  ctx.beginPath();
  for (const F of FLOWERS) {
    const [x, y] = flowerHead(w, h, F, t);
    ctx.lineWidth = 2.6 * s;
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x - (x - F.x * w) * 0.2 + 3 * s, lerp(y, h, 0.5), F.x * w + 6 * s * Math.sin(F.ph), h + 2);
  }
  ctx.stroke();
  ctx.fillStyle = hsla(100, 32, 24, 1);
  ctx.beginPath();
  for (const F of FLOWERS) {
    const [x, y] = flowerHead(w, h, F, t);
    const ly = lerp(y, h, 0.45);
    const lx = lerp(x, F.x * w, 0.45);
    const side = F.ph > 3 ? 1 : -1;
    const L = flowerR(w, h, F) * 1.2;
    ctx.moveTo(lx, ly);
    ctx.quadraticCurveTo(lx + side * L * 0.5, ly - L * 0.5, lx + side * L, ly - L * 0.35);
    ctx.quadraticCurveTo(lx + side * L * 0.5, ly - L * 0.05, lx, ly);
  }
  ctx.fill();
  for (const F of FLOWERS) {
    const R = flowerR(w, h, F);
    const spr = flowerSprite(F.kind, q, R, d);
    if (!spr) continue;
    const [x, y] = flowerHead(w, h, F, t);
    const S = Math.round(R) * 2 + 4;
    ctx.drawImage(spr, x - S / 2, y - S / 2, S, S);
  }
}

// ---------- Borboletas ----------

/** Espécies: [cor base, cor da borda/veias, desenho]. */
function wingColors(kind: number, q: number) {
  switch (kind) {
    case 0: return { base: hsla(28, 88, 54, 1), base2: hsla(22, 85, 44, 1), edge: hsla(20, 30, 8, 1), spots: hsla(40, 40, 96, 1), veins: true };
    case 1: return { base: hsla(204, 80, 62, 1), base2: hsla(222, 60, 30, 1), edge: hsla(225, 40, 12, 1), spots: hsla(200, 30, 95, 1), veins: false };
    case 2: return { base: hsla(54, 88, 74, 1), base2: hsla(50, 80, 62, 1), edge: hsla(45, 50, 52, 0.7), spots: hsla(28, 90, 55, 1), veins: false };
    case 3: return { base: hsla(48, 25, 95, 1), base2: hsla(55, 20, 86, 1), edge: hsla(220, 10, 24, 1), spots: hsla(220, 10, 20, 1), veins: false };
    default: return { base: hsla(petalHue(q), 62, 66, 1), base2: hsla(petalHue(q) - 12, 55, 44, 1), edge: hsla(petalHue(q), 35, 14, 1), spots: hsla(45, 70, 88, 1), veins: true };
  }
}

/** Asa direita (anterior + posterior) em unidades de meia envergadura (1). */
function forewing(g: G | Path2D) {
  g.moveTo(0.04, -0.1);
  g.bezierCurveTo(0.22, -0.55, 0.62, -0.96, 0.97, -0.84);
  g.bezierCurveTo(1.04, -0.6, 0.92, -0.26, 0.76, -0.06);
  g.bezierCurveTo(0.5, 0.0, 0.25, 0.02, 0.04, 0.02);
  g.closePath();
}
function hindwing(g: G | Path2D) {
  g.moveTo(0.04, -0.02);
  g.bezierCurveTo(0.36, -0.1, 0.76, 0.04, 0.72, 0.34);
  g.bezierCurveTo(0.7, 0.62, 0.42, 0.78, 0.22, 0.72);
  g.bezierCurveTo(0.1, 0.62, 0.04, 0.36, 0.03, 0.1);
  g.closePath();
}

/** Sprite da asa direita (as duas asas, de cima), pronto para escalar na largura (bater). */
function wingSprite(kind: number, q: number, S: number, d: number) {
  const Sr = Math.max(4, Math.round(S));
  return baked(`wing${kind}|${kind === 4 ? q : 0}|${Sr}@${d}`, Sr + 2, Sr * 2 + 2, d, (g) => {
    const C = wingColors(kind, q);
    g.translate(0, Sr + 1);
    g.scale(Sr, Sr);
    const wing = new Path2D();
    forewing(wing);
    hindwing(wing);
    // Cor base com degradê a partir do corpo.
    const bg = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    bg.addColorStop(0, C.base2);
    bg.addColorStop(kind === 1 ? 0.6 : 0.35, C.base);
    bg.addColorStop(1, C.base);
    g.fillStyle = bg;
    g.fill(wing);
    g.save();
    g.clip(wing);
    // Borda escura (margem) + pontinhos claros.
    const edgeW = kind === 2 ? 0.05 : kind === 3 ? 0 : 0.16; // (lineWidth 0 seria ignorado pelo canvas)
    if (edgeW > 0) {
      g.lineWidth = edgeW;
      g.strokeStyle = C.edge;
      g.stroke(wing);
    }
    if (kind === 3) {
      // Branca: ponta da asa cinza-escura e duas pintinhas.
      g.fillStyle = C.edge;
      g.beginPath();
      g.ellipse(0.95, -0.82, 0.3, 0.2, -0.6, 0, TAU);
      g.fill();
      g.beginPath();
      g.arc(0.55, -0.42, 0.07, 0, TAU);
      g.arc(0.4, 0.3, 0.06, 0, TAU);
      g.fill();
    }
    if (kind === 0 || kind === 4) {
      // Ponta escura da asa anterior com manchas claras.
      g.fillStyle = C.edge;
      g.beginPath();
      g.ellipse(0.92, -0.78, 0.26, 0.2, -0.7, 0, TAU);
      g.fill();
    }
    if (C.veins) {
      g.strokeStyle = C.edge;
      g.lineWidth = 0.035;
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = -1.25 + i * 0.2;
        g.moveTo(0.06, -0.06);
        g.quadraticCurveTo(0.45 * Math.cos(a) + 0.1, 0.45 * Math.sin(a), 1.1 * Math.cos(a), 1.1 * Math.sin(a));
      }
      for (let i = 0; i < 4; i++) {
        const a = 0.2 + i * 0.32;
        g.moveTo(0.06, 0.02);
        g.lineTo(0.85 * Math.cos(a), 0.85 * Math.sin(a));
      }
      g.stroke();
    }
    if (kind !== 2 && kind !== 3) {
      g.fillStyle = C.spots;
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const k = i / 5;
        const x = lerp(0.95, 0.74, k);
        const y = lerp(-0.62, -0.12, k);
        g.moveTo(x + 0.035, y);
        g.arc(x, y, 0.035, 0, TAU);
      }
      for (let i = 0; i < 5; i++) {
        const a = 0.15 + i * 0.3;
        const x = 0.04 + 0.66 * Math.cos(a);
        const y = 0.66 * Math.sin(a) * 1.05;
        g.moveTo(x + 0.03, y);
        g.arc(x, y, 0.03, 0, TAU);
      }
      g.fill();
    }
    if (kind === 2) {
      // Amarela: pintinha laranja no meio de cada asa.
      g.fillStyle = C.spots;
      g.beginPath();
      g.arc(0.5, -0.4, 0.05, 0, TAU);
      g.arc(0.38, 0.3, 0.06, 0, TAU);
      g.fill();
    }
    if (kind === 4) {
      // Olho na asa de trás.
      g.fillStyle = C.edge;
      g.beginPath();
      g.arc(0.42, 0.42, 0.12, 0, TAU);
      g.fill();
      g.fillStyle = C.spots;
      g.beginPath();
      g.arc(0.42, 0.42, 0.07, 0, TAU);
      g.fill();
    }
    // Luz macia por cima (escamas brilhando).
    const lg = g.createLinearGradient(0, -1, 0.6, 0.6);
    lg.addColorStop(0, "rgba(255,255,255,0.18)");
    lg.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = lg;
    g.fill(wing);
    g.restore();
    // Separação fina entre as asas.
    g.strokeStyle = "rgba(0,0,0,0.25)";
    g.lineWidth = 0.025;
    g.beginPath();
    g.moveTo(0.05, -0.01);
    g.quadraticCurveTo(0.4, -0.02, 0.74, -0.04);
    g.stroke();
  }, true);
}

interface Fly {
  kind: number;
  size: number; // meia envergadura (fração da largura, com limite)
  home: number; // flor onde pousa
  lag: number;
  ph: number;
  orbit: number;
  speed: number;
}
const FLIES: Fly[] = [
  { kind: 0, size: 0.075, home: 2, lag: 0, ph: 0.4, orbit: 0.22, speed: 0.31 },
  { kind: 4, size: 0.062, home: 1, lag: 0.5, ph: 2.1, orbit: 0.3, speed: 0.27 },
  { kind: 2, size: 0.055, home: 4, lag: 0.9, ph: 4.0, orbit: 0.16, speed: 0.36 },
  { kind: 1, size: 0.062, home: 5, lag: 0.3, ph: 5.3, orbit: 0.26, speed: -0.29 },
  { kind: 3, size: 0.052, home: 0, lag: 1.2, ph: 1.2, orbit: 0.2, speed: -0.34 },
  { kind: 4, size: 0.045, home: 3, lag: 0.7, ph: 3.3, orbit: 0.33, speed: 0.24 },
  { kind: 0, size: 0.042, home: 7, lag: 1.5, ph: 0.9, orbit: 0.12, speed: -0.4 },
]

/** Onde a borboleta está no instante t: pousada na flor (soltar) ou voando no alto (inspirar). */
function flyPos(f: Frame, B: Fly, t: number): [number, number, number] {
  const { w, h } = f;
  const s = h / 860;
  const F = FLOWERS[B.home];
  const [fx, fy] = flowerHead(w, h, F, t);
  const b = f.breathAt(t - B.lag);
  const up = ease(smooth(0.02, 0.85, b));
  const a = t * B.speed + B.ph;
  const ox = w * 0.5 + Math.cos(a) * w * B.orbit + Math.sin(t * 0.23 + B.ph) * w * 0.06;
  const oy = h * 0.37 + Math.sin(a * 1.3) * h * 0.08 + Math.cos(t * 0.31 + B.ph) * h * 0.03;
  const fly = smooth(0.03, 0.25, b);
  const wob = fly * 14 * s;
  const x = lerp(fx + 2 * s, ox, up) + Math.sin(t * 2.1 + B.ph * 3) * wob + Math.sin(t * 3.7 + B.ph) * wob * 0.4;
  const y = lerp(fy - 3 * s, oy, up) + Math.sin(t * 2.9 + B.ph * 2) * wob * 0.8;
  return [x, y, fly];
}

function drawButterfly(ctx: G, f: Frame, B: Fly, q: number, d: number) {
  const { w, h, t } = f;
  const S = Math.min(w * B.size, h * B.size * 0.55);
  const spr = wingSprite(B.kind, q, S, d);
  if (!spr) return;
  const [x, y, fly] = flyPos(f, B, t);
  const [px] = flyPos(f, B, t - 0.12);
  const vx = (x - px) / 0.12;
  // Bater de asas: rápido voando (com planadas), lento pousada (asas abrindo ao sol).
  const flap = 0.5 + 0.5 * Math.cos(t * TAU * 4.2 + B.ph * 5);
  const glide = smooth(0.55, 0.9, Math.sin(t * 0.8 + B.ph * 2));
  const flyW = lerp(0.1 + 0.9 * flap, 0.92, glide * 0.75);
  const restW = 0.55 + 0.4 * (0.5 + 0.5 * Math.sin(t * 0.9 + B.ph));
  const ww = lerp(restW, flyW, fly);
  const bob = fly * (flap - 0.5) * S * 0.25;
  const tilt = Math.max(-0.7, Math.min(0.7, vx * 0.004)) * fly + (1 - fly) * (Math.sin(B.ph * 7) * 0.35);
  const Sr = Math.max(4, Math.round(S));
  const m = ctx.getTransform();
  ctx.translate(x, y + bob);
  ctx.rotate(tilt);
  // Asas (a largura encolhe quando a asa sobe: é o bater visto de cima).
  ctx.save();
  ctx.scale(ww, 1);
  ctx.drawImage(spr, 0, -Sr - 1, Sr + 2, Sr * 2 + 2);
  ctx.restore();
  ctx.save();
  ctx.scale(-ww, 1);
  ctx.drawImage(spr, 0, -Sr - 1, Sr + 2, Sr * 2 + 2);
  ctx.restore();
  // Corpo e antenas.
  ctx.fillStyle = hsla(25, 25, 10, 1);
  ctx.beginPath();
  ctx.ellipse(0, S * 0.05, S * 0.07, S * 0.5, 0, 0, TAU);
  ctx.moveTo(S * 0.09, -S * 0.5);
  ctx.arc(0, -S * 0.5, S * 0.09, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = hsla(25, 25, 12, 0.85);
  ctx.lineWidth = Math.max(0.6, S * 0.035);
  ctx.beginPath();
  ctx.moveTo(-S * 0.03, -S * 0.55);
  ctx.quadraticCurveTo(-S * 0.15, -S * 0.85, -S * 0.3, -S * 0.98);
  ctx.moveTo(S * 0.03, -S * 0.55);
  ctx.quadraticCurveTo(S * 0.15, -S * 0.85, S * 0.3, -S * 0.98);
  ctx.stroke();
  ctx.setTransform(m);
}

/** Borboletas: jardim ensolarado; inspirar = sobem e se juntam no alto, soltar = pousam nas flores. */
export function joyButterflies(f: Frame) {
  const { ctx, w, h, t, breath, hue } = f;
  frameStart(t);
  const d = dens(ctx);
  const q = qh(hue);
  const s = h / 860;

  put(ctx, baked(`bfB|${w}x${h}@${d}`, w, h, d, (g) => paintButterflyBack(g, w, h)), 0, 0, d);

  // Luz do sol que respira + bokeh passando devagar.
  ctx.globalCompositeOperation = "lighter";
  blob(ctx, glow(48, 70, 66), w * 0.22, h * 0.2, w * 0.4, w * 0.4, 0.12 + 0.12 * breath);
  const bk = glow(hueNear(48, q) * 0.2 + 48 * 0.8, 55, 72);
  for (let i = 0; i < 7; i++) {
    const x = ((rand(i + 2600) * (w + 120) + t * (3 + 4 * rand(i + 2610))) % (w + 120)) - 60;
    const y = h * (0.08 + 0.45 * rand(i + 2620)) + Math.sin(t * 0.2 + i) * 10 * s;
    const r = (22 + 30 * rand(i + 2630)) * s * (0.95 + 0.1 * breath);
    blob(ctx, bk, x, y, r, r, (0.08 + 0.06 * breath) * (0.6 + 0.4 * Math.sin(t * 0.3 + i * 2)));
  }
  ctx.globalCompositeOperation = "source-over";

  drawFlowers(ctx, w, h, t, d, q);

  // Borboletas (as que estão mais no alto por último = na frente).
  for (const B of FLIES) drawButterfly(ctx, f, B, q, d);

  // Pólen brilhando no ar.
  ctx.globalCompositeOperation = "lighter";
  const pol = glowSprite(50, 88, 50);
  for (let i = 0; i < 22; i++) {
    const x = ((rand(i + 2700) * w + Math.sin(t * 0.15 + i) * 30 * s + t * 4) % w + w) % w;
    const y = ((rand(i + 2710) * h * 0.7 - t * (3 + 4 * rand(i + 2720))) % (h * 0.7) + h * 0.7) % (h * 0.7) + h * 0.05;
    const tw = 0.5 + 0.5 * Math.sin(t * (0.8 + rand(i + 2730)) + i);
    light(ctx, pol, x, y, (1.5 + 2 * rand(i + 2740)) * (0.9 + 0.2 * breath), 0.2 + 0.35 * tw);
  }
  ctx.globalCompositeOperation = "source-over";

  // Flores bem perto da lente (fora de foco) nos cantos de baixo: dão profundidade.
  const near: [number, number, number, C][] = [
    [0.04, 0.86, 70, glow(petalHue(q), 45, 62)],
    [0.97, 0.83, 60, glow(48, 25, 88)],
    [0.9, 0.93, 80, glow(46, 70, 56)],
  ];
  for (let i = 0; i < near.length; i++) {
    const [u, v, r, img] = near[i];
    const sw = Math.sin(t * 0.6 + i * 2) * 4 * s;
    blob(ctx, img, u * w + sw, v * h, r * s, r * s * 0.8, 0.35);
  }
}
