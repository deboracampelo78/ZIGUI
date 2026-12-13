import { useEffect, useRef, useState } from "react";

import { postProcess } from "./draw/post";
import type { Visual } from "./visuals";

/**
 * Canvas 2D em tela cheia, atrás da interface. Nítido em telas de alta densidade
 * (limitado a 2x para não pesar). Ao trocar de cor, a cor desliza suavemente até a nova.
 */
export default function PulseCanvas({ visual, t, total, breathAt, hue, running, label }: {
  visual: Visual;
  t: number;
  total: number;
  breathAt: (t: number) => number;
  hue: number;
  running: boolean;
  label: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const shownHue = useRef(hue);
  const [, redraw] = useState(0);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      setSize({ w: Math.round(entry.contentRect.width), h: Math.round(entry.contentRect.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Pausado, o tempo não anda; então anima a troca de cor por conta própria.
  useEffect(() => {
    if (running || Math.abs(shownHue.current - hue) < 0.5) return;
    const id = requestAnimationFrame(() => redraw((n) => n + 1));
    return () => cancelAnimationFrame(id);
  });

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
    // Desliza a cor pelo caminho mais curto do círculo de cores.
    const diff = ((hue - shownHue.current + 540) % 360) - 180;
    shownHue.current = Math.abs(diff) < 0.5 ? hue : shownHue.current + diff * 0.08;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    const frame = {
      ctx, w: size.w, h: size.h, t, total, progress: Math.min(1, t / total),
      breath: breathAt(t), breathAt, hue: shownHue.current,
    };
    visual.draw(frame);
    // Acabamento "de cinema" (bloom, profundidade de campo, granulação, vinheta).
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    postProcess(frame, c, visual.fx);
  });

  return (
    <div ref={wrap} className={`pulse__canvas${running ? "" : " is-paused"}`}>
      <canvas ref={canvas} style={{ width: size.w, height: size.h }} role="img" aria-label={label} />
    </div>
  );
}
