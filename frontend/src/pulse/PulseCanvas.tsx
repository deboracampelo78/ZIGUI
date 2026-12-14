import { useEffect, useRef, useState } from "react";

import { hueBlend } from "../zigui";
import { postProcess } from "./draw/post";
import type { Visual } from "./visuals";

/**
 * Canvas 2D em tela cheia, atrás da interface. Nítido em telas de alta densidade
 * (limitado a 2x para não pesar). A cor muda sozinha ao longo do Pulso: na troca, a cena na
 * cor nova aparece suavemente por cima da cena na cor anterior (cada cena só usa as suas
 * camadas prontas, então a troca não pesa).
 */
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
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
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
