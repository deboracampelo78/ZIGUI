/**
 * Ritmos de respiração. Cada fase leva a "respiração" (0 = vazio, 1 = cheio) do valor da
 * fase anterior até `to`, com curva suave. Uma fase com o mesmo `to` da anterior é uma pausa.
 */

export interface BreathPhase {
  cue: string; // texto mostrado na tela
  seconds: number;
  to: number; // 0..1
}

export interface Rhythm {
  id: string;
  technique: string; // nome mostrado na tela
  phases: BreathPhase[];
  cycles: number; // repetições (calculadas para o total ficar perto de TARGET_SECONDS)
}

const inhale = (seconds: number, cue = "Inspire…"): BreathPhase => ({ cue, seconds, to: 1 });
const exhale = (seconds: number, cue = "Solte devagar…"): BreathPhase => ({ cue, seconds, to: 0 });
const hold = (seconds: number, level: 0 | 1, cue = "Segure…"): BreathPhase => ({ cue, seconds, to: level });

/** Duração desejada de um ZIGUI, em segundos. As repetições se ajustam a ela. */
export const TARGET_SECONDS = 35;

/** Monta um ritmo; as repetições são calculadas para durar ~TARGET_SECONDS (mínimo 2). */
export const rhythm = (id: string, technique: string, ...phases: BreathPhase[]): Rhythm => {
  const length = phases.reduce((sum, p) => sum + p.seconds, 0);
  return { id, technique, phases, cycles: Math.max(2, Math.round(TARGET_SECONDS / length - 0.01)) }; // empate: para baixo
};
export { exhale, hold, inhale };

export const RHYTHMS = {
  /** Expiração mais longa que a inspiração: acalma. */
  calm: rhythm("calm", "Expiração longa · 4–6", inhale(4), exhale(6)),
  /** Expiração bem longa: "esfria". */
  cool: rhythm("cool", "Expiração longa · 4–8", inhale(4), exhale(8, "Solte o calor… devagar…")),
  /** Ritmo igual: energia sem agitar. */
  balance: rhythm("balance", "Respiração equilibrada · 4–4", inhale(4), exhale(4)),
  /** Respiração quadrada: "zera" entre uma coisa e outra. */
  box: rhythm("box", "Respiração quadrada · 4–4–4–4", inhale(4), hold(4, 1), exhale(4), hold(4, 0, "Pausa…")),
  /** Suspiro fisiológico: duas inspiradas + uma expiração longa. */
  sigh: rhythm("sigh", "Suspiro fisiológico",
    { cue: "Inspire pelo nariz…", seconds: 2, to: 0.75 },
    { cue: "Mais um pouquinho…", seconds: 1, to: 1 },
    exhale(6, "Solte bem devagar… você está seguro(a)."),
  ),
} satisfies Record<string, Rhythm>;

export const cycleLength = (r: Rhythm) => r.phases.reduce((sum, p) => sum + p.seconds, 0);
export const totalSeconds = (r: Rhythm) => cycleLength(r) * r.cycles;

const easeInOutSine = (x: number) => -(Math.cos(Math.PI * x) - 1) / 2;

/** Em que fase estamos no instante t (e quanto dela já passou). */
export function phaseAt(r: Rhythm, t: number): { index: number; phase: BreathPhase; k: number } {
  const len = cycleLength(r);
  let p = ((t % len) + len) % len;
  for (let i = 0; i < r.phases.length; i++) {
    const phase = r.phases[i];
    if (p < phase.seconds || i === r.phases.length - 1) return { index: i, phase, k: Math.min(1, p / phase.seconds) };
    p -= phase.seconds;
  }
  return { index: 0, phase: r.phases[0], k: 0 };
}

/** Nível da respiração (0..1) no instante t. */
export function breathLevel(r: Rhythm, t: number): number {
  const { index, phase, k } = phaseAt(r, t);
  const from = r.phases[(index - 1 + r.phases.length) % r.phases.length].to;
  return from + (phase.to - from) * easeInOutSine(k);
}
