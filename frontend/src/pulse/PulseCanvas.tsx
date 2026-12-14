import { useEffect, useRef, useState } from "react";

import { hueBlend } from "../zigui";
import { postProcess } from "./draw/post";
import type { Visual } from "./visuals";

/**
 * Canvas 2D em tela cheia, atrás da interface. Nítido em telas de alta densidade
 * (até 1,5x; baixa sozinho se o aparelho engasgar). A cor muda sozinha ao longo do Pulso: na troca, a cena na
 * cor nova aparece suavemente por cima da cena na cor anterior (cada cena só usa as suas
 * camadas prontas, então a troca não pesa).
 */
/** Resolução máxima (pixels de tela por ponto CSS) e mínima aceitável. */
const MAX_SCALE = 1.5;
const MIN_SCALE = 0.75;

/**
 * Mede o intervalo entre quadros e ajusta a resolução: abaixo de ~45 quadros/s reduz um degrau;
 * folgado por um bom tempo, devolve um pouco de nitidez.
 */
function adapt(p: { last: number; avg: number; frames: number; cooldown: number }, scale: { current: number }, running: boolean) {
  const now = performance.now();
  const dt = now - p.last;
  p.last = now;
  if (!running || dt <= 0 || dt > 1000) return; // pausado ou aba em segundo plano
  p.avg += (dt - p.avg) * 0.1;
  p.frames++;
  if (p.frames < p.cooldown) return;
  const max = Math.min(window.devicePixelRatio || 1, MAX_SCALE);
  if (p.avg > 22 && scale.current > MIN_SCALE) {
    scale.current = Math.max(MIN_SCALE, scale.current * 0.8);
    p.cooldown = p.frames + 20;
  } else if (p.avg < 14 && scale.current < max && p.frames > 240) {
    scale.current = Math.min(max, scale.current * 1.1);
    p.cooldown = p.frames + 120;
  }
}

export default function PulseCanvas({ visual, t, total, breathAt, colors, running, label }: {
  visual: Visual;
  t: number;
  total: number;
  breathAt: (t: number) => number;
  colors: number[];
  running: boolean;
  label: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const buffer = useRef<HTMLCanvasElement | null>(null);
  // Qualidade adaptativa: se o aparelho engasgar, desenha com menos pixels (quase não se nota,
  // porque as cenas são suaves) até a animação ficar lisa.
  const scale = useRef(Math.min(window.devicePixelRatio || 1, MAX_SCALE));
  const perf = useRef({ last: 0, avg: 16, frames: 0, cooldown: 0 });
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      setSize({ w: Math.round(entry.contentRect.width), h: Math.round(entry.contentRect.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx || size.w === 0 || size.h === 0) return;
    adapt(perf.current, scale, running);
    const dpr = scale.current;
    const pw = Math.round(size.w * dpr);
    const ph = Math.round(size.h * dpr);
    if (c.width !== pw || c.height !== ph) {
      c.width = pw;
      c.height = ph;
    }
    const [fromHue, toHue, mix] = hueBlend(colors, t, total);
    const base = {
      w: size.w, h: size.h, t, total, progress: Math.min(1, t / total),
      breath: breathAt(t), breathAt,
    };
    const paint = (target: CanvasRenderingContext2D, hue: number) => {
      target.setTransform(dpr, 0, 0, dpr, 0, 0);
      target.globalAlpha = 1;
      target.globalCompositeOperation = "source-over";
      visual.draw({ ...base, ctx: target, hue });
      target.globalAlpha = 1;
      target.globalCompositeOperation = "source-over";
    };

    if (mix >= 1) {
      paint(ctx, toHue);
    } else {
      // Troca de cor: cena na cor anterior + cena na cor nova aparecendo por cima.
      paint(ctx, fromHue);
      const b = (buffer.current ??= document.createElement("canvas"));
      if (b.width !== pw || b.height !== ph) {
        b.width = pw;
        b.height = ph;
      }
      const bctx = b.getContext("2d");
      if (bctx) {
        paint(bctx, toHue);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = mix;
        ctx.drawImage(b, 0, 0);
        ctx.globalAlpha = 1;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    }
    // Acabamento "de cinema" (bloom, profundidade de campo, granulação, vinheta).
    postProcess({ ...base, ctx, hue: mix < 0.5 ? fromHue : toHue }, c, visual.fx);
  });

  return (
    <div ref={wrap} className={`pulse__canvas${running ? "" : " is-paused"}`}>
      <canvas ref={canvas} style={{ width: size.w, height: size.h }} role="img" aria-label={label} />
    </div>
  );
}
