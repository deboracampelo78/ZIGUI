import type React from "react";
import { useEffect, useRef } from "react";

import { VISUALS } from "../pulse/visuals";
import { savedScene, scenesOf, swatch, type StateConfig } from "../zigui";
import { tap } from "./ui";

/**
 * Janela "Escolha a cena": aparece ANTES de abrir um ZIGUI que tem mais de uma cena.
 * Cada opção mostra uma foto de verdade da cena (um quadro desenhado na hora).
 */
export default function ScenePicker({ config, onPick }: { config: StateConfig; onPick: (scene: string) => void }) {
  const scenes = scenesOf(config);
  const last = savedScene(config.id, scenes);
  return (
    <>
      <div className="share__head">
        <span
          className="share__dot"
          style={{ background: `linear-gradient(135deg, ${swatch(config.colors[0])}, ${swatch(config.colors[1] ?? config.colors[0])})` }}
        >
          <svg width="26" height="20" viewBox="0 0 26 20" aria-hidden="true">
            <path d={config.icon} fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <div>
          <h2 className="sheet__title">{config.label}</h2>
          <p className="small muted">Escolha a cena para respirar junto</p>
        </div>
      </div>
      <div className="picker">
        {scenes.map((id, i) => (
          <button
            key={id}
            className={`picker__item${id === last ? " is-last" : ""}`}
            style={{ "--i": i } as React.CSSProperties}
            onClick={() => {
              tap(10);
              onPick(id);
            }}
          >
            <Thumb scene={id} hue={config.colors[0]} order={i} />
            <span className="picker__name">{VISUALS[id].name}</span>
          </button>
        ))}
      </div>
    </>
  );
}

/** Foto da cena: desenha um quadro (meio do respiro, peito cheio) num canvas pequeno. */
function Thumb({ scene, hue, order }: { scene: string; hue: number; order: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const visual = VISUALS[scene];
    if (!canvas || !visual) return;
    let frame = 0;
    let pass = 0;
    let cancelled = false;
    const draw = () => {
      if (cancelled) return;
      const rect = canvas.getBoundingClientRect();
      const d = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      if (canvas.width !== w * d) canvas.width = w * d;
      if (canvas.height !== h * d) canvas.height = h * d;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(d, 0, 0, d, 0, 0);
      const t = 21 + pass * 0.02; // tempo um pouco diferente a cada passada (camadas "que podem esperar")
      try {
        visual.draw({ ctx, w, h, t, total: 35, progress: 0.6, breath: 0.75, breathAt: () => 0.75, hue });
      } catch {
        /* uma foto que falhar não pode travar a escolha */
      }
      // Algumas cenas montam as camadas aos poucos: redesenha mais umas vezes.
      if (++pass < 4) frame = requestAnimationFrame(draw);
    };
    // Uma foto por vez, para não pesar ao abrir a janela.
    const start = window.setTimeout(() => (frame = requestAnimationFrame(draw)), 60 + order * 90);
    return () => {
      cancelled = true;
      window.clearTimeout(start);
      cancelAnimationFrame(frame);
    };
  }, [scene, hue, order]);
  return <canvas ref={ref} className="picker__thumb" aria-hidden="true" />;
}
