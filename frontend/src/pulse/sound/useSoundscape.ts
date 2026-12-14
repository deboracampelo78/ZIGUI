import { useCallback, useEffect, useRef, useState } from "react";

import { Session, setAudible, sharedAudio } from "./engine";
import { scapeFor } from "./scapes";

const KEY = "zigui:v1:sound";
/** Eventos que o navegador aceita como "gesto" para liberar o som. */
const GESTURES = ["pointerdown", "pointerup", "touchend", "keydown", "click"] as const;

function readPref(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export interface SoundscapeInput {
  stateId: string;
  /** Segundos do Pulso. */
  t: number;
  total: number;
  breathAt: (s: number) => number;
  phaseIndex: number;
  phaseTo: number;
  running: boolean;
  /** Chegou ao fim (check-in): o som some devagar. */
  ended: boolean;
}

/**
 * Som ambiente do Pulso: começa sozinho ao abrir, acompanha a respiração, some na pausa e
 * no fim. `blocked` = o navegador ainda não deixou tocar (falta um toque na tela).
 */
export function useSoundscape(input: SoundscapeInput) {
  const [on, setOn] = useState(readPref);
  const [blocked, setBlocked] = useState(false);
  const session = useRef<Session | null>(null);
  const live = useRef(input);
  live.current = input;

  // Monta a paisagem uma vez e a alimenta com a respiração ~10x por segundo.
  useEffect(() => {
    const audio = sharedAudio();
    if (!audio) return;
    const s = new Session(audio.ctx, audio.input, scapeFor(live.current.stateId));
    session.current = s;
    const id = window.setInterval(() => {
      const v = live.current;
      if (!v.running || v.ended || audio.ctx.state !== "running") return;
      s.step(v.breathAt(v.t), v.t, Math.min(1, v.t / v.total), v.phaseIndex, v.phaseTo);
    }, 100);
    return () => {
      window.clearInterval(id);
      s.dispose();
      session.current = null;
    };
  }, []);

  const audible = on && input.running && !input.ended;

  // Entra devagar; na pausa some rápido; no fim (check-in) some em ~2 s.
  useEffect(() => {
    const s = session.current;
    if (!audible || !s) return;
    setAudible(true);
    s.fadeTo(1, 1.6);
    return () => {
      const ended = live.current.ended;
      s.fadeTo(0, ended ? 2 : 0.5);
      setAudible(false, ended ? 3 : 1);
    };
  }, [audible]);

  // Se o navegador bloqueou o som (ex.: abriu por um link, sem tocar em nada), libera no 1º toque.
  useEffect(() => {
    const audio = sharedAudio();
    if (!audible || !audio) {
      setBlocked(false);
      return;
    }
    const { ctx } = audio;
    const unlock = () => { void ctx.resume().catch(() => undefined); };
    const stopListening = () => GESTURES.forEach((e) => window.removeEventListener(e, unlock, true));
    const check = () => {
      const ok = ctx.state === "running";
      setBlocked(!ok);
      if (ok) stopListening();
    };
    GESTURES.forEach((e) => window.addEventListener(e, unlock, { capture: true, passive: true }));
    ctx.addEventListener("statechange", check);
    const timer = window.setTimeout(check, 450);
    return () => {
      window.clearTimeout(timer);
      ctx.removeEventListener("statechange", check);
      stopListening();
    };
  }, [audible]);

  const toggle = useCallback(() => {
    setOn((prev) => {
      const next = !prev;
      try { localStorage.setItem(KEY, next ? "on" : "off"); } catch { /* modo privado */ }
      return next;
    });
    // Dentro do toque: é aqui que o iPhone deixa o som começar.
    const audio = sharedAudio();
    if (audio && audio.ctx.state !== "running") void audio.ctx.resume().catch(() => undefined);
  }, []);

  /** Libera o som (dentro de um toque). */
  const unlock = useCallback(() => {
    void sharedAudio()?.ctx.resume().catch(() => undefined);
  }, []);

  return { on, toggle, unlock, blocked: blocked && on };
}
