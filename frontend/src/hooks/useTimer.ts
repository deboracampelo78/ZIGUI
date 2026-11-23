import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Cronômetro regressivo com pausa. Usa o relógio real (performance.now), então não "atrasa"
 * se a aba ficar lenta. `elapsed` é em segundos (fração), atualizado ~10x por segundo.
 */
export function useTimer(totalSeconds: number, onFinish: () => void) {
  const [elapsed, setElapsed] = useState(0);
  const [running, setRunning] = useState(true);
  const [finished, setFinished] = useState(false);
  const base = useRef(0); // segundos acumulados antes da última retomada
  const resumedAt = useRef(performance.now());
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  const read = useCallback(
    () => base.current + (running ? (performance.now() - resumedAt.current) / 1000 : 0),
    [running],
  );

  useEffect(() => {
    if (!running || finished) return;
    let frame = 0;
    const tick = () => {
      const now = read();
      if (now >= totalSeconds) {
        base.current = totalSeconds;
        setElapsed(totalSeconds);
        setRunning(false);
        setFinished(true);
        onFinishRef.current();
        return;
      }
      setElapsed(now);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running, finished, read, totalSeconds]);

  const pause = useCallback(() => {
    base.current = read();
    setRunning(false);
  }, [read]);

  const resume = useCallback(() => {
    resumedAt.current = performance.now();
    setRunning(true);
  }, []);

  /** Para de vez e devolve quantos segundos foram feitos. */
  const stop = useCallback((): number => {
    const done = Math.min(totalSeconds, read());
    base.current = done;
    setRunning(false);
    setFinished(true);
    return done;
  }, [read, totalSeconds]);

  return { elapsed, remaining: Math.max(0, totalSeconds - elapsed), running, finished, pause, resume, stop };
}

export function formatClock(seconds: number): string {
  const s = Math.ceil(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
