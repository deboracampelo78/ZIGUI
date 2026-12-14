/** Pulsos do grupo "Foco & mente". */
import { clamp01, ease, glowSprite, hsla, lerp, light, rand, TAU, type Frame } from "./core";

// ---------- Ferramentas internas (só deste arquivo) ----------

/** Densidade real da tela (no máximo 2x, para não pesar no celular). */
const dprOf = (ctx: CanvasRenderingContext2D) => Math.min(2, Math.max(1, ctx.getTransform().a));
/** Arredonda a cor para reaproveitar caches. */
const hk = (h: number) => Math.round(h / 4) * 4;

/** Imagens pesadas (parede, lente, placa...) desenhadas uma vez e reaproveitadas. */
const cache = new Map<string, HTMLCanvasElement>();
function cached(key: string, w: number, h: number, scale: number, paint: (g: CanvasRenderingContext2D) => void) {
  const k = `${key}|${Math.round(w)}x${Math.round(h)}@${scale}`;
  let c = cache.get(k);
  if (!c) {
    c = document.createElement("canvas");
    c.width = Math.max(1, Math.ceil(w * scale));
    c.height = Math.max(1, Math.ceil(h * scale));
    const g = c.getContext("2d")!;
    g.scale(scale, scale);
    paint(g);
    if (cache.size >= 30) cache.delete(cache.keys().next().value as string);
    cache.set(k, c);
  }
  return c;
}

/** Telas de rascunho reaproveitadas a cada quadro. */
const scratches = new Map<string, HTMLCanvasElement>();
function scratch(slot: string, pw: number, ph: number) {
  let c = scratches.get(slot);
  if (!c) {
    c = document.createElement("canvas");
    scratches.set(slot, c);
  }
  if (c.width !== pw || c.height !== ph) {
    c.width = pw;
    c.height = ph;
  }
  return c;
}

/** Anel (coroa circular) preenchido. */
function ring(g: CanvasRenderingContext2D, x: number, y: number, r0: number, r1: number, fill: string | CanvasGradient) {
  g.beginPath();
  g.arc(x, y, r1, 0, TAU);
  g.arc(x, y, r0, 0, TAU, true);
  g.fillStyle = fill;
  g.fill();
}

/** Degradê "metal polido" que gira em volta do centro (reflexos de cromo/latão). */
function metal(g: CanvasRenderingContext2D, x: number, y: number, hue: number, sat: number, lo: number, hi: number, start = 0) {
  const m = g.createConicGradient(start, x, y);
  const stops = [hi, lo, hi * 0.8 + lo * 0.2, lo * 1.2, hi, lo * 0.9, hi * 0.7 + lo * 0.3, lo, hi];
  stops.forEach((l, i) => m.addColorStop(i / (stops.length - 1), hsla(hue, sat, l, 1)));
  return m;
}

// =====================================================================================
// Mudança de tarefa — Neon: um tubo de neon quadrado preso numa parede de tijolos.
// Cada lado do quadrado é uma fase da respiração quadrada (inspira, segura, solta, segura).
// A luz vai "desenhando" o quadrado; ao fim do ciclo o tubo pisca e reacende (reset).
// =====================================================================================

/** Ponto do contorno do quadrado arredondado. u vai de 0 a 4 (um lado por fase). */
function squarePoint(cx: number, cy: number, a: number, rc: number, u: number): [number, number] {
  const uu = ((u % 4) + 4) % 4;
  const side = Math.min(3, Math.floor(uu));
  const q = (Math.PI * rc) / 4;
  const straight = 2 * a - 2 * rc;
  const d = (uu - side) * (2 * q + straight);
  let x: number;
  let y: number;
  if (d < q) {
    const th = 0.75 * Math.PI + d / rc;
    x = -a + rc + Math.cos(th) * rc;
    y = a - rc + Math.sin(th) * rc;
  } else if (d < q + straight) {
    x = -a;
    y = a - rc - (d - q);
  } else {
    const th = Math.PI + (d - q - straight) / rc;
    x = -a + rc + Math.cos(th) * rc;
    y = -a + rc + Math.sin(th) * rc;
  }
  for (let k = 0; k < side; k++) {
    const nx = -y;
    y = x;
    x = nx;
  }
  return [cx + x, cy + y];
}

function squarePath(cx: number, cy: number, a: number, rc: number, u0: number, u1: number) {
  const p = new Path2D();
  const [x0, y0] = squarePoint(cx, cy, a, rc, u0);
  p.moveTo(x0, y0);
  for (let u = Math.ceil(u0 * 40) / 40; u < u1; u += 0.025) {
    const [x, y] = squarePoint(cx, cy, a, rc, u);
    p.lineTo(x, y);
  }
  const [x1, y1] = squarePoint(cx, cy, a, rc, u1);
  p.lineTo(x1, y1);
  return p;
}

/**
 * Em que ponto do quadrado estamos (0..4): subindo = lado esquerdo, cheio = topo,
 * soltando = lado direito, vazio = base. Nas pausas, mede quanto da pausa já passou
 * olhando a respiração antes e depois (é determinístico, sem guardar estado).
 */
function boxPhase(breathAt: (s: number) => number, t: number) {
  const HI = 0.97;
  const LO = 0.03;
  const b = breathAt(t);
  if (b > LO && b < HI) {
    const rising = breathAt(t + 0.04) >= breathAt(t - 0.04);
    const k = (b - LO) / (HI - LO);
    return rising ? k : 3 - k;
  }
  const top = b >= HI;
  const inside = (s: number) => (top ? breathAt(s) >= HI : breathAt(s) <= LO);
  const edge = (inS: number, outS: number) => {
    for (let i = 0; i < 12; i++) {
      const m = (inS + outS) / 2;
      if (inside(m)) inS = m;
      else outS = m;
    }
    return inS;
  };
  let s0 = t;
  while (t - s0 < 9 && s0 - 0.25 >= 0 && inside(s0 - 0.25)) s0 -= 0.25;
  if (s0 - 0.25 < 0 && !top) return 0; // pausa do começo da sessão: espera no canto
  const start = s0 - 0.25 < 0 ? 0 : edge(s0, s0 - 0.25);
  let s1 = t;
  while (s1 - t < 9 && inside(s1 + 0.25)) s1 += 0.25;
  const end = edge(s1, s1 + 0.25);
  const frac = clamp01((t - start) / Math.max(0.3, end - start));
  return (top ? 1 : 3) + frac;
}

/** Parede de tijolos + chão de cimento (cores neutras; a luz do neon tinge depois). */
function neonRoom(w: number, h: number, floorY: number, dpr: number) {
  return cached("neonRoom", w, h, dpr, (g) => {
    g.fillStyle = "hsl(30, 6%, 36%)"; // argamassa
    g.fillRect(0, 0, w, floorY);
    const bw = 54;
    const bh = 21;
    const m = 3;
    let row = 0;
    for (let y = floorY - bh; y > -bh; y -= bh, row++) {
      const off = (row % 2) * (bw / 2);
      for (let x = -off; x < w; x += bw) {
        const id = row * 61 + Math.round((x + off) / bw) + 7;
        const bx = x + m / 2;
        const by = y + m / 2;
        const bwi = bw - m;
        const bhi = bh - m;
        const tone = 19 + rand(id + 2) * 15;
        const bg = g.createLinearGradient(bx, by, bx + bwi, by + bhi);
        bg.addColorStop(0, `hsl(${10 + rand(id) * 16}, ${16 + rand(id + 1) * 16}%, ${tone + 3}%)`);
        bg.addColorStop(1, `hsl(${10 + rand(id) * 16}, ${16 + rand(id + 1) * 16}%, ${tone - 3}%)`);
        g.fillStyle = bg;
        g.fillRect(bx, by, bwi, bhi);
        // Volume: quina de cima clara, de baixo escura (a parede tem relevo).
        g.fillStyle = "rgba(255,255,255,0.09)";
        g.fillRect(bx, by, bwi, 1.4);
        g.fillStyle = "rgba(0,0,0,0.32)";
        g.fillRect(bx, by + bhi - 2, bwi, 2);
        g.fillRect(bx + bwi - 1.5, by, 1.5, bhi);
        // Poros e manchas do tijolo.
        for (let k = 0; k < 7; k++) {
          const sx = bx + rand(id * 7 + k) * bwi;
          const sy = by + rand(id * 11 + k) * bhi;
          g.fillStyle = rand(id * 3 + k) > 0.45 ? "rgba(0,0,0,0.28)" : "rgba(255,255,255,0.08)";
          g.fillRect(sx, sy, 1 + rand(id + k) * 1.6, 1 + rand(id + k + 9) * 1.2);
        }
        if (rand(id + 40) > 0.8) {
          g.fillStyle = "rgba(0,0,0,0.18)"; // tijolo gasto
          g.fillRect(bx, by, bwi, bhi);
        }
      }
    }
    // Sujeira e umidade escorrida.
    for (let i = 0; i < 10; i++) {
      const x = rand(i + 500) * w;
      const y = rand(i + 510) * floorY;
      const r = 60 + rand(i + 520) * 140;
      const sg = g.createRadialGradient(x, y, 0, x, y, r);
      sg.addColorStop(0, "rgba(0,0,0,0.28)");
      sg.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = sg;
      g.fillRect(0, 0, w, floorY);
    }
    const ao = g.createLinearGradient(0, floorY - 70, 0, floorY);
    ao.addColorStop(0, "rgba(0,0,0,0)");
    ao.addColorStop(1, "rgba(0,0,0,0.55)");
    g.fillStyle = ao;
    g.fillRect(0, floorY - 70, w, 70);
    // Chão de cimento molhado.
    const fg = g.createLinearGradient(0, floorY, 0, h);
    fg.addColorStop(0, "hsl(30, 4%, 20%)");
    fg.addColorStop(1, "hsl(30, 4%, 9%)");
    g.fillStyle = fg;
    g.fillRect(0, floorY, w, h - floorY);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = rand(i + 700) > 0.5 ? "rgba(0,0,0,0.25)" : "rgba(255,255,255,0.05)";
      g.fillRect(rand(i + 710) * w, floorY + rand(i + 720) * (h - floorY), 1.5, 1);
    }
    g.fillStyle = "rgba(0,0,0,0.6)";
    g.fillRect(0, floorY - 1, w, 2);
  });
}

export function neon(f: Frame) {
  const { ctx, w, h, t, hue, breath, breathAt } = f;
  ctx.save();
  const dpr = dprOf(ctx);
  const cx = w / 2;
  const cy = h * 0.4;
  const a = Math.min(w * 0.3, h * 0.17);
  const rc = a * 0.3;
  const floorY = Math.min(h * 0.68, cy + a + h * 0.13);
  const u = boxPhase(breathAt, t);
  // Religar: no começo de cada ciclo o tubo pisca, como neon de verdade ligando.
  const flick = u < 0.28 ? (rand(Math.floor(t * 17)) > 0.42 ? 1 : 0.25) : 1;
  const glow = (0.62 + 0.38 * breath) * flick;

  // 1) Parede e chão, iluminados pela cor do neon (multiplicar = luz colorida real).
  ctx.drawImage(neonRoom(w, h, floorY, dpr), 0, 0, w, h);
  ctx.globalCompositeOperation = "multiply";
  const lg = ctx.createRadialGradient(cx, cy, a * 0.2, cx, cy, Math.max(w, h) * 0.78);
  lg.addColorStop(0, hsla(hue, 75, lerp(55, 88, glow), 1));
  lg.addColorStop(0.22, hsla(hue, 65, lerp(36, 60, glow), 1));
  lg.addColorStop(0.5, hsla(hue + 8, 45, lerp(14, 22, glow), 1));
  lg.addColorStop(1, hsla(hue + 20, 35, 5, 1));
  ctx.fillStyle = lg;
  ctx.fillRect(0, 0, w, h);

  // 2) Sombra do tubo na parede, fios e suportes.
  ctx.globalCompositeOperation = "source-over";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const full = squarePath(cx, cy, a, rc, 0.035, 3.965);
  ctx.save();
  ctx.translate(7, 11);
  ctx.strokeStyle = "rgba(0,0,0,0.22)";
  ctx.lineWidth = 16;
  ctx.stroke(full);
  ctx.strokeStyle = "rgba(0,0,0,0.35)";
  ctx.lineWidth = 7;
  ctx.stroke(full);
  ctx.restore();

  // Ponta com eletrodos (capas pretas) e o fio descendo até o chão.
  const [ex0, ey0] = squarePoint(cx, cy, a, rc, 0.035);
  const [ex1, ey1] = squarePoint(cx, cy, a, rc, 3.965);
  ctx.strokeStyle = "hsl(0, 0%, 6%)";
  ctx.lineWidth = 3;
  for (const [ex, ey, k] of [[ex0, ey0, 0], [ex1, ey1, 1]] as const) {
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.bezierCurveTo(ex - 8 - k * 6, ey + 40, ex + 30 + k * 10, floorY - 50, ex + 18 + k * 12, floorY + 4);
    ctx.stroke();
  }
  ctx.strokeStyle = hsla(hue, 30, 50, 0.25 * glow);
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(ex0 - 1, ey0);
  ctx.bezierCurveTo(ex0 - 9, ey0 + 40, ex0 + 29, floorY - 50, ex0 + 17, floorY + 4);
  ctx.stroke();

  // 3) Vidro do tubo (apagado) + o que sobra do ciclo anterior se apagando.
  ctx.strokeStyle = hsla(hue, 25, 20, 1);
  ctx.lineWidth = 7;
  ctx.stroke(full);
  ctx.save();
  ctx.translate(-1.3, -1.6);
  ctx.strokeStyle = "rgba(255,255,255,0.16)";
  ctx.lineWidth = 1.2;
  ctx.stroke(full);
  ctx.restore();

  ctx.globalCompositeOperation = "lighter";
  const tube = (path: Path2D, alpha: number, wide = 1) => {
    const passes: [number, number, number, number][] = [
      [34 * wide, 0.045, 100, 50],
      [16 * wide, 0.11, 100, 55],
      [7.5, 0.42, 100, 58],
      [3.8, 0.8, 95, 72],
      [1.5, 1, 35, 96],
    ];
    for (const [lw, al, s, l] of passes) {
      ctx.lineWidth = lw;
      ctx.strokeStyle = hsla(hue, s, l, al * alpha);
      ctx.stroke(path);
    }
  };
  tube(full, 0.16 * flick, 0.6); // gás residual: o desenho nunca some de todo
  const old = u < 0.35 ? (1 - u / 0.35) * (rand(Math.floor(t * 23) + 5) > 0.3 ? 1 : 0.2) : 0;
  if (old > 0.01) tube(full, old * 0.6);
  const head = Math.max(0.035, Math.min(u, 3.965));
  const lit = head > 0.05 ? squarePath(cx, cy, a, rc, 0.035, head) : null;
  if (lit) tube(lit, glow);

  // Faísca na ponta que está "desenhando".
  const [hx, hy] = squarePoint(cx, cy, a, rc, head);
  light(ctx, glowSprite(hue, 70), hx, hy, 40 + 20 * breath, 0.45 * flick);
  light(ctx, glowSprite(hue, 92, 40), hx, hy, 9 + 3 * breath, 0.95 * flick);
  // Volume de luz colorida no ar em volta do tubo.
  const halo = ctx.createRadialGradient(cx, cy, a * 0.6, cx, cy, a * 1.9);
  halo.addColorStop(0, hsla(hue, 90, 50, 0));
  halo.addColorStop(0.45, hsla(hue, 90, 50, 0.07 * glow));
  halo.addColorStop(1, hsla(hue, 90, 50, 0));
  ctx.fillStyle = halo;
  ctx.fillRect(cx - a * 1.9, cy - a * 1.9, a * 3.8, a * 3.8);

  // 4) Presilhas de metal no meio de cada lado.
  ctx.globalCompositeOperation = "source-over";
  for (let s = 0; s < 4; s++) {
    const [bx, by] = squarePoint(cx, cy, a, rc, s + 0.5);
    const vertical = s % 2 === 0;
    const cw = vertical ? 16 : 6;
    const ch = vertical ? 6 : 16;
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(bx - cw / 2 + 5, by - ch / 2 + 8, cw, ch);
    const mg = ctx.createLinearGradient(bx - cw / 2, by - ch / 2, bx + cw / 2, by + ch / 2);
    mg.addColorStop(0, hsla(hue, 15, 70, 1));
    mg.addColorStop(0.5, hsla(hue, 10, 32, 1));
    mg.addColorStop(1, hsla(hue, 10, 16, 1));
    ctx.fillStyle = mg;
    ctx.fillRect(bx - cw / 2, by - ch / 2, cw, ch);
  }
  for (const [ex, ey] of [[ex0, ey0], [ex1, ey1]]) {
    ctx.fillStyle = "hsl(0, 0%, 7%)";
    ctx.beginPath();
    ctx.arc(ex, ey, 5.5, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    ctx.beginPath();
    ctx.arc(ex - 1.5, ey - 1.8, 1.8, 0, TAU);
    ctx.fill();
  }

  // 5) Reflexo no chão molhado (espelhado e esticado) + poça de luz.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, floorY, w, h - floorY);
  ctx.clip();
  ctx.globalCompositeOperation = "lighter";
  const pool = ctx.createRadialGradient(cx, floorY + 10, 0, cx, floorY + 10, w * 0.6);
  pool.addColorStop(0, hsla(hue, 80, 55, 0.18 * glow));
  pool.addColorStop(1, hsla(hue, 80, 55, 0));
  ctx.fillStyle = pool;
  ctx.fillRect(0, floorY, w, h - floorY);
  ctx.translate(0, floorY);
  ctx.scale(1, -1.15);
  ctx.translate(0, -floorY);
  tube(full, 0.05 * flick, 0.6);
  if (lit) tube(lit, glow * 0.35, 1.4);
  ctx.restore();
  ctx.globalCompositeOperation = "source-over";
  const fade = ctx.createLinearGradient(0, floorY, 0, h);
  fade.addColorStop(0, "rgba(6,5,6,0)");
  fade.addColorStop(0.35, "rgba(6,5,6,0.55)");
  fade.addColorStop(1, "rgba(6,5,6,0.92)");
  ctx.fillStyle = fade;
  ctx.fillRect(0, floorY, w, h - floorY);
  // Topo um pouco mais escuro para o texto.
  const topFade = ctx.createLinearGradient(0, 0, 0, h * 0.16);
  topFade.addColorStop(0, "rgba(0,0,0,0.55)");
  topFade.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = topFade;
  ctx.fillRect(0, 0, w, h * 0.16);
  ctx.restore();
}

// =====================================================================================
// Foco — uma lente de câmera de verdade. O diafragma (lâminas) vai fechando, as luzes do
// fundo passam de borrões grandes a pontos nítidos e o ponto central fica cada vez mais nítido.
// =====================================================================================

/** Bokeh hexagonal (formato do diafragma), com a borda um pouco mais clara, como em foto. */
function hexBokeh(hue: number) {
  return cached(`hex${hk(hue)}`, 64, 64, 1, (g) => {
    const path = () => {
      g.beginPath();
      for (let k = 0; k < 6; k++) {
        const an = (k / 6) * TAU + 0.3;
        g.lineTo(32 + Math.cos(an) * 29, 32 + Math.sin(an) * 29);
      }
      g.closePath();
    };
    const fg = g.createRadialGradient(28, 28, 0, 32, 32, 30);
    fg.addColorStop(0, hsla(hue, 80, 72, 0.22));
    fg.addColorStop(0.75, hsla(hue, 85, 62, 0.32));
    fg.addColorStop(1, hsla(hue, 90, 72, 0.6));
    path();
    g.fillStyle = fg;
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = hsla(hue, 90, 82, 0.35);
    g.stroke();
  });
}

/** Corpo da lente: anel de borracha serrilhado, anel de metal com gravação, aro interno. */
function lensBarrel(R: number, hue: number, dpr: number) {
  const S = R * 2.04;
  return cached(`barrel${hk(hue)}`, S, S, dpr, (g) => {
    const c = S / 2;
    // Borracha serrilhada.
    const rub = g.createRadialGradient(c, c, R * 0.85, c, c, R);
    rub.addColorStop(0, "hsl(0, 0%, 5%)");
    rub.addColorStop(0.6, "hsl(0, 0%, 11%)");
    rub.addColorStop(1, "hsl(0, 0%, 4%)");
    ring(g, c, c, R * 0.86, R, rub);
    for (let i = 0; i < 160; i++) {
      const an = (i / 160) * TAU;
      g.strokeStyle = i % 2 ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.6)";
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(c + Math.cos(an) * R * 0.875, c + Math.sin(an) * R * 0.875);
      g.lineTo(c + Math.cos(an) * R * 0.985, c + Math.sin(an) * R * 0.985);
      g.stroke();
    }
    // Luz vinda de cima-esquerda sobre a borracha.
    g.save();
    g.beginPath();
    g.arc(c, c, R, 0, TAU);
    g.arc(c, c, R * 0.86, 0, TAU, true);
    g.clip();
    const sh = g.createLinearGradient(c - R, c - R, c + R, c + R);
    sh.addColorStop(0, "rgba(255,255,255,0.12)");
    sh.addColorStop(0.5, "rgba(255,255,255,0)");
    sh.addColorStop(1, "rgba(0,0,0,0.35)");
    g.fillStyle = sh;
    g.fillRect(0, 0, S, S);
    g.restore();
    g.strokeStyle = "rgba(255,255,255,0.18)";
    g.lineWidth = 1;
    g.beginPath();
    g.arc(c, c, R * 0.995, Math.PI * 1.05, Math.PI * 1.6);
    g.stroke();
    // Anel de metal escovado.
    ring(g, c, c, R * 0.79, R * 0.86, metal(g, c, c, hue, 8, 14, 62, -0.6));
    g.strokeStyle = "rgba(0,0,0,0.6)";
    g.lineWidth = 1;
    for (const k of [0.79, 0.86]) {
      g.beginPath();
      g.arc(c, c, R * k, 0, TAU);
      g.stroke();
    }
    // Gravação no anel (letras brancas pequenas).
    const label = "ZIGUI  LENS  50mm  1:1.4  ∞  ·  FOCUS";
    g.font = `600 ${Math.max(6, R * 0.042)}px sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    const rt = R * 0.825;
    let ang = -Math.PI / 2 - 0.9;
    for (const ch of label) {
      const cw = g.measureText(ch).width;
      ang += cw / 2 / rt;
      g.save();
      g.translate(c + Math.cos(ang) * rt, c + Math.sin(ang) * rt);
      g.rotate(ang + Math.PI / 2);
      g.fillStyle = "rgba(0,0,0,0.6)";
      g.fillText(ch, 0.5, 0.6);
      g.fillStyle = "rgba(235,235,235,0.85)";
      g.fillText(ch, 0, 0);
      g.restore();
      ang += cw / 2 / rt;
    }
    // Aro interno preto fosco com um fio colorido.
    const inner = g.createRadialGradient(c, c, R * 0.7, c, c, R * 0.79);
    inner.addColorStop(0, "hsl(0, 0%, 2%)");
    inner.addColorStop(1, "hsl(0, 0%, 9%)");
    ring(g, c, c, R * 0.7, R * 0.79, inner);
    g.strokeStyle = hsla(hue, 80, 55, 0.9);
    g.lineWidth = Math.max(1, R * 0.008);
    g.beginPath();
    g.arc(c, c, R * 0.765, 0, TAU);
    g.stroke();
    g.strokeStyle = "rgba(255,255,255,0.12)";
    g.lineWidth = 1;
    g.beginPath();
    g.arc(c, c, R * 0.7, Math.PI * 1.1, Math.PI * 1.55);
    g.stroke();
  });
}

export function lens(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  ctx.save();
  const dpr = dprOf(ctx);
  const cx = w / 2;
  const cy = h * 0.42;
  const sharp = ease(progress * 1.2);
  const R = Math.min(w * 0.45, h * 0.26);
  const gR = R * 0.7; // raio do vidro

  // 1) Fundo noturno desfocado: luzes da cidade em bokeh que vão ficando nítidas.
  const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.8);
  bg.addColorStop(0, hsla(hue, 35, 12 + 4 * breath, 1));
  bg.addColorStop(0.5, hsla(hue + 20, 35, 6, 1));
  bg.addColorStop(1, hsla(hue + 30, 30, 2, 1));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 30; i++) {
    const depth = rand(i + 40);
    const x = rand(i + 41) * w + Math.sin(t * 0.05 + i) * 12;
    const y = h * (0.06 + rand(i + 42) * 0.9) + Math.cos(t * 0.04 + i * 2) * 8;
    if (Math.hypot(x - cx, y - cy) < R * 0.95) continue; // atrás da lente
    const c = hue + Math.round((rand(i + 43) - 0.5) * 6) * 14;
    const topSafe = y < h * 0.14 || (y > h * 0.77 && y < h * 0.92) ? 0.45 : 1;
    const size = lerp(14 + 30 * depth, 1.6 + 1.6 * depth, sharp) * (0.92 + 0.14 * breath);
    if (sharp < 0.92) light(ctx, hexBokeh(c), x, y, size, lerp(0.22, 0.75, sharp) * (1 - sharp * 0.6) * topSafe);
    if (sharp > 0.5) light(ctx, glowSprite(c, 80, 60), x, y, 3 + 3 * depth, ((sharp - 0.5) / 0.5) * 0.8 * topSafe);
  }

  // 2) Sombra da lente sobre o fundo (dá volume) e o corpo da lente.
  ctx.globalCompositeOperation = "source-over";
  const shadow = ctx.createRadialGradient(cx + 6, cy + 14, R * 0.9, cx + 6, cy + 14, R * 1.35);
  shadow.addColorStop(0, "rgba(0,0,0,0.75)");
  shadow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = shadow;
  ctx.fillRect(cx - R * 1.4, cy - R * 1.4, R * 2.9, R * 2.9);
  ctx.drawImage(lensBarrel(R, hue, dpr), cx - R * 1.02, cy - R * 1.02, R * 2.04, R * 2.04);

  // 3) Dentro do vidro.
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, gR, 0, TAU);
  ctx.clip();
  const deep = ctx.createRadialGradient(cx, cy, 0, cx, cy, gR);
  deep.addColorStop(0, hsla(hue, 45, 14 + 6 * breath, 1));
  deep.addColorStop(1, hsla(hue + 20, 40, 3, 1));
  ctx.fillStyle = deep;
  ctx.fillRect(cx - gR, cy - gR, gR * 2, gR * 2);

  const open = lerp(0.88, 0.3, sharp) * (0.74 + 0.26 * breath);
  const ap = gR * open;

  // Anéis de luz viajando para dentro do furo (efeito túnel), cada vez mais devagar.
  ctx.globalCompositeOperation = "lighter";
  for (let k = 0; k < 9; k++) {
    const pos = 1 - ((k / 9 + t * lerp(0.07, 0.025, sharp)) % 1);
    const r = ap * 1.1 * pos * pos;
    if (r < 3) continue;
    ctx.strokeStyle = hsla(hue + k * 4, 80, 68, (1 - pos) * pos * 1.1 * (0.5 + 0.5 * breath));
    ctx.lineWidth = lerp(3, 1.2, sharp);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.stroke();
  }
  // Ponto: começa desfocado (grande e suave) e termina nítido.
  light(ctx, glowSprite(hue, 65, 70), cx, cy, lerp(ap * 0.95, 26, sharp) * (0.9 + 0.2 * breath), lerp(0.45, 0.55, sharp));
  light(ctx, glowSprite(hue + 10, 90, 50), cx, cy, lerp(26, 5, sharp) * (0.9 + 0.2 * breath), lerp(0.35, 1, sharp));
  if (sharp > 0.4) light(ctx, glowSprite(hue, 97, 20), cx, cy, 2.5, (sharp - 0.4) / 0.6);

  // Lâminas do diafragma (9), girando um pouco ao fechar, como numa lente real.
  ctx.globalCompositeOperation = "source-over";
  const N = 9;
  const rot = 1.2 * (1 - open) + 0.3;
  const vx = (i: number) => cx + Math.cos(rot + (i / N) * TAU) * ap;
  const vy = (i: number) => cy + Math.sin(rot + (i / N) * TAU) * ap;
  const skew = 0.95;
  for (let i = 0; i < N; i++) {
    const a0 = rot + (i / N) * TAU;
    const a1 = a0 + TAU / N;
    const q0x = cx + Math.cos(a0 + skew) * gR * 1.12;
    const q0y = cy + Math.sin(a0 + skew) * gR * 1.12;
    const q1x = cx + Math.cos(a1 + skew) * gR * 1.12;
    const q1y = cy + Math.sin(a1 + skew) * gR * 1.12;
    const bgd = ctx.createLinearGradient(vx(i), vy(i), q1x, q1y);
    const tone = 9 + (i % 3) * 2;
    bgd.addColorStop(0, hsla(hue, 10, tone + 8, 1));
    bgd.addColorStop(0.5, hsla(hue, 8, tone, 1));
    bgd.addColorStop(1, hsla(hue, 8, tone - 5, 1));
    ctx.fillStyle = bgd;
    ctx.beginPath();
    ctx.moveTo(vx(i), vy(i));
    ctx.lineTo(vx(i + 1), vy(i + 1));
    ctx.lineTo(q1x, q1y);
    ctx.lineTo(q0x, q0y);
    ctx.closePath();
    ctx.fill();
    // Sombra que a lâmina de cima faz nesta.
    ctx.strokeStyle = "rgba(0,0,0,0.55)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(vx(i + 1), vy(i + 1));
    ctx.lineTo(q1x, q1y);
    ctx.stroke();
    // Fio de luz nas quinas.
    ctx.strokeStyle = hsla(hue, 25, 55, 0.35);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(vx(i), vy(i));
    ctx.lineTo(q0x, q0y);
    ctx.stroke();
    ctx.strokeStyle = hsla(hue, 60, 70, 0.5);
    ctx.beginPath();
    ctx.moveTo(vx(i), vy(i));
    ctx.lineTo(vx(i + 1), vy(i + 1));
    ctx.stroke();
  }

  // Reflexos no vidro: brilho curvo, "fantasmas" coloridos e bordas das outras lentes.
  ctx.globalCompositeOperation = "lighter";
  const sheen = ctx.createRadialGradient(cx - gR * 0.45, cy - gR * 0.5, 0, cx - gR * 0.45, cy - gR * 0.5, gR * 0.8);
  sheen.addColorStop(0, "rgba(255,255,255,0.13)");
  sheen.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = sheen;
  ctx.fillRect(cx - gR, cy - gR, gR * 2, gR * 2);
  ctx.lineCap = "round";
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = gR * 0.07;
  ctx.beginPath();
  ctx.arc(cx, cy, gR * 0.84, Math.PI * 1.08, Math.PI * 1.42);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.06)";
  ctx.lineWidth = gR * 0.03;
  ctx.beginPath();
  ctx.arc(cx, cy, gR * 0.6, Math.PI * 1.12, Math.PI * 1.35);
  ctx.stroke();
  for (const [k, rr, dh, al] of [[-0.62, 0.16, 150, 0.2], [-0.3, 0.07, 60, 0.3], [0.38, 0.11, 170, 0.18], [0.7, 0.05, 40, 0.3]] as const) {
    const gx = cx + Math.cos(0.9) * gR * k;
    const gy = cy + Math.sin(0.9) * gR * k;
    light(ctx, glowSprite(hue + dh, 55, 70), gx, gy, gR * rr * (1 + 0.15 * breath), al * (0.6 + 0.4 * breath));
  }
  for (const [k, dh] of [[0.97, 150], [0.9, 60], [0.74, 180]] as const) {
    ctx.strokeStyle = hsla(hue + dh, 70, 60, 0.12);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, gR * k, Math.PI * 0.15, Math.PI * 0.6);
    ctx.stroke();
  }
  ctx.restore();

  // 4) Mira fina por cima, que aparece conforme o foco aumenta.
  ctx.globalCompositeOperation = "lighter";
  const arm = R * 0.16;
  ctx.strokeStyle = hsla(hue, 60, 85, 0.45 * sharp);
  ctx.lineWidth = 1;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * arm * 0.35, cy + dy * arm * 0.35);
    ctx.lineTo(cx + dx * arm, cy + dy * arm);
    ctx.stroke();
  }
  ctx.restore();
}

// =====================================================================================
// Criatividade — Caleidoscópio: olhando por dentro de um tubo de latão. Cacos de vidro
// colorido e contas, iluminados por trás, refletidos em 3 espelhos (12 fatias). Nunca repete.
// =====================================================================================

export function kaleidoscope(f: Frame) {
  const { ctx, w, h, t, breath, hue } = f;
  ctx.save();
  const dpr = dprOf(ctx);
  const cx = w / 2;
  const cy = h * 0.42;
  const R = Math.min(w * 0.42, h * 0.245) * (0.93 + 0.09 * breath);

  // Fundo: veludo escuro.
  const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.8);
  bg.addColorStop(0, hsla(hue, 30, 12 + 4 * breath, 1));
  bg.addColorStop(0.45, hsla(hue + 15, 30, 6, 1));
  bg.addColorStop(1, hsla(hue + 30, 25, 2, 1));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // 1) Uma fatia (30°) desenhada num rascunho e depois espelhada 12 vezes.
  const A = TAU / 12;
  const pad = 4;
  const SW = Math.ceil((R + 2) * dpr);
  const SH = Math.ceil((R * 0.5 + pad * 2 + 2) * dpr);
  const wc = scratch("kal", SW, SH);
  const g = wc.getContext("2d")!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = "source-over";
  g.globalAlpha = 1;
  g.clearRect(0, 0, SW, SH);
  g.setTransform(dpr, 0, 0, dpr, 0, pad * dpr); // ápice da fatia em (0, 0)

  // Luz de fundo (vidro fosco iluminado por trás).
  const back = g.createRadialGradient(0, 0, 0, 0, 0, R);
  back.addColorStop(0, hsla(hue + 30, 35, 72 + 10 * breath, 1));
  back.addColorStop(0.35, hsla(hue + 15, 35, 52 + 8 * breath, 1));
  back.addColorStop(0.75, hsla(hue, 40, 30 + 5 * breath, 1));
  back.addColorStop(1, hsla(hue - 15, 45, 14, 1));
  g.fillStyle = back;
  g.fillRect(-2, -pad, R + 4, R * 0.5 + pad * 2);

  const lightAng = -2.3; // a luz vem de cima-esquerda
  const vx: number[] = [];
  const vy: number[] = [];
  for (let i = 0; i < 18; i++) {
    const rr = R * (0.04 + 0.98 * Math.sqrt(0.5 + 0.5 * Math.sin(t * (0.05 + rand(i + 1) * 0.06) + rand(i + 2) * TAU)));
    const ph = A * (0.5 + 0.9 * Math.sin(t * (0.04 + rand(i + 3) * 0.05) + rand(i + 4) * TAU));
    const x = Math.cos(ph) * rr;
    const y = Math.sin(ph) * rr;
    const size = R * (0.09 + rand(i + 5) * 0.16) * (0.4 + 0.6 * rr / R) * (0.95 + 0.1 * breath);
    const col = hue + (rand(i + 9) - 0.5) * 160;

    if (i % 4 === 3) {
      // Conta redonda de vidro: borda escura, miolo claro e um ponto de brilho.
      g.globalCompositeOperation = "multiply";
      const br = size * 0.42;
      const bead = g.createRadialGradient(x - br * 0.3, y - br * 0.35, br * 0.1, x, y, br);
      bead.addColorStop(0, hsla(col, 70, 90, 1));
      bead.addColorStop(0.7, hsla(col, 85, 62, 1));
      bead.addColorStop(1, hsla(col, 80, 34, 1));
      g.fillStyle = bead;
      g.beginPath();
      g.arc(x, y, br, 0, TAU);
      g.fill();
      g.globalCompositeOperation = "lighter";
      light(g, glowSprite(col, 92, 25), x - br * 0.35, y - br * 0.4, br * 0.45, 0.9);
      continue;
    }

    // Caco de vidro facetado.
    const rot = t * (rand(i + 6) - 0.5) * 0.35 + rand(i + 7) * TAU;
    const n = 3 + Math.floor(rand(i + 8) * 4);
    vx.length = 0;
    vy.length = 0;
    for (let k = 0; k < n; k++) {
      const an = rot + (k / n) * TAU + (rand(i * 13 + k) - 0.5) * (TAU / n) * 0.7;
      const rd = size * (0.6 + 0.55 * rand(i * 17 + k));
      vx.push(x + Math.cos(an) * rd);
      vy.push(y + Math.sin(an) * rd);
    }
    const kx = x + Math.cos(rot) * size * 0.18; // quina interna (faceta lapidada)
    const ky = y + Math.sin(rot) * size * 0.18;
    g.globalCompositeOperation = "multiply";
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      const mid = Math.atan2((vy[k] + vy[k2]) / 2 - y, (vx[k] + vx[k2]) / 2 - x);
      const lum = 0.5 + 0.5 * Math.cos(mid - lightAng);
      g.fillStyle = hsla(col, 85, 34 + lum * 44, 1);
      g.beginPath();
      g.moveTo(kx, ky);
      g.lineTo(vx[k], vy[k]);
      g.lineTo(vx[k2], vy[k2]);
      g.closePath();
      g.fill();
    }
    // Brilho das bordas e da quina que pega luz.
    g.globalCompositeOperation = "lighter";
    g.lineJoin = "round";
    g.strokeStyle = hsla(col, 80, 72, 0.28);
    g.lineWidth = 0.9;
    g.beginPath();
    for (let k = 0; k < n; k++) g.lineTo(vx[k], vy[k]);
    g.closePath();
    g.stroke();
    let best = 0;
    for (let k = 1; k < n; k++) if (vx[k] + vy[k] < vx[best] + vy[best]) best = k;
    g.strokeStyle = hsla(col, 50, 92, 0.45);
    g.lineWidth = 1.1;
    g.beginPath();
    g.moveTo(vx[best], vy[best]);
    g.lineTo(kx, ky);
    g.stroke();
    const tw = 0.5 + 0.5 * Math.sin(t * (0.7 + rand(i + 11) * 0.6) + i * 2);
    light(g, glowSprite(col, 92, 30), vx[best], vy[best], size * (0.18 + 0.2 * tw), 0.5 + 0.4 * tw);
  }
  // Recorta a fatia.
  g.globalCompositeOperation = "destination-in";
  g.fillStyle = "#000";
  g.beginPath();
  g.moveTo(0, 0);
  g.arc(0, 0, R, -0.006, A + 0.006);
  g.closePath();
  g.fill();
  g.globalCompositeOperation = "source-over";

  // Carimba as 12 fatias (metade delas espelhadas).
  const spin = t * 0.035;
  for (let k = 0; k < 12; k++) {
    ctx.save();
    ctx.translate(cx, cy);
    if (k % 2) {
      ctx.rotate(spin + (k + 1) * A);
      ctx.scale(1, -1);
    } else ctx.rotate(spin + k * A);
    ctx.drawImage(wc, 0, -pad, SW / dpr, SH / dpr);
    ctx.restore();
  }

  // 2) Profundidade do tubo: borda interna em sombra, emendas dos espelhos, brilho central.
  const inner = ctx.createRadialGradient(cx, cy, R * 0.62, cx, cy, R);
  inner.addColorStop(0, "rgba(0,0,0,0)");
  inner.addColorStop(0.8, "rgba(0,0,0,0.25)");
  inner.addColorStop(1, "rgba(0,0,0,0.75)");
  ctx.fillStyle = inner;
  ctx.beginPath();
  ctx.arc(cx, cy, R + 0.5, 0, TAU);
  ctx.fill();
  ctx.globalCompositeOperation = "lighter";
  ctx.strokeStyle = hsla(hue + 30, 40, 85, 0.07);
  ctx.lineWidth = 1;
  for (let k = 0; k < 6; k++) {
    const an = spin + k * 2 * A;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(an) * R, cy + Math.sin(an) * R);
    ctx.stroke();
  }
  light(ctx, glowSprite(hue + 40, 88, 50), cx, cy, R * (0.08 + 0.05 * breath), 0.7);
  // Reflexo do vidro da ocular por cima de tudo.
  const sheen = ctx.createRadialGradient(cx - R * 0.4, cy - R * 0.45, 0, cx - R * 0.4, cy - R * 0.45, R * 0.75);
  sheen.addColorStop(0, "rgba(255,255,255,0.1)");
  sheen.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = sheen;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, TAU);
  ctx.fill();
  ctx.lineCap = "round";
  ctx.strokeStyle = "rgba(255,255,255,0.09)";
  ctx.lineWidth = R * 0.05;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.88, Math.PI * 1.1, Math.PI * 1.4);
  ctx.stroke();

  // 3) Aro de latão do tubo (cor puxada para a cor escolhida) e sua sombra.
  ctx.globalCompositeOperation = "source-over";
  const out = ctx.createRadialGradient(cx, cy, R * 1.1, cx, cy, R * 1.45);
  out.addColorStop(0, "rgba(0,0,0,0.7)");
  out.addColorStop(1, "rgba(0,0,0,0)");
  ring(ctx, cx, cy, R * 1.1, R * 1.45, out);
  const brassHue = 40; // latão de verdade (o miolo é que leva a cor escolhida)
  ring(ctx, cx, cy, R, R * 1.11, metal(ctx, cx, cy, brassHue, 45, 12, 62, -0.8 + t * 0.01));
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(0,0,0,0.7)";
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = hsla(brassHue, 60, 85, 0.5);
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.105, Math.PI * 1.05, Math.PI * 1.65);
  ctx.stroke();
  ctx.restore();
}

// =====================================================================================
// Decisão — Clareza: debaixo d'água. No começo a água está turva, cheia de sedimentos
// rodopiando; aos poucos tudo assenta no fundo de areia e a luz entra limpa, com raios e
// o desenho de luz (cáusticas) dançando na areia.
// =====================================================================================

/** Desenho de luz na água (cáusticas): rede de linhas claras, que se repete sem emenda. */
function causticTile(hue: number) {
  return cached(`caus${hk(hue)}`, 128, 128, 1, (g) => {
    const img = g.createImageData(128, 128);
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 128; x++) {
        const p = (x / 128) * TAU;
        const q = (y / 128) * TAU;
        const n1 = Math.sin(p * 2 + Math.sin(q * 3) * 1.3 + 0.5) + Math.sin(q * 2 + Math.sin(p * 3 + 1) * 1.3);
        const n2 = Math.sin((p + q) * 2 + Math.sin(p * 2 - q) * 1.1) + Math.sin((p - q) * 3 + Math.sin(q * 2) * 0.9 + 2);
        const v = Math.min(1, Math.exp(-n1 * n1 * 6) + 0.7 * Math.exp(-n2 * n2 * 7));
        const o = (y * 128 + x) * 4;
        img.data[o] = img.data[o + 1] = img.data[o + 2] = 255;
        img.data[o + 3] = Math.round(v * 230);
      }
    }
    g.putImageData(img, 0, 0);
    g.globalCompositeOperation = "source-in";
    g.fillStyle = hsla(hue, 60, 82, 1);
    g.fillRect(0, 0, 128, 128);
  });
}

/** Nuvens de barro em suspensão (textura macia, pequena, esticada na tela). */
function murkTexture(hue: number) {
  return cached(`murk${hk(hue)}`, 96, 192, 1, (g) => {
    for (let i = 0; i < 110; i++) {
      const x = rand(i + 300) * 96;
      const y = rand(i + 310) * 192;
      const r = 6 + rand(i + 320) * 30;
      const c = 34 + rand(i + 330) * 12;
      const dark = rand(i + 340) > 0.55;
      const l = dark ? 6 + rand(i + 350) * 8 : 30 + rand(i + 350) * 22;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, hsla(c, 32, l, dark ? 0.45 : 0.3));
      gr.addColorStop(0.5, hsla(c, 32, l, dark ? 0.2 : 0.12));
      gr.addColorStop(1, hsla(c, 32, l, 0));
      g.fillStyle = gr;
      g.fillRect(0, 0, 96, 192);
    }
  });
}

/** Grãozinho de sedimento (disco macio e fosco). */
function siltSprite(hue: number) {
  return cached(`silt${hk(hue)}`, 32, 32, 1, (g) => {
    const c = lerp(38, hue, 0.35);
    const gr = g.createRadialGradient(15, 15, 0, 16, 16, 16);
    gr.addColorStop(0, hsla(c, 30, 72, 1));
    gr.addColorStop(0.35, hsla(c, 28, 55, 0.7));
    gr.addColorStop(1, hsla(c, 25, 40, 0));
    g.fillStyle = gr;
    g.fillRect(0, 0, 32, 32);
  });
}

/** Bolha de ar: aro claro, miolo transparente e um ponto de brilho. */
function bubbleSprite(hue: number) {
  return cached(`bub${hk(hue)}`, 32, 32, 2, (g) => {
    const gr = g.createRadialGradient(16, 16, 6, 16, 16, 15);
    gr.addColorStop(0, hsla(hue, 60, 80, 0.05));
    gr.addColorStop(0.8, hsla(hue, 60, 85, 0.35));
    gr.addColorStop(1, hsla(hue, 60, 90, 0));
    g.fillStyle = gr;
    g.fillRect(0, 0, 32, 32);
    g.fillStyle = "rgba(255,255,255,0.85)";
    g.beginPath();
    g.arc(11, 10, 3, 0, TAU);
    g.fill();
  });
}

/** Fundo de areia com pedrinhas (desenhado uma vez). */
function sandBed(w: number, h: number, bedY: number, hue: number, dpr: number) {
  return cached(`sand${hk(hue)}`, w, h - bedY + 40, dpr, (g) => {
    const H = h - bedY + 40;
    const top = (x: number) => 30 + Math.sin((x / w) * TAU * 0.8 + 1) * 14 + Math.sin((x / w) * TAU * 2.3) * 5;
    g.beginPath();
    g.moveTo(0, H);
    for (let x = 0; x <= w + 8; x += 8) g.lineTo(x, top(x));
    g.lineTo(w, H);
    g.closePath();
    const sg = g.createLinearGradient(0, 10, 0, H);
    sg.addColorStop(0, hsla(lerp(38, hue, 0.3), 30, 34, 1));
    sg.addColorStop(0.5, hsla(lerp(38, hue, 0.3), 25, 20, 1));
    sg.addColorStop(1, hsla(lerp(38, hue, 0.3), 20, 9, 1));
    g.fillStyle = sg;
    g.fill();
    g.save();
    g.clip();
    for (let i = 0; i < 700; i++) {
      g.fillStyle = rand(i + 800) > 0.5 ? "rgba(0,0,0,0.22)" : "rgba(255,240,220,0.1)";
      g.fillRect(rand(i + 810) * w, rand(i + 820) * H, 1.2, 1.2);
    }
    // Ondulações da areia.
    g.strokeStyle = "rgba(0,0,0,0.18)";
    g.lineWidth = 1.5;
    for (let k = 0; k < 9; k++) {
      const y0 = 40 + k * (H / 9);
      g.beginPath();
      for (let x = 0; x <= w; x += 10) g.lineTo(x, y0 + Math.sin(x * 0.045 + k * 1.7) * 4);
      g.stroke();
    }
    // Pedrinhas com volume (sombra, corpo, brilho).
    for (let i = 0; i < 16; i++) {
      const x = rand(i + 900) * w;
      const y = top(x) + 14 + rand(i + 910) * (H - 40);
      const rx = 4 + rand(i + 920) * 11;
      const ry = rx * (0.45 + rand(i + 930) * 0.2);
      g.fillStyle = "rgba(0,0,0,0.4)";
      g.beginPath();
      g.ellipse(x + 2, y + ry * 0.6, rx * 1.05, ry, 0, 0, TAU);
      g.fill();
      const pg = g.createRadialGradient(x - rx * 0.3, y - ry * 0.4, 0, x, y, rx);
      const l = 26 + rand(i + 940) * 22;
      pg.addColorStop(0, hsla(lerp(30, hue, 0.4), 12, l + 18, 1));
      pg.addColorStop(1, hsla(lerp(30, hue, 0.4), 12, l - 12, 1));
      g.fillStyle = pg;
      g.beginPath();
      g.ellipse(x, y, rx, ry, 0, 0, TAU);
      g.fill();
    }
    g.restore();
  });
}

export function clarity(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  ctx.save();
  const dpr = dprOf(ctx);
  const cx = w / 2;
  const clear = ease(progress * 1.15);
  const murk = 1 - clear;
  const bedY = h * 0.82;

  // 1) Corpo d'água: mais claro perto da superfície, escuro no fundo.
  const wg = ctx.createLinearGradient(0, 0, 0, h);
  wg.addColorStop(0, hsla(hue, 55, 21 + 5 * breath, 1));
  wg.addColorStop(0.4, hsla(hue + 8, 55, 12 + 2 * breath, 1));
  wg.addColorStop(1, hsla(hue + 15, 50, 4, 1));
  ctx.fillStyle = wg;
  ctx.fillRect(0, 0, w, h);
  // Turbidez: água barrenta por cima (some aos poucos).
  const mg = ctx.createLinearGradient(0, 0, 0, h);
  mg.addColorStop(0, hsla(40, 34, 24, 0.8 * murk));
  mg.addColorStop(0.5, hsla(34, 32, 12, 0.8 * murk));
  mg.addColorStop(1, hsla(30, 25, 5, 0.85 * murk));
  if (murk > 0.01) {
    ctx.fillStyle = mg;
    ctx.fillRect(0, 0, w, h);
  }

  // 2) Fundo de areia, com o desenho de luz dançando quando a água limpa.
  const bed = sandBed(w, h, bedY, hue, dpr);
  ctx.drawImage(bed, 0, bedY - 40, w, h - bedY + 40);
  const caus = causticTile(hue);
  const pat = ctx.createPattern(caus, "repeat");
  if (pat && clear > 0.05) {
    ctx.save();
    ctx.beginPath();
    for (let x = 0; x <= w + 8; x += 8) {
      ctx.lineTo(x, bedY - 10 + Math.sin((x / w) * TAU * 0.8 + 1) * 14 + Math.sin((x / w) * TAU * 2.3) * 5);
    }
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.clip();
    ctx.globalCompositeOperation = "lighter";
    for (const [sx, sy, vx, vy, al] of [[1.7, 0.75, 7, 3, 0.32], [2.3, 1, -5, 4, 0.22]] as const) {
      pat.setTransform(new DOMMatrix().translate(t * vx, bedY + t * vy).scale(sx, sy));
      ctx.fillStyle = pat;
      ctx.globalAlpha = al * clear * (0.7 + 0.3 * breath);
      ctx.fillRect(0, bedY - 40, w, h - bedY + 40);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
  // A areia também fica turva enquanto a água está suja.
  if (murk > 0.01) {
    ctx.fillStyle = hsla(35, 28, 14, 0.7 * murk);
    ctx.fillRect(0, bedY - 40, w, h - bedY + 40);
  }

  // 3) Raios de sol entrando pela superfície (curtos e difusos na água turva).
  ctx.globalCompositeOperation = "lighter";
  const len = h * lerp(0.5, 1, clear);
  for (let i = 0; i < 6; i++) {
    const x0 = w * (-0.15 + i * 0.22) + Math.sin(t * 0.12 + i * 1.7) * w * 0.04;
    const wTop = 12 + rand(i + 30) * 26;
    const wBot = wTop * 2.5 + 50;
    const slant = w * 0.22;
    const al = (0.045 + 0.05 * rand(i + 31)) * (0.3 + 0.7 * clear) * (0.55 + 0.6 * breath) * (0.7 + 0.3 * Math.sin(t * 0.35 + i * 2));
    const rg = ctx.createLinearGradient(x0, 0, x0 + slant, len);
    rg.addColorStop(0, hsla(hue - 10, 60, 85, al * 0.35));
    rg.addColorStop(0.12, hsla(hue - 10, 60, 85, al));
    rg.addColorStop(0.6, hsla(hue, 60, 70, al * 0.45));
    rg.addColorStop(1, hsla(hue, 60, 70, 0));
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.moveTo(x0 - wTop / 2, 0);
    ctx.lineTo(x0 + wTop / 2, 0);
    ctx.lineTo(x0 + slant + wBot / 2, len);
    ctx.lineTo(x0 + slant - wBot / 2, len);
    ctx.closePath();
    ctx.fill();
  }
  // Brilho da superfície vista de baixo (bem suave para não atrapalhar o texto).
  if (pat) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, h * 0.1);
    ctx.clip();
    pat.setTransform(new DOMMatrix().translate(-t * 9, t * 2).scale(2.4, 0.5));
    ctx.fillStyle = pat;
    ctx.globalAlpha = 0.05 + 0.08 * clear;
    ctx.fillRect(0, 0, w, h * 0.1);
    ctx.globalAlpha = 1;
    ctx.restore();
  }
  // Luz limpa que aparece no meio conforme a água clareia.
  const sun = ctx.createRadialGradient(cx + w * 0.1, -h * 0.05, 0, cx + w * 0.1, -h * 0.05, h * 0.6);
  sun.addColorStop(0, hsla(hue - 10, 60, 75, (0.1 + 0.12 * clear) * (0.7 + 0.3 * breath)));
  sun.addColorStop(0.5, hsla(hue, 60, 55, (0.03 + 0.05 * clear) * (0.7 + 0.3 * breath)));
  sun.addColorStop(1, hsla(hue, 60, 50, 0));
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, w, h * 0.6);

  // 4) Nuvens de barro rodopiando (some com o tempo).
  ctx.globalCompositeOperation = "source-over";
  if (murk > 0.02) {
    const tex = murkTexture(hue);
    for (const [k, sp, al] of [[0, 1, 1]] as const) {
      const ox = Math.sin(t * 0.05 * sp + k * 2) * w * 0.15 - w * 0.2;
      const oy = Math.cos(t * 0.04 * sp + k) * h * 0.05 - h * 0.08 + (1 - murk) * h * 0.25;
      ctx.globalAlpha = al * murk;
      ctx.drawImage(tex, ox, oy, w * 1.4, h * 1.2);
    }
    ctx.globalAlpha = 1;
  }

  // 5) Sedimentos em várias profundidades: os de perto grandes e desfocados.
  const silt = siltSprite(hue);
  for (let i = 0; i < 110; i++) {
    const z = rand(i + 50);
    const delay = rand(i) * 0.45;
    const settle = ease((progress - delay) / 0.5);
    const sw = 1 - settle;
    const bx = rand(i + 4) * w;
    const by = rand(i + 5) * h * 0.85;
    const x = bx + Math.sin(t * (0.15 + rand(i + 2) * 0.2) + i) * 30 * sw + Math.sin(t * 0.07 + i * 0.3) * w * 0.08 * sw;
    const y0 = by + Math.cos(t * (0.12 + rand(i + 3) * 0.15) + i * 1.7) * 24 * sw - breath * 6 * (0.3 + z) * sw;
    const near = z > 0.85;
    const yEnd = near ? h * 1.15 : bedY + rand(i + 6) * (h - bedY) * 0.6;
    const y = lerp(y0, yEnd, settle);
    const size = 1.4 + z * z * (near ? 13 : 5);
    const alpha = (near ? 0.22 : 0.35 + 0.45 * (1 - z)) * lerp(1, 0.6, settle);
    light(ctx, silt, x, y, size, alpha);
  }
  // Partículas que brilham quando cruzam a luz (só na água limpa).
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 24; i++) {
    const x = rand(i + 600) * w + Math.sin(t * 0.1 + i) * 14;
    const y = ((rand(i + 610) * h * 0.8 + t * (2 + rand(i + 620) * 3)) % (h * 0.8)) + h * 0.06;
    const tw = 0.5 + 0.5 * Math.sin(t * (0.5 + rand(i + 630)) + i * 3);
    light(ctx, glowSprite(hue, 85, 40), x, y, 1.5 + rand(i + 640) * 2.5, clear * tw * 0.6);
  }
  // Bolhinhas subindo devagar.
  const bub = bubbleSprite(hue);
  ctx.globalCompositeOperation = "source-over";
  for (let i = 0; i < 6; i++) {
    const sp = 14 + rand(i + 700) * 16;
    const y = h * 0.95 - ((t * sp + rand(i + 710) * h) % (h * 0.95));
    const x = w * (0.12 + rand(i + 720) * 0.76) + Math.sin(t * 2 + i) * 3;
    const r = 2 + rand(i + 730) * 3.5;
    light(ctx, bub, x, y, r, (0.35 + 0.5 * clear) * clamp01(y / (h * 0.15)));
  }
  ctx.restore();
}

// =====================================================================================
// Meditação — Mandala sagrada: a "flor da vida" gravada em ouro de luz sobre uma placa de
// metal escuro. Os círculos vão se gravando aos poucos (uma faísca desenha cada um),
// com sulco, brilho de metal e luz suave; poeira dourada flutua num feixe de luz.
// =====================================================================================

/** Placa de bronze escuro, escovada, com borda chanfrada e contas em relevo. */
function mandalaPlate(P: number, hue: number, dpr: number) {
  const S = P * 2 + 12;
  return cached(`plate${hk(hue)}`, S, S, dpr, (g) => {
    const c = S / 2;
    const base = g.createRadialGradient(c - P * 0.3, c - P * 0.35, P * 0.05, c, c, P);
    base.addColorStop(0, hsla(hue, 22, 19, 1));
    base.addColorStop(0.6, hsla(hue, 22, 10, 1));
    base.addColorStop(1, hsla(hue, 22, 5, 1));
    g.fillStyle = base;
    g.beginPath();
    g.arc(c, c, P, 0, TAU);
    g.fill();
    // Metal escovado (riscos finos concêntricos).
    for (let i = 0; i < 90; i++) {
      g.strokeStyle = i % 2 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.06)";
      g.lineWidth = 1;
      g.beginPath();
      g.arc(c, c, P * (0.02 + (i / 90) * 0.9) + rand(i) * 2, 0, TAU);
      g.stroke();
    }
    // Brilho largo do metal (reflexo em faixa diagonal).
    g.save();
    g.beginPath();
    g.arc(c, c, P, 0, TAU);
    g.clip();
    g.globalCompositeOperation = "lighter";
    g.fillStyle = metal(g, c, c, hue, 25, 0, 9, 0.4);
    g.globalAlpha = 0.6;
    g.fillRect(0, 0, S, S);
    g.restore();
    // Borda chanfrada.
    const bev = g.createLinearGradient(c - P, c - P, c + P, c + P);
    bev.addColorStop(0, hsla(hue, 40, 62, 1));
    bev.addColorStop(0.45, hsla(hue, 30, 24, 1));
    bev.addColorStop(1, hsla(hue, 25, 6, 1));
    g.strokeStyle = bev;
    g.lineWidth = 5;
    g.beginPath();
    g.arc(c, c, P - 2.5, 0, TAU);
    g.stroke();
    const bev2 = g.createLinearGradient(c - P, c - P, c + P, c + P);
    bev2.addColorStop(0, hsla(hue, 25, 6, 1));
    bev2.addColorStop(1, hsla(hue, 40, 45, 1));
    g.strokeStyle = bev2;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(c, c, P * 0.93, 0, TAU);
    g.stroke();
    // Contas em relevo na borda.
    for (let i = 0; i < 72; i++) {
      const an = (i / 72) * TAU;
      const x = c + Math.cos(an) * P * 0.965;
      const y = c + Math.sin(an) * P * 0.965;
      g.fillStyle = "rgba(0,0,0,0.55)";
      g.beginPath();
      g.arc(x + 0.6, y + 0.9, 1.6, 0, TAU);
      g.fill();
      g.fillStyle = hsla(hue, 40, 45, 1);
      g.beginPath();
      g.arc(x, y, 1.4, 0, TAU);
      g.fill();
      g.fillStyle = hsla(hue, 50, 85, 0.8);
      g.beginPath();
      g.arc(x - 0.5, y - 0.5, 0.6, 0, TAU);
      g.fill();
    }
  });
}

/** Pedra preciosa redonda (cabochão): esfera com brilho. */
function gem(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, hue: number, glow: number) {
  const gg = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
  gg.addColorStop(0, hsla(hue, 80, 88, 1));
  gg.addColorStop(0.35, hsla(hue, 85, 55 + 10 * glow, 1));
  gg.addColorStop(1, hsla(hue, 80, 14, 1));
  ctx.fillStyle = "rgba(0,0,0,0.5)";
  ctx.beginPath();
  ctx.arc(x + r * 0.15, y + r * 0.25, r * 1.1, 0, TAU);
  ctx.fill();
  ctx.fillStyle = gg;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

export function mandala(f: Frame) {
  const { ctx, w, h, t, breath, hue, progress } = f;
  ctx.save();
  const dpr = dprOf(ctx);
  const cx = w / 2;
  const cy = h * 0.42;
  const r = Math.min(w, h * 0.8) * 0.13 * (0.95 + 0.07 * breath);

  // 1) Ambiente: sala escura com um feixe de luz diagonal e poeira dourada.
  const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.8);
  bg.addColorStop(0, hsla(hue, 30, 11 + 4 * breath, 1));
  bg.addColorStop(0.5, hsla(hue + 15, 30, 5, 1));
  bg.addColorStop(1, hsla(hue + 25, 25, 2, 1));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = "lighter";
  const beam = ctx.createLinearGradient(w * 0.9, 0, w * 0.2, h * 0.75);
  beam.addColorStop(0, hsla(hue + 20, 50, 70, 0.02));
  beam.addColorStop(0.35, hsla(hue + 20, 50, 70, 0.06 + 0.04 * breath));
  beam.addColorStop(1, hsla(hue + 20, 50, 70, 0));
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(w * 0.7, 0);
  ctx.lineTo(w * 1.05, 0);
  ctx.lineTo(w * 0.45, h * 0.85);
  ctx.lineTo(-w * 0.15, h * 0.85);
  ctx.closePath();
  ctx.fill();

  // 2) Placa de metal com sombra no fundo.
  ctx.globalCompositeOperation = "source-over";
  const P = r * 3.5;
  const sh = ctx.createRadialGradient(cx + 8, cy + 16, P * 0.9, cx + 8, cy + 16, P * 1.3);
  sh.addColorStop(0, "rgba(0,0,0,0.7)");
  sh.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = sh;
  ctx.fillRect(cx - P * 1.4, cy - P * 1.4, P * 2.9, P * 2.9);
  const plate = mandalaPlate(Math.round(Math.min(w, h * 0.8) * 0.13 * 3.5), hue, dpr);
  const ps = P * 2 + 12 * (P / Math.round(Math.min(w, h * 0.8) * 0.13 * 3.5));
  ctx.drawImage(plate, cx - ps / 2, cy - ps / 2, ps, ps);
  // Luz no centro da placa que respira.
  ctx.globalCompositeOperation = "lighter";
  light(ctx, glowSprite(hue + 20, 60, 50), cx, cy, P * (0.9 + 0.25 * breath), 0.12 + 0.12 * breath);

  // 3) Flor da vida: 1 + 6 + 12 círculos em grade hexagonal.
  const centers: [number, number][] = [[0, 0]];
  for (let rg = 1; rg <= 2; rg++) {
    for (let side = 0; side < 6; side++) {
      for (let k = 0; k < rg; k++) {
        const a0 = (side / 6) * TAU;
        const a1 = ((side + 1) / 6) * TAU;
        centers.push([lerp(Math.cos(a0), Math.cos(a1), k / rg) * rg, lerp(Math.sin(a0), Math.sin(a1), k / rg) * rg]);
      }
    }
  }
  const shown = lerp(1, centers.length, ease(progress * 1.1));
  const rot = t * 0.02;
  const lines = new Path2D();
  let penX = cx;
  let penY = cy;
  let pen = 0;
  centers.forEach(([x, y], i) => {
    const appear = clamp01(shown - i);
    if (appear <= 0) return;
    const px = cx + (x * Math.cos(rot) - y * Math.sin(rot)) * r;
    const py = cy + (x * Math.sin(rot) + y * Math.cos(rot)) * r;
    const a0 = i === 0 ? rot - Math.PI / 2 : Math.atan2(cy - py, cx - px);
    lines.moveTo(px + Math.cos(a0) * r, py + Math.sin(a0) * r);
    lines.arc(px, py, r, a0, a0 + TAU * appear);
    if (appear < 1) {
      penX = px + Math.cos(a0 + TAU * appear) * r;
      penY = py + Math.sin(a0 + TAU * appear) * r;
      pen = 1;
    }
  });
  // Círculos de fora que contêm a flor.
  const outer = new Path2D();
  const oA = ease(clamp01(progress * 1.6));
  for (const k of [3, 3.14]) {
    outer.moveTo(cx + Math.cos(rot - Math.PI / 2) * r * k, cy + Math.sin(rot - Math.PI / 2) * r * k);
    outer.arc(cx, cy, r * k, rot - Math.PI / 2, rot - Math.PI / 2 + TAU * Math.max(0.001, oA));
  }

  // Gravação em camadas: sulco escuro, metal, fio de luz e brilho.
  const gold = ctx.createLinearGradient(cx - r * 3.2, cy - r * 3.2, cx + r * 3.2, cy + r * 3.2);
  gold.addColorStop(0, hsla(hue + 10, 70, 84, 1));
  gold.addColorStop(0.3, hsla(hue, 60, 52, 1));
  gold.addColorStop(0.5, hsla(hue + 15, 75, 76, 1));
  gold.addColorStop(0.72, hsla(hue, 55, 38, 1));
  gold.addColorStop(1, hsla(hue + 10, 65, 62, 1));
  ctx.lineCap = "round";
  const engrave = (path: Path2D, k: number) => {
    ctx.globalCompositeOperation = "source-over";
    ctx.save();
    ctx.translate(1, 1.6);
    ctx.strokeStyle = "rgba(0,0,0,0.65)";
    ctx.lineWidth = 3.6 * k;
    ctx.stroke(path);
    ctx.restore();
    ctx.strokeStyle = gold;
    ctx.lineWidth = 2.2 * k;
    ctx.stroke(path);
    ctx.save();
    ctx.translate(-0.5, -0.7);
    ctx.strokeStyle = hsla(hue + 10, 60, 95, 0.55);
    ctx.lineWidth = 0.7;
    ctx.stroke(path);
    ctx.restore();
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = hsla(hue, 90, 60, (0.06 + 0.08 * breath) * k);
    ctx.lineWidth = 8;
    ctx.stroke(path);
    ctx.strokeStyle = hsla(hue + 10, 90, 72, (0.12 + 0.18 * breath) * k);
    ctx.lineWidth = 2.6;
    ctx.stroke(path);
  };
  engrave(outer, 0.85);
  engrave(lines, 1);

  // Pedras: uma no centro e seis no anel de fora, aparecendo com o desenho.
  ctx.globalCompositeOperation = "source-over";
  gem(ctx, cx, cy, r * 0.17 * (0.95 + 0.1 * breath), hue, breath);
  for (let k = 0; k < 6; k++) {
    const appear = clamp01(oA * 6 - k);
    if (appear <= 0) continue;
    const an = rot - Math.PI / 2 + (k / 6) * TAU;
    gem(ctx, cx + Math.cos(an) * r * 3.07, cy + Math.sin(an) * r * 3.07, r * 0.085 * appear, hue + 180, breath);
  }
  ctx.globalCompositeOperation = "lighter";
  light(ctx, glowSprite(hue, 92, 30), cx - r * 0.06, cy - r * 0.07, r * 0.07, 0.9);
  light(ctx, glowSprite(hue + 20, 80), cx, cy, r * (1 + 0.6 * breath), 0.35 + 0.2 * breath);
  // Brilho nas 6 pétalas internas (encontros dos círculos), pulsando com a respiração.
  for (let k = 0; k < 6; k++) {
    const an = rot + (k / 6) * TAU;
    light(ctx, glowSprite(hue + 10, 85, 60), cx + Math.cos(an) * r * 0.5, cy + Math.sin(an) * r * 0.5, r * 0.3, (0.12 + 0.25 * breath) * clamp01(shown - 6));
  }
  // Faísca que está gravando.
  if (pen) {
    light(ctx, glowSprite(hue, 75), penX, penY, 22 + 8 * breath, 0.5);
    light(ctx, glowSprite(hue, 96, 30), penX, penY, 5, 1);
  }
  // Poeira dourada flutuando no feixe de luz.
  for (let i = 0; i < 34; i++) {
    const d = rand(i + 70);
    const along = (rand(i + 71) + t * 0.004 * (0.5 + d)) % 1;
    const bx = lerp(w * 0.85, w * 0.15, along) + (rand(i + 72) - 0.5) * w * 0.35 + Math.sin(t * 0.2 + i) * 10;
    const by = lerp(0, h * 0.8, along) + Math.cos(t * 0.17 + i * 1.3) * 10;
    const tw = 0.5 + 0.5 * Math.sin(t * (0.5 + rand(i + 73)) + i);
    light(ctx, glowSprite(hue + 30, 80, 50), bx, by, 1.5 + d * 3.5, (0.15 + 0.4 * tw) * (by < h * 0.13 ? 0.4 : 1));
  }
  ctx.restore();
}

// =====================================================================================
// Confiança — Farol: um farol de pedra firme sobre a ponta de rochas, à noite, junto ao mar.
// O facho gira devagar pelo ar úmido (luz volumétrica), ondas quebram nas pedras com espuma
// e borrifo, a lua e a lanterna se refletem na água. Ao inspirar a lanterna acende mais e o
// facho vai mais longe; ao soltar o ar o mar acalma. Com a sessão o céu clareia (aurora).
// =====================================================================================

/** Medidas do farol e da costa (tudo proporcional à tela). */
function lhGeo(w: number, h: number) {
  const tx = w * 0.34;
  const tb = h * 0.637; // base da torre
  const tt = h * 0.322; // piso da varanda
  const gw = w * 0.04; // meia largura do vidro da lanterna
  const gBot = tt - h * 0.018;
  const gTop = tt - h * 0.062;
  return {
    tx, tb, tt, gw, gTop, gBot,
    bw: w * 0.084, // meia largura na base
    tw: w * 0.058, // meia largura no topo
    ly: (gTop + gBot) / 2,
    hz: h * 0.575, // horizonte
    wl: h * 0.703, // linha d'água na ponta de pedra
    x1: w * 0.665, // ponta da pedra
  };
}

/** Perfil de cima da ponta de pedra. */
function capeTop(x: number, w: number, h: number) {
  const u = x / w;
  let y = h * 0.636 + Math.sin(u * 23 + 1) * h * 0.003 + Math.sin(u * 61 + 2) * h * 0.0016;
  if (u > 0.43) y += ease((u - 0.43) / 0.235) * h * 0.067;
  if (u < 0.2) y += ease((0.2 - u) / 0.2) * h * 0.014;
  const k = Math.floor(x / 7);
  const fr = x / 7 - k;
  y += (lerp(rand(k + 40), rand(k + 41), fr) - 0.5) * h * 0.005;
  return y;
}

/** Pedra com volume: base escura, lascas iluminadas pela lua (do alto à direita), fendas e grão. */
function paintRock(g: CanvasRenderingContext2D, path: () => void, box: [number, number, number, number], hue: number,
  seed: number, n: number, rMin: number, rMax: number, lit = 1) {
  const [x0, y0, x1, y1] = box;
  g.save();
  path();
  const base = g.createLinearGradient(0, y0, 0, y1);
  base.addColorStop(0, hsla(hue, 12, 15 * lit, 1));
  base.addColorStop(1, hsla(hue, 16, 4, 1));
  g.fillStyle = base;
  g.fill();
  g.clip();
  const items: [number, number, number, number][] = [];
  for (let i = 0; i < n; i++) items.push([lerp(x0, x1, rand(seed + i * 3)), lerp(y0, y1, rand(seed + i * 3 + 1)), lerp(rMin, rMax, rand(seed + i * 3 + 2)), i]);
  items.sort((a, b) => a[1] - b[1]);
  for (const [cx, cy, r, i] of items) {
    const verts: [number, number][] = [];
    const m = 6 + Math.floor(rand(seed + i + 77) * 3);
    for (let j = 0; j < m; j++) {
      const a = (j / m) * TAU + rand(seed + i * 7 + j) * 0.6;
      const rr = r * (0.65 + 0.5 * rand(seed + i * 11 + j));
      verts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.72]);
    }
    const depth = (cy - y0) / Math.max(1, y1 - y0);
    const l = (11 + rand(seed + i + 5) * 13) * lit * (1 - depth * 0.55);
    const fg = g.createLinearGradient(cx + r * 0.6, cy - r * 0.7, cx - r * 0.5, cy + r * 0.6);
    fg.addColorStop(0, hsla(hue, 14, l + 6, 1));
    fg.addColorStop(0.45, hsla(hue, 13, l, 1));
    fg.addColorStop(1, hsla(hue, 16, l * 0.3, 1));
    g.fillStyle = fg;
    g.beginPath();
    verts.forEach(([vx, vy]) => g.lineTo(vx, vy));
    g.closePath();
    g.fill();
    g.strokeStyle = "rgba(0,0,0,0.5)";
    g.lineWidth = 1;
    g.stroke();
    // Arestas viradas para a lua ganham um fio de luz fria.
    g.strokeStyle = hsla(hue, 30, 62 * lit, 0.3);
    g.lineWidth = 0.8;
    for (let j = 0; j < m; j++) {
      const [ax, ay] = verts[j];
      const [bx, by] = verts[(j + 1) % m];
      const nx = by - ay;
      const ny = -(bx - ax);
      const nl = Math.hypot(nx, ny) || 1;
      if ((nx * 0.6 - ny * 0.8) / nl > 0.35) {
        g.beginPath();
        g.moveTo(ax, ay);
        g.lineTo(bx, by);
        g.stroke();
      }
    }
  }
  for (let i = 0; i < n * 14; i++) {
    g.fillStyle = rand(seed + i + 3000) > 0.5 ? "rgba(0,0,0,0.3)" : hsla(hue, 15, 70, 0.07);
    g.fillRect(lerp(x0, x1, rand(seed + i + 3100)), lerp(y0, y1, rand(seed + i + 3200)), 1.2, 1.2);
  }
  g.restore();
}

/** Faixas da tela ocupadas pelas camadas fixas (para não guardar tela inteira). */
const LAND = [0.17, 0.725] as const;
const FORE = 0.86;

/** Ponta de pedra + torre do farol (sem o vidro e a grade, que mudam a cada quadro). */
function lhLand(w: number, h: number, hue: number, dpr: number) {
  return cached(`lhland${hk(hue)}`, w, h * LAND[1] - h * LAND[0], dpr, (g) => {
    g.translate(0, -h * LAND[0]);
    const G = lhGeo(w, h);
    const { tx, tb, tt, bw, tw, gw, gTop, gBot, wl, x1 } = G;
    // --- Rochedos no mar perto da ponta ---
    for (const [sx, sr, sh] of [[w * 0.72, w * 0.035, h * 0.016], [w * 0.775, w * 0.02, h * 0.009], [w * 0.69, w * 0.018, h * 0.011]] as const) {
      paintRock(g, () => {
        g.beginPath();
        g.moveTo(sx - sr, wl + 1);
        for (let k = 0; k <= 8; k++) {
          const u = k / 8;
          g.lineTo(sx - sr + u * sr * 2, wl - Math.sin(u * Math.PI) * sh * (0.8 + 0.4 * rand(sx + k)));
        }
        g.lineTo(sx + sr, wl + 2);
        g.closePath();
      }, [sx - sr, wl - sh, sx + sr, wl + 2], hue, Math.round(sx), 6, 4, 9, 0.9);
    }
    // --- Ponta de pedra ---
    const cape = () => {
      g.beginPath();
      g.moveTo(-10, wl + 3);
      for (let x = -10; x <= x1; x += 3) g.lineTo(x, capeTop(x, w, h));
      g.lineTo(x1 + 6, wl + 1);
      for (let x = x1; x >= -10; x -= 6) g.lineTo(x, wl + 1.5 + Math.sin(x * 0.21) * 1.2 + rand(x + 9) * 1.5);
      g.closePath();
    };
    paintRock(g, cape, [-10, h * 0.62, x1 + 6, wl + 3], hue, 500, 90, 5, 17, 1.15);
    // Rocha molhada perto da água: mais escura.
    g.save();
    cape();
    g.clip();
    const wet = g.createLinearGradient(0, wl - h * 0.02, 0, wl + 2);
    wet.addColorStop(0, "rgba(0,0,0,0)");
    wet.addColorStop(1, "rgba(0,0,0,0.55)");
    g.fillStyle = wet;
    g.fillRect(-10, wl - h * 0.02, x1 + 20, h * 0.03);
    g.restore();
    // Borda de cima recortada pela luz da lua.
    g.strokeStyle = hsla(hue, 25, 60, 0.35);
    g.lineWidth = 1;
    g.beginPath();
    for (let x = -10; x <= x1; x += 3) g.lineTo(x, capeTop(x, w, h) + 0.5);
    g.stroke();

    // --- Base (embasamento) ---
    const pw = bw + w * 0.018;
    const pTop = tb - h * 0.016;
    const pg = g.createLinearGradient(tx - pw, 0, tx + pw, 0);
    pg.addColorStop(0, hsla(hue, 10, 8, 1));
    pg.addColorStop(0.62, hsla(hue, 10, 30, 1));
    pg.addColorStop(0.8, hsla(hue, 10, 34, 1));
    pg.addColorStop(1, hsla(hue, 10, 14, 1));
    g.fillStyle = pg;
    g.fillRect(tx - pw, pTop, pw * 2, h * 0.024);
    g.fillStyle = "rgba(0,0,0,0.35)";
    for (let k = 0; k < 3; k++) g.fillRect(tx - pw, pTop + k * h * 0.008, pw * 2, 0.8);
    for (let k = 0; k < 10; k++) g.fillRect(tx - pw + (k + (k % 2) * 0.5) * (pw * 0.2), pTop + (k % 3) * h * 0.008, 0.8, h * 0.008);
    g.fillStyle = hsla(hue, 20, 60, 0.35);
    g.fillRect(tx - pw, pTop, pw * 2, 1);

    // --- Torre ---
    const tower = () => {
      g.beginPath();
      g.moveTo(tx - tw, tt);
      g.lineTo(tx + tw, tt);
      g.lineTo(tx + bw, pTop);
      g.lineTo(tx - bw, pTop);
      g.closePath();
    };
    const hwAt = (y: number) => tw + (bw - tw) * ((y - tt) / (pTop - tt));
    const H = pTop - tt;
    g.save();
    tower();
    g.fillStyle = hsla(hue, 8, 76, 1);
    g.fill();
    g.clip();
    // Faixas vermelhas clássicas.
    g.fillStyle = hsla(356, 48, 40, 1);
    for (const [a, b] of [[0.16, 0.34], [0.55, 0.73]]) g.fillRect(tx - bw, tt + H * a, bw * 2, H * (b - a));
    // Fiadas de pedra (juntas que se apertam nas bordas do cilindro).
    for (let y = tt + 4, row = 0; y < pTop; y += 6.5, row++) {
      const hw = hwAt(y);
      g.fillStyle = "rgba(0,0,0,0.16)";
      g.fillRect(tx - hw, y, hw * 2, 0.9);
      g.fillStyle = "rgba(255,255,255,0.06)";
      g.fillRect(tx - hw, y + 1, hw * 2, 0.6);
      g.fillStyle = "rgba(0,0,0,0.12)";
      for (let k = 0; k < 9; k++) {
        const th = -Math.PI / 2 + ((k + (row % 2) * 0.5) / 9) * Math.PI;
        g.fillRect(tx + Math.sin(th) * hw, y + 1, 0.8, 5.5);
      }
    }
    // Manchas de chuva escorrendo e sal.
    for (let i = 0; i < 46; i++) {
      const u = rand(i + 1200) * 2 - 1;
      const y0 = tt + rand(i + 1210) * H * 0.7;
      const len = H * (0.05 + rand(i + 1220) * 0.35);
      const sgr = g.createLinearGradient(0, y0, 0, y0 + len);
      sgr.addColorStop(0, `rgba(20,18,16,${0.06 + rand(i + 1230) * 0.12})`);
      sgr.addColorStop(1, "rgba(20,18,16,0)");
      g.fillStyle = sgr;
      g.fillRect(tx + u * hwAt(y0) * 0.95, y0, 1 + rand(i + 1240) * 2.5, len);
    }
    // Sujeira e umidade perto da base.
    const dirt = g.createLinearGradient(0, pTop - H * 0.2, 0, pTop);
    dirt.addColorStop(0, "rgba(10,12,10,0)");
    dirt.addColorStop(1, "rgba(10,12,10,0.5)");
    g.fillStyle = dirt;
    g.fillRect(tx - bw, pTop - H * 0.2, bw * 2, H * 0.2);
    // Sombra debaixo da varanda.
    const ao = g.createLinearGradient(0, tt, 0, tt + h * 0.035);
    ao.addColorStop(0, "rgba(0,0,0,0.6)");
    ao.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = ao;
    g.fillRect(tx - bw, tt, bw * 2, h * 0.035);
    // Volume do cilindro: luz da lua vindo da direita, sombra profunda à esquerda.
    const cyl = g.createLinearGradient(tx - bw, 0, tx + bw, 0);
    cyl.addColorStop(0, "rgba(2,4,10,0.9)");
    cyl.addColorStop(0.3, "rgba(2,4,10,0.66)");
    cyl.addColorStop(0.6, "rgba(2,4,10,0.2)");
    cyl.addColorStop(0.75, "rgba(2,4,10,0.08)");
    cyl.addColorStop(0.9, "rgba(2,4,10,0.32)");
    cyl.addColorStop(1, "rgba(2,4,10,0.6)");
    g.fillStyle = cyl;
    g.fillRect(tx - bw, tt, bw * 2, H);
    // Noite: tudo puxa para a cor do céu.
    g.fillStyle = hsla(hue, 45, 12, 0.42);
    g.fillRect(tx - bw, tt, bw * 2, H);
    g.restore();
    // Brilho fino da lua na borda direita.
    g.strokeStyle = hsla(hue, 30, 80, 0.25);
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(tx + tw * 0.5, tt + 2);
    g.lineTo(tx + bw * 0.5, pTop);
    g.stroke();
    // Janelas (uma acesa) e a porta.
    const win = (u: number, side: number, lit: boolean) => {
      const y = tt + H * u;
      const x = tx + side * hwAt(y);
      const ww = 4.5 * (1 - Math.abs(side) * 0.45);
      g.fillStyle = "rgba(0,0,0,0.75)";
      g.fillRect(x - ww / 2 - 1, y - 1, ww + 2, 11);
      g.fillStyle = lit ? hsla(hue, 35, 72, 1) : hsla(hue, 30, 8, 1);
      g.fillRect(x - ww / 2, y, ww, 9);
      if (lit) {
        g.fillStyle = "rgba(0,0,0,0.5)";
        g.fillRect(x - 0.4, y, 0.8, 9);
      }
      g.fillStyle = hsla(hue, 10, 55, 0.4);
      g.fillRect(x - ww / 2 - 1, y + 10, ww + 2, 1.2);
    };
    win(0.4, 0.35, true);
    win(0.12, -0.2, false);
    win(0.8, 0.1, false);
    const dw = bw * 0.36;
    const dx = tx + bw * 0.1;
    g.fillStyle = "rgba(0,0,0,0.85)";
    g.beginPath();
    g.moveTo(dx - dw / 2, pTop);
    g.lineTo(dx - dw / 2, pTop - h * 0.03);
    g.arc(dx, pTop - h * 0.03, dw / 2, Math.PI, 0);
    g.lineTo(dx + dw / 2, pTop);
    g.fill();
    g.fillStyle = hsla(hue, 30, 40, 0.25);
    g.fillRect(dx - dw / 2 + 2, pTop - h * 0.03, dw - 4, h * 0.03);

    // --- Varanda (laje com mãos-francesas) ---
    const sw = tw + w * 0.026;
    g.fillStyle = "rgba(0,0,0,0.55)";
    for (let k = -5; k <= 5; k++) {
      const x = tx + (k / 5.5) * tw;
      g.beginPath();
      g.moveTo(x - 2.5, tt + 3);
      g.lineTo(x + 2.5, tt + 3);
      g.lineTo(x + 1, tt + h * 0.014);
      g.lineTo(x - 1, tt + h * 0.014);
      g.fill();
    }
    const slab = g.createLinearGradient(tx - sw, 0, tx + sw, 0);
    slab.addColorStop(0, hsla(hue, 12, 6, 1));
    slab.addColorStop(0.65, hsla(hue, 12, 26, 1));
    slab.addColorStop(0.85, hsla(hue, 12, 30, 1));
    slab.addColorStop(1, hsla(hue, 12, 10, 1));
    g.fillStyle = slab;
    g.fillRect(tx - sw, tt - h * 0.006, sw * 2, h * 0.01);
    g.fillStyle = "rgba(0,0,0,0.5)";
    g.fillRect(tx - sw, tt + h * 0.004 - 1, sw * 2, 1.5);
    // Parede baixa da lanterna (metal).
    const lw = gw * 1.1;
    const mg = g.createLinearGradient(tx - lw, 0, tx + lw, 0);
    mg.addColorStop(0, hsla(hue, 14, 5, 1));
    mg.addColorStop(0.7, hsla(hue, 14, 22, 1));
    mg.addColorStop(1, hsla(hue, 14, 8, 1));
    g.fillStyle = mg;
    g.fillRect(tx - lw, gBot, lw * 2, tt - h * 0.006 - gBot);
    // Cornija e cúpula de cobre escurecido.
    g.fillStyle = hsla(hue, 14, 14, 1);
    g.fillRect(tx - gw * 1.22, gTop - h * 0.005, gw * 2.44, h * 0.006);
    g.fillStyle = hsla(hue, 20, 45, 0.4);
    g.fillRect(tx - gw * 1.22, gTop - h * 0.005, gw * 2.44, 1);
    const dome = g.createLinearGradient(tx - gw * 1.1, 0, tx + gw * 1.1, 0);
    dome.addColorStop(0, hsla(hue + 20, 18, 5, 1));
    dome.addColorStop(0.55, hsla(hue + 20, 22, 18, 1));
    dome.addColorStop(0.72, hsla(hue + 20, 25, 34, 1));
    dome.addColorStop(0.85, hsla(hue + 20, 22, 16, 1));
    dome.addColorStop(1, hsla(hue + 20, 18, 6, 1));
    g.fillStyle = dome;
    g.beginPath();
    g.ellipse(tx, gTop - h * 0.005, gw * 1.12, h * 0.026, 0, Math.PI, TAU);
    g.fill();
    // Nervuras da cúpula.
    g.strokeStyle = "rgba(0,0,0,0.35)";
    g.lineWidth = 0.8;
    for (const k of [0.35, 0.7]) {
      for (const side of [-1, 1]) {
        g.beginPath();
        g.ellipse(tx, gTop - h * 0.005, gw * 1.12 * k, h * 0.026, 0, side < 0 ? Math.PI : Math.PI * 1.5, side < 0 ? Math.PI * 1.5 : TAU);
        g.stroke();
      }
    }
    // Bola do respiro e para-raios.
    const by = gTop - h * 0.005 - h * 0.027;
    const bg2 = g.createRadialGradient(tx + 1.5, by - 1.5, 0, tx, by, w * 0.011);
    bg2.addColorStop(0, hsla(hue + 20, 25, 45, 1));
    bg2.addColorStop(1, hsla(hue + 20, 18, 6, 1));
    g.fillStyle = bg2;
    g.beginPath();
    g.arc(tx, by, w * 0.011, 0, TAU);
    g.fill();
    g.strokeStyle = hsla(hue, 15, 30, 1);
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(tx, by - w * 0.01);
    g.lineTo(tx, by - h * 0.022);
    g.stroke();
  });
}

/** Rochas grandes em primeiro plano (embaixo, nos cantos). */
function lhFore(w: number, h: number, hue: number, dpr: number) {
  return cached(`lhfore${hk(hue)}`, w, h * (1 - FORE), dpr, (g) => {
    g.translate(0, -h * FORE);
    const stones: [number, number, number][] = [
      [w * 0.3, h * 1.03, w * 0.12], [w * 0.04, h * 1.0, w * 0.17], [w * 0.18, h * 1.02, w * 0.12],
      [w * 1.02, h * 0.985, w * 0.12], [w * 0.86, h * 1.03, w * 0.12],
    ];
    stones.forEach(([sx, sy, r], i) => {
      const verts: [number, number][] = [];
      for (let j = 0; j < 14; j++) {
        const a = (j / 14) * TAU;
        const rr = r * (0.8 + 0.3 * rand(i * 31 + j + 4000));
        verts.push([sx + Math.cos(a) * rr * 1.1, sy + Math.sin(a) * rr * 0.62]);
      }
      const path = () => {
        g.beginPath();
        verts.forEach(([x, y]) => g.lineTo(x, y));
        g.closePath();
      };
      paintRock(g, path, [sx - r * 1.3, sy - r * 0.7, sx + r * 1.3, sy + r * 0.7], hue, 4100 + i * 97, 26, r * 0.15, r * 0.4, 0.85);
      // Água escorrendo deixa a pedra brilhante no topo.
      g.save();
      path();
      g.clip();
      const sh = g.createLinearGradient(sx + r * 0.5, sy - r * 0.6, sx - r * 0.4, sy + r * 0.2);
      sh.addColorStop(0, hsla(hue, 30, 60, 0.16));
      sh.addColorStop(0.4, hsla(hue, 30, 40, 0.04));
      sh.addColorStop(1, "rgba(0,0,0,0.35)");
      g.fillStyle = sh;
      g.fillRect(sx - r * 1.3, sy - r, r * 2.6, r * 2);
      g.restore();
    });
  });
}

/** Céu de estrelas (fixo). */
function lhStars(w: number, H: number) {
  return cached("lhstars", w, H, 1, (g) => {
    for (let i = 0; i < 260; i++) {
      const x = rand(i + 5000) * w;
      const y = Math.pow(rand(i + 5100), 1.3) * H;
      const b = rand(i + 5200);
      g.fillStyle = `rgba(225,235,255,${(0.15 + 0.7 * b * b) * (1 - (y / H) * 0.7)})`;
      const s = b > 0.92 ? 1.8 : b > 0.6 ? 1.2 : 0.8;
      g.fillRect(x, y, s, s);
    }
  });
}

/** Lua com mares (manchas) e borda macia. */
function lhMoon(hue: number) {
  return cached(`lhmoon${hk(hue)}`, 64, 64, 2, (g) => {
    const mg = g.createRadialGradient(28, 26, 2, 32, 32, 30);
    mg.addColorStop(0, hsla(hue, 25, 96, 1));
    mg.addColorStop(0.85, hsla(hue, 20, 84, 1));
    mg.addColorStop(1, hsla(hue, 20, 70, 1));
    g.fillStyle = mg;
    g.beginPath();
    g.arc(32, 32, 30, 0, TAU);
    g.fill();
    g.save();
    g.clip();
    for (const [x, y, r, a] of [[22, 24, 9, 0.18], [38, 20, 6, 0.14], [36, 38, 10, 0.16], [20, 42, 5, 0.12], [44, 30, 4, 0.1]]) {
      const c = g.createRadialGradient(x, y, 0, x, y, r);
      c.addColorStop(0, hsla(hue + 10, 20, 40, a));
      c.addColorStop(1, hsla(hue + 10, 20, 40, 0));
      g.fillStyle = c;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    g.restore();
  });
}

/** Faixas de nuvem (emendam nas laterais para rolar sem costura). */
function lhClouds(w: number, h: number, hue: number, seed: number, n: number) {
  const W = Math.round(w * 1.6);
  const H = Math.round(h * 0.5);
  return cached(`lhcl${seed}|${hk(hue)}`, W, H, 0.5, (g) => {
    for (let i = 0; i < n; i++) {
      const x = rand(seed + i * 5) * W;
      const y = H * (0.12 + 0.8 * rand(seed + i * 5 + 1));
      const rx = 40 + rand(seed + i * 5 + 2) * 130;
      const ry = 7 + rand(seed + i * 5 + 3) * 16;
      for (const dx of [-W, 0, W]) {
        for (const [ox, oy, l, a] of [[0, 0, 7, 0.5], [rx * 0.15, -ry * 0.45, 30, 0.1]] as const) {
          g.save();
          g.translate(x + dx + ox, y + oy);
          g.scale(rx / ry, 1);
          const c = g.createRadialGradient(0, 0, 0, 0, 0, ry);
          c.addColorStop(0, hsla(hue + 8, 30, l, a));
          c.addColorStop(0.6, hsla(hue + 8, 30, l, a * 0.45));
          c.addColorStop(1, hsla(hue + 8, 30, l, 0));
          g.fillStyle = c;
          g.fillRect(-ry, -ry, ry * 2, ry * 2);
          g.restore();
        }
      }
    }
  });
}

/** Névoa macia (para o horizonte e para o facho "pegar" no ar). */
function lhMist(w: number, h: number, hue: number, seed: number) {
  const W = Math.round(w * 1.5);
  const H = Math.round(h * 0.25);
  return cached(`lhmist${seed}|${hk(hue)}`, W, H, 0.5, (g) => {
    for (let i = 0; i < 55; i++) {
      const x = rand(seed + i * 3) * W;
      const y = H * (0.2 + 0.6 * rand(seed + i * 3 + 1));
      const rx = 30 + rand(seed + i * 3 + 2) * 90;
      const ry = 6 + rand(seed + i * 7) * 18;
      for (const dx of [-W, 0, W]) {
        g.save();
        g.translate(x + dx, y);
        g.scale(rx / ry, 1);
        const c = g.createRadialGradient(0, 0, 0, 0, 0, ry);
        c.addColorStop(0, hsla(hue, 25, 70, 0.35));
        c.addColorStop(1, hsla(hue, 25, 70, 0));
        g.fillStyle = c;
        g.fillRect(-ry, -ry, ry * 2, ry * 2);
        g.restore();
      }
    }
  });
}

/** Costa distante no horizonte. */
function lhFar(w: number, h: number, hue: number, dpr: number) {
  return cached(`lhfar${hk(hue)}`, w, h * 0.05, dpr, (g) => {
    const H = h * 0.05;
    g.fillStyle = hsla(hue, 30, 9, 1);
    g.beginPath();
    g.moveTo(w * 0.5, H);
    for (let x = w * 0.5; x <= w + 4; x += 4) {
      const u = (x - w * 0.5) / (w * 0.5);
      g.lineTo(x, H - Math.sin(u * Math.PI * 0.9 + 0.2) * H * 0.55 - Math.sin(u * 17) * H * 0.04 - (rand(Math.floor(x / 4) + 77) - 0.5) * 1.2);
    }
    g.lineTo(w + 4, H);
    g.closePath();
    g.fill();
  });
}

/**
 * Facho de luz pronto (feito uma vez por cor): cone deitado, estreito na lente e largo na
 * ponta, com núcleo, corpo, halo e o ar úmido (névoa) já "assados" dentro. Por quadro ele só
 * é esticado/espelhado com drawImage, sem montar degradês grandes.
 */
function lhBeamSprite(hue: number) {
  const SW = 256;
  const SH = 64;
  return cached(`lhbeam${hk(hue)}`, SW, SH, 1, (g) => {
    const img = g.createImageData(SW, SH);
    const along = (u: number) =>
      u < 0.25 ? lerp(1, 0.65, u / 0.25) : u < 0.6 ? lerp(0.65, 0.25, (u - 0.25) / 0.35) : lerp(0.25, 0, (u - 0.6) / 0.4);
    for (let y = 0; y < SH; y++) {
      const v = Math.abs((y + 0.5 - SH / 2) / (SH / 2));
      for (let x = 0; x < SW; x++) {
        const u = (x + 0.5) / SW;
        const wH = 0.15 + 0.85 * u; // meia largura do halo (1 = borda da imagem)
        const rH = v / wH;
        const rB = rH * 1.9;
        const rC = rH * (1.9 / 0.35);
        const sH = rH < 1 ? (1 - rH * rH) ** 2 : 0;
        const sB = clamp01((1 - rB) / 0.35);
        const sC = clamp01((1 - rC) / 0.5);
        const n = 0.5 + 0.28 * Math.sin(u * 23 + Math.sin(v * 3 + u * 5) * 2) + 0.22 * Math.sin(u * 53 + v * 6 + 1.3)
          + 0.18 * Math.sin(u * 11 - v * 9 + 2.1);
        const mist = clamp01(n) ** 1.6;
        const I = (along(u) * (0.55 * sH + sB * sB + 0.8 * sC + 1.0 * sH * mist)) / 2.2;
        const o = (y * SW + x) * 4;
        img.data[o] = img.data[o + 1] = img.data[o + 2] = 255;
        img.data[o + 3] = Math.round(clamp01(I) * 255);
      }
    }
    g.putImageData(img, 0, 0);
    g.globalCompositeOperation = "source-in";
    g.fillStyle = hsla(hue, 40, 86, 1);
    g.fillRect(0, 0, SW, SH);
  });
}

/**
 * Cenário inteiro "assado" numa imagem só: céu, lua, nuvens, costa distante, mar, névoa,
 * ponta de pedra com o farol, pedras da frente e as faixas escuras do texto.
 * Existem duas versões por cor: noite (dawn = 0) e aurora (dawn = 1); por quadro a aurora
 * é misturada por cima conforme a sessão avança. A aurora só cobre a parte de cima (o
 * resto é igual nas duas), então custa menos.
 */
const LH_DAWN_H = 0.74;
const lhBg = new Map<string, { c: HTMLCanvasElement; done: number }>();
const LH_BG_STAGES = 4;
/**
 * Devolve o cenário pronto. Ele é pintado em 4 etapas; `budget` limita quantas etapas
 * fazer agora (a preparação de uma cor nova faz uma por quadro). Sem limite, completa tudo.
 */
function lhBackdrop(w: number, h: number, hue: number, dawn: 0 | 1, ds: number, budget = Infinity) {
  const key = `${dawn}|${hk(hue)}|${Math.round(w)}x${Math.round(h)}@${ds}`;
  let e = lhBg.get(key);
  if (!e) {
    // No máximo 2 cores × (noite + aurora) guardadas.
    if (lhBg.size >= 4) lhBg.delete(lhBg.keys().next().value as string);
    const c = document.createElement("canvas");
    c.width = Math.ceil(w * ds);
    c.height = Math.ceil((dawn ? h * LH_DAWN_H : h) * ds);
    e = { c, done: 0 };
    lhBg.set(key, e);
  }
  if (e.done < LH_BG_STAGES) {
    const g = e.c.getContext("2d")!;
    const stages = lhBgStages(g, w, h, hue, dawn, Math.min(1.5, ds));
    while (e.done < LH_BG_STAGES && budget-- > 0) {
      g.setTransform(ds, 0, 0, ds, 0, 0);
      g.globalAlpha = 1;
      g.globalCompositeOperation = "source-over";
      stages[e.done++]();
    }
  }
  return e.c;
}

/** As 4 etapas de pintura do cenário (céu / nuvens e costa / mar / pedra, farol e faixas). */
function lhBgStages(g: CanvasRenderingContext2D, w: number, h: number, hue: number, dawn: 0 | 1, cs: number) {
  const G = lhGeo(w, h);
  const { hz, tx, wl } = G;
  const c = dawn;
  const mx = w * 0.79;
  const my = h * 0.17;
  const seaH = h - hz;
  const mW = Math.round(w * 1.5);
  return [() => {
    // Céu.
    const sg = g.createLinearGradient(0, 0, 0, hz);
    sg.addColorStop(0, hsla(hue + 15, 45, 4 + 2 * c, 1));
    sg.addColorStop(0.45, hsla(hue + 5, 42, 9 + 5 * c, 1));
    sg.addColorStop(0.85, hsla(hue - 5, 40, 16 + 10 * c, 1));
    sg.addColorStop(1, hsla(hue - 15, 42, 23 + 14 * c, 1));
    g.fillStyle = sg;
    g.fillRect(0, 0, w, hz + 2);
    g.globalAlpha = 0.14 + 0.5 * c;
    g.drawImage(glowSprite(hue - 30, 55, 65), w * 0.72 - w * 0.9, hz - h * 0.3, w * 1.8, h * 0.6);
    g.globalAlpha = 0.95 - 0.6 * c;
    g.drawImage(lhStars(w, Math.round(hz)), 0, 0);
    g.globalAlpha = 1;
    // Lua com halo.
    g.globalCompositeOperation = "lighter";
    light(g, glowSprite(hue, 70, 35), mx, my, w * 0.3, 0.16);
    light(g, glowSprite(hue, 80, 30), mx, my, w * 0.09, 0.3);
    g.globalCompositeOperation = "source-over";
    const mr = w * 0.032;
    g.drawImage(lhMoon(hue), mx - mr, my - mr, mr * 2, mr * 2);
  }, () => {
    // Nuvens (paradas: o movimento fica com o facho, o mar e a espuma).
    const cW = Math.round(w * 1.6);
    for (const [seed, n, ox, y0, al] of [[100, 46, -0.25, -h * 0.06, 0.9], [200, 34, -0.6, h * 0.12, 0.8]] as const) {
      g.globalAlpha = al * (1 - 0.25 * c);
      g.drawImage(lhClouds(w, h, hue, seed, n), ox * w, y0, cW, h * 0.5);
    }
    g.globalAlpha = 1;
    // Costa distante.
    const farH = h * 0.05;
    g.drawImage(lhFar(w, h, hue, cs), 0, hz - farH + 1, w, farH);
  }, () => {
    // Mar (abaixo de ~74% da altura fica igual nas duas versões, para a mistura não marcar).
    const sea = g.createLinearGradient(0, hz, 0, h);
    sea.addColorStop(0, hsla(hue - 10, 32, 20 + 10 * c, 1));
    sea.addColorStop(0.05, hsla(hue, 40, 11 + 5 * c, 1));
    sea.addColorStop(0.2, hsla(hue + 3, 43, 8 + 2 * c, 1));
    sea.addColorStop(0.36, hsla(hue + 5, 45, 6.5, 1));
    sea.addColorStop(1, hsla(hue + 10, 50, 2.5, 1));
    g.fillStyle = sea;
    g.fillRect(0, hz, w, seaH);
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = 0.16;
    g.drawImage(glowSprite(hue, 72, 30), mx - w * 0.1, hz - seaH * 0.05, w * 0.2, seaH * 0.8);
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
    // Cristas das ondas em perspectiva (tracejadas).
    g.strokeStyle = hsla(hue + 10, 50, 2, 0.45);
    for (let i = 0; i < 20; i++) {
      const z = (i + 0.5) / 20;
      const y = hz + seaH * Math.pow(z, 1.8);
      const amp = (0.4 + z * 5) * 0.85;
      const fr = TAU / (28 + z * 170);
      g.lineWidth = 0.6 + z * 2.6;
      g.setLineDash([20 + z * 120, 6 + z * 50]);
      g.lineDashOffset = rand(i + 880) * 300;
      g.beginPath();
      for (let x = -12; x <= w + 12; x += 12) {
        g.lineTo(x, y + Math.sin(x * fr + i * 1.9) * amp + Math.sin(x * fr * 2.3 + i) * amp * 0.4);
      }
      g.stroke();
    }
    g.setLineDash([]);
    // Brilhos fracos espalhados pelo mar todo.
    g.globalCompositeOperation = "lighter";
    g.fillStyle = hsla(hue - 5, 35, 82, 1);
    for (let i = 0; i < 260; i++) {
      const z = rand(i + 7000) ** 1.3;
      const y = hz + seaH * Math.pow(z, 1.8);
      if (y > h * 0.9) continue;
      const len = 2 + z * z * 34 * (0.5 + rand(i + 7001));
      g.globalAlpha = (0.03 + 0.05 * rand(i + 7002)) * (1 - 0.6 * clamp01(1 - Math.abs(y - h * 0.84) / (h * 0.08)));
      g.fillRect(rand(i + 7003) * w - len / 2, y, len, 0.6 + z * 1.6);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
    // Névoa sobre o horizonte.
    g.globalAlpha = 0.4 * (1 - 0.45 * c);
    g.drawImage(lhMist(w, h, hue, 700), -w * 0.3, hz - h * 0.12, mW, h * 0.2);
    g.globalAlpha = 1;
  }, () => {
    // Ponta de pedra com o farol e as pedras da frente.
    g.drawImage(lhLand(w, h, hue, cs), 0, h * LAND[0], w, h * (LAND[1] - LAND[0]));
    if (!dawn) g.drawImage(lhFore(w, h, hue, cs), 0, h * FORE, w, h * (1 - FORE));
    // Névoa rente à água (termina antes de 74% para não marcar a mistura).
    g.globalAlpha = 0.18 * (1 - 0.5 * c);
    g.drawImage(lhMist(w, h, hue, 700), -w * 0.1, wl - h * 0.07, mW, h * 0.1);
    g.globalAlpha = 1;
    // Reflexo da lanterna na água, por baixo da pedra (bem suave).
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = 0.07;
    g.drawImage(glowSprite(hue, 75, 35), tx - w * 0.05, wl, w * 0.1, h * 0.2);
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
    // Faixas escuras para o texto (topo e 78–90%).
    const top = g.createLinearGradient(0, 0, 0, h * 0.14);
    top.addColorStop(0, "rgba(0,0,0,0.35)");
    top.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = top;
    g.fillRect(0, 0, w, h * 0.14);
    const band = g.createLinearGradient(0, h * 0.73, 0, h * 0.94);
    band.addColorStop(0, "rgba(0,0,0,0)");
    band.addColorStop(0.4, "rgba(0,0,0,0.22)");
    band.addColorStop(0.7, "rgba(0,0,0,0.22)");
    band.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = band;
    g.fillRect(0, h * 0.73, w, h * 0.21);
  }];
}

/**
 * Uma cor nova (troca de cor) é preparada aos poucos: uma camada por quadro, para não
 * travar o celular. Enquanto isso o quadro usa a última cor já pronta (na troca de cor as
 * duas aparecem misturadas, então quase não se nota).
 */
const lhReady = new Set<string>();
const lhStep = new Map<string, number>();
let lhLastHue: number | null = null;
function lhPrepare(w: number, h: number, hue: number, cs: number, ds: number) {
  const key = `${hk(hue)}|${Math.round(w)}x${Math.round(h)}@${ds}`;
  if (lhReady.has(key)) return true;
  // Cada etapa devolve as imagens que pintou; copiá-las para uma telinha de 1 px obriga o
  // navegador a pintar AGORA (ele adia o trabalho até a imagem ser usada, o que jogaria
  // tudo no primeiro quadro da cor nova).
  const steps: (() => HTMLCanvasElement[])[] = [
    () => [lhStars(w, Math.round(lhGeo(w, h).hz)), lhMoon(hue), lhFar(w, h, hue, cs)],
    () => [lhClouds(w, h, hue, 100, 46)],
    () => [lhClouds(w, h, hue, 200, 34), lhMist(w, h, hue, 700)],
    () => [lhLand(w, h, hue, cs)],
    () => [lhFore(w, h, hue, cs), lhBeamSprite(hue)],
  ];
  for (let k = 0; k < LH_BG_STAGES; k++) steps.push(() => [lhBackdrop(w, h, hue, 0, ds, 1)]);
  for (let k = 0; k < LH_BG_STAGES; k++) steps.push(() => [lhBackdrop(w, h, hue, 1, ds, 1)]);
  const i = lhStep.get(key) ?? 0;
  const pin = scratch("lhpin", 1, 1).getContext("2d")!;
  for (const c of steps[i]()) pin.drawImage(c, 0, 0, 1, 1);
  if (i + 1 < steps.length) {
    lhStep.set(key, i + 1);
    return false;
  }
  lhStep.delete(key);
  if (lhReady.size > 8) lhReady.clear();
  lhReady.add(key);
  return true;
}

export function lighthouse(f: Frame) {
  const { ctx, w, h, t, breath, progress } = f;
  ctx.save();
  // Camadas intermediárias no máximo em 1,5x. Só os dois cenários prontos (noite/aurora)
  // ficam na densidade real da tela (até 2x): esticar 1,5x→2x a cada quadro custa ~4–5 ms,
  // copiar 1:1 custa ~0,3 ms.
  const ds = dprOf(ctx);
  const cs = Math.min(1.5, ds);
  let hue = f.hue;
  if (!lhPrepare(w, h, hue, cs, ds)) {
    if (lhLastHue !== null) hue = lhLastHue;
    else while (!lhPrepare(w, h, hue, cs, ds));
  }
  lhLastHue = hue;
  const G = lhGeo(w, h);
  const { hz, tx, ly, gw, gTop, gBot, tt, wl, x1 } = G;
  const clear = ease(clamp01(progress * 1.1));
  const energy = (0.45 + 0.55 * breath) * (1 - 0.5 * clear); // mar bravo → calmo
  const mx = w * 0.79;
  const spray = glowSprite(hue, 92, 12);
  const seaH = h - hz;
  const textMask = (y: number) => 1 - 0.6 * clamp01(1 - Math.abs(y - h * 0.84) / (h * 0.08));

  // 1) Cenário pronto: noite e, por cima, a aurora que chega com a sessão (cópias 1:1).
  ctx.globalCompositeOperation = "source-over";
  ctx.drawImage(lhBackdrop(w, h, hue, 0, ds), 0, 0, w, h);
  if (clear > 0.004) {
    ctx.globalAlpha = clear;
    ctx.drawImage(lhBackdrop(w, h, hue, 1, ds), 0, 0, w, h * LH_DAWN_H);
    ctx.globalAlpha = 1;
  }

  // 2) Vida pequena: farolzinho distante piscando e luzes de barco.
  ctx.globalCompositeOperation = "lighter";
  const farH = h * 0.05;
  const blink = Math.pow(Math.max(0, Math.sin(t * 1.3)), 8);
  light(ctx, glowSprite(hue - 10, 75, 40), w * 0.83, hz - farH * 0.55, 3 + 9 * blink, 0.2 + 0.7 * blink);
  for (const [bx, ph] of [[0.12, 0], [0.58, 2.1]]) {
    const x = w * bx + Math.sin(t * 0.05 + ph) * 6;
    const y = hz + 2 + Math.sin(t * 1.1 + ph) * 0.6;
    light(ctx, glowSprite(30, 80, 70), x, y, 3.2, 0.8);
    light(ctx, glowSprite(30, 70, 60), x, y + 5, 2.4, 0.25);
  }

  // 3) Facho: dois lados da lente girando sempre no mesmo ritmo (firmeza).
  const spin = (t * TAU) / 13 + 0.9;
  const beams = [0, 1].map((k) => {
    const a = spin + k * Math.PI;
    const s = Math.sin(a);
    const c = Math.cos(a);
    const reach = w * (0.75 + 0.75 * breath) * (0.9 + 0.25 * clear);
    return { s, c, dir: s >= 0 ? 1 : -1, L: reach * (0.28 + 0.72 * Math.abs(s)), toward: Math.max(0, c) };
  });

  // 4) Brilho vivo na água: só onde há luz (coluna da lua, da lanterna e sob o facho).
  ctx.fillStyle = hsla(hue - 5, 35, 82, 1);
  const lamp = 0.35 + 0.5 * breath;
  const shimmer = 0.6 + 0.4 * energy;
  for (let i = 0; i < 30; i++) {
    const z = (i + 0.5) / 30;
    const y0 = hz + seaH * Math.pow(z, 1.8);
    if (y0 > h * 0.9) break;
    const sp = 5 + z * 75;
    const mask = textMask(y0) * shimmer;
    const th = 0.6 + z * 1.6;
    // Coluna da lua.
    for (let j = 0; j < 5; j++) {
      const r0 = rand(i * 7 + j + 500);
      const x = mx + (r0 - 0.5) * sp * 2.6 + Math.sin(t * (0.3 + r0 * 0.4) + i + j) * sp * 0.35;
      const dm = (x - mx) / sp;
      const a = 0.9 * Math.exp(-dm * dm) * (0.5 + 0.5 * Math.sin(t * (1.3 + r0 * 2) + i * 1.3 + j * 2.1)) * mask;
      if (a < 0.02) continue;
      const len = 2 + z * z * 34 * (0.5 + rand(i * 7 + j + 502));
      ctx.globalAlpha = Math.min(1, a);
      ctx.fillRect(x - len / 2, y0 + Math.sin(x * 0.05 + t * 1.2 + i) * z * 3, len, th);
    }
    // Coluna da lanterna (só abaixo da pedra).
    if (y0 > wl) {
      for (let j = 0; j < 3; j++) {
        const r0 = rand(i * 5 + j + 900);
        const x = tx + (r0 - 0.5) * sp * 1.4 + Math.sin(t * 0.4 + i + j * 2) * sp * 0.2;
        const dl = (x - tx) / (sp * 0.5);
        const a = Math.exp(-dl * dl) * lamp * 0.7 * (0.5 + 0.5 * Math.sin(t * (1.1 + r0 * 2) + i * 2.3 + j)) * mask;
        if (a < 0.02) continue;
        const len = 2 + z * z * 30 * (0.5 + r0);
        ctx.globalAlpha = Math.min(1, a);
        ctx.fillRect(x - len / 2, y0, len, th);
      }
    }
  }
  // Luz do facho rebatendo no mar, perto do horizonte.
  for (const b of beams) {
    const bx = tx + b.dir * b.L * 0.7;
    const sp = b.L * 0.35 + 10;
    for (let j = 0; j < 8; j++) {
      const r0 = rand(j + 950 + (b.dir > 0 ? 0 : 20));
      const z = 0.04 + r0 * 0.3;
      const y = hz + seaH * Math.pow(z, 1.8);
      const x = bx + (rand(j + 970) - 0.5) * sp * 2;
      const db = (x - bx) / sp;
      const a = Math.exp(-db * db) * 0.3 * Math.abs(b.s) * (0.5 + 0.5 * breath) * (0.5 + 0.5 * Math.sin(t * 1.7 + j * 2.3)) * shimmer;
      if (a < 0.02 || (x < x1 + 6 && y > hz + h * 0.04)) continue;
      ctx.globalAlpha = Math.min(1, a);
      ctx.fillRect(x - 4 - z * 8, y, 8 + z * 16, 0.6 + z * 1.6);
    }
  }
  ctx.globalAlpha = 1;

  // 5) Os fachos (imagem pronta esticada e espelhada; luz somada).
  const beamImg = lhBeamSprite(hue);
  for (const b of beams) {
    const hwE = Math.min(h * 0.085, h * (0.03 + 0.022 * breath) * (1 + 1.3 * b.toward) * (0.55 + 0.45 * Math.abs(b.s)));
    const A = (0.2 + 0.2 * breath) * (0.6 + 0.4 * Math.abs(b.s)) * (b.c < 0 ? 0.7 : 1);
    const half = hwE * 1.9;
    ctx.save();
    ctx.translate(tx, ly);
    ctx.transform(b.dir, (h * 0.012 * b.toward) / b.L, 0, 1, 0, 0);
    ctx.globalAlpha = Math.min(1, A * 2.5);
    ctx.drawImage(beamImg, 0, -half, b.L, half * 2);
    ctx.restore();
  }

  // 6) Lanterna: vidro aceso, lente de Fresnel girando, caixilhos e a grade da varanda.
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  const front = beams[0].c > beams[1].c ? beams[0] : beams[1];
  const lensX = tx + front.s * gw * 0.75;
  const gl = ctx.createRadialGradient(lensX, ly, 0, tx, ly, gw * 1.3);
  gl.addColorStop(0, hsla(hue, 30, 97, 1));
  gl.addColorStop(0.35, hsla(hue, 40, 72 + 18 * breath, 1));
  gl.addColorStop(1, hsla(hue, 45, 30 + 18 * breath, 1));
  ctx.fillStyle = gl;
  ctx.fillRect(tx - gw, gTop, gw * 2, gBot - gTop);
  ctx.fillStyle = "rgba(255,255,255,0.25)";
  for (let k = 1; k < 7; k++) ctx.fillRect(lensX - gw * 0.5, gTop + ((gBot - gTop) * k) / 7, gw, 0.8);
  ctx.globalCompositeOperation = "lighter";
  light(ctx, glowSprite(hue, 92, 25), lensX, ly, gw * (0.9 + 0.6 * front.toward), 0.6 + 0.4 * breath);
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = hsla(hue, 20, 7, 0.95);
  for (let k = 0; k <= 6; k++) {
    const x = tx + Math.sin(-Math.PI / 2 + (k / 6) * Math.PI) * gw;
    ctx.fillRect(x - 1.1, gTop, 2.2, gBot - gTop);
  }
  ctx.fillRect(tx - gw, (gTop + gBot) / 2 - 0.6, gw * 2, 1.2);
  // Grade da varanda (na frente do vidro), num caminho só.
  const rw = G.tw + w * 0.022;
  const rTop = tt - h * 0.028;
  ctx.strokeStyle = hsla(hue, 15, 6, 1);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(tx - rw, rTop);
  ctx.lineTo(tx + rw, rTop);
  ctx.moveTo(tx - rw, rTop + h * 0.011);
  ctx.lineTo(tx + rw, rTop + h * 0.011);
  for (let k = 0; k <= 14; k++) {
    const x = tx + Math.sin(-Math.PI / 2 + (k / 14) * Math.PI) * rw;
    ctx.moveTo(x, rTop);
    ctx.lineTo(x, tt - h * 0.006);
  }
  ctx.stroke();
  ctx.fillStyle = hsla(hue, 40, 80, 0.25 + 0.25 * breath);
  ctx.fillRect(tx - rw * 0.7, rTop - 1, rw * 1.4, 0.8);
  // Halo da lanterna e clarão quando o facho olha para nós.
  ctx.globalCompositeOperation = "lighter";
  light(ctx, glowSprite(hue, 80, 40), tx, ly, gw * (3.5 + 2.5 * breath), 0.35 + 0.35 * breath);
  light(ctx, glowSprite(hue, 70, 45), tx, ly, w * (0.18 + 0.08 * breath), 0.12 + 0.1 * breath);
  for (const b of beams) {
    const g6 = Math.pow(b.toward, 6);
    if (g6 < 0.01) continue;
    light(ctx, glowSprite(hue, 88, 30), tx + b.s * gw * 0.5, ly, w * (0.07 + 0.2 * g6), g6 * (0.45 + 0.25 * breath));
    ctx.globalAlpha = g6 * 0.3;
    ctx.drawImage(glowSprite(hue, 85, 40), tx - w * 0.6, ly - 2, w * 1.2, 4);
    ctx.globalAlpha = 1;
  }

  // 7) Ondas quebrando na pedra: espuma que corre pela base e borrifos de vez em quando.
  ctx.globalCompositeOperation = "source-over";
  let i = 0;
  for (let x = 2; x <= x1 + 40; i++) {
    let sc = 0.6 + 0.7 * rand(i + 6050);
    let px = x;
    let py = wl + 1;
    // Depois da ponta, a espuma contorna os rochedos.
    if (x > x1) {
      const spots = [[x1 + 4, 1.3], [w * 0.69, 0.8], [w * 0.72, 1.1], [w * 0.775, 0.7]];
      const sp = spots[Math.min(3, Math.floor((x - x1) / 10))];
      px = sp[0];
      sc = sp[1];
      py = wl;
      x += 10;
    } else x += 9 + rand(i + 6060) * 16;
    const s = 0.5 + 0.5 * Math.sin(t * (0.75 + rand(i + 6000) * 0.25) - px * 0.013 + rand(i + 6001) * 1.5);
    const k = energy * s * s * sc;
    const rx = (14 + 16 * k) * sc;
    const ry = 1.5 + 4.5 * k;
    ctx.globalAlpha = Math.min(1, 0.1 + 0.55 * k);
    ctx.drawImage(spray, px - rx * 1.3, py - ry * 1.5, rx * 2.6, ry * 2.2);
  }
  ctx.globalAlpha = 0.12 + 0.18 * energy;
  ctx.drawImage(spray, -w * 0.05, wl - 1, x1 + w * 0.1, 6);
  // Borrifos: estouram de tempos em tempos (mais fortes com o mar bravo).
  const burst = (x0: number, y0: number, scale: number, period: number, off: number, seed: number) => {
    const u = (t + off) % period;
    if (u > 2.2) return;
    const fade = 1 - u / 2.2;
    const pow = energy * scale;
    ctx.globalAlpha = Math.min(1, 0.35 * fade * pow);
    const pr = (10 + u * 22) * scale;
    ctx.drawImage(spray, x0 - pr, y0 - pr * 0.9 - u * 10 * scale, pr * 2, pr * 1.4);
    ctx.globalAlpha = Math.min(1, fade * fade * 0.7 * pow);
    for (let n = 0; n < 14; n++) {
      const an = -Math.PI / 2 + (rand(seed + n) - 0.5) * 1.6;
      const v = (35 + rand(seed + n + 50) * 60) * scale * (0.6 + 0.6 * energy);
      const px = x0 + Math.cos(an) * v * u;
      const py = y0 + Math.sin(an) * v * u + 45 * scale * u * u;
      const r = (1.2 + rand(seed + n + 90) * 2.2 + u * 2) * scale;
      ctx.drawImage(spray, px - r, py - r, r * 2, r * 2);
    }
  };
  burst(x1, wl - 2, 0.8, 6.5, 0, 6100);
  burst(w * 0.72, wl - 4, 0.6, 7.3, 2.4, 6200);
  burst(w * 0.12, wl - 2, 0.6, 8.1, 4.1, 6300);
  // Pedras da frente: borrifo grande subindo por trás delas e uma onda passando no meio.
  burst(w * 0.36, h * 0.93, 1.3, 7.7, 1.2, 6400);
  burst(w * 0.84, h * 0.93, 1.2, 9.2, 5.3, 6500);
  ctx.globalCompositeOperation = "lighter";
  for (let n = 0; n < 5; n++) {
    const x = w * (0.44 + n * 0.08);
    const s = 0.5 + 0.5 * Math.sin(t * 0.9 + n * 1.3);
    ctx.globalAlpha = 0.04 + 0.1 * s * energy;
    ctx.drawImage(spray, x - 30, h * 0.965 - 4 * s, 60, 10);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.restore();
}
