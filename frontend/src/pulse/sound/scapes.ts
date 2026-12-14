/**
 * Paisagens sonoras de cada ZIGUI (pelo id da situação). Todas sintetizadas com o `Kit`
 * (engine.ts): calmas, sem agudos ásperos, e seguindo a respiração (b: 0 vazio → 1 cheio).
 */
import { hz, type Kit, type Scape, type ScapeBuilder } from "./engine";

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)];
const chance = (p: number) => Math.random() < p;
/** Gerador aleatório com semente (mulberry32): variação natural, mas reproduzível. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- Pedaços reaproveitados ---------- */

/** Mar: ruído rosa num passa-baixa que abre e cresce com `swell` (0..1). */
function sea(k: Kit, level = 0.5, lo = 280, hi = 1500) {
  const vol = k.gain(level * 0.4);
  const lp = k.filter("lowpass", lo, 0.4, vol);
  k.noise("pink", lp);
  const under = k.filter("lowpass", 160, 0.5, k.gain(level * 0.5));
  k.noise("brown", under);
  return (swell: number, when: number, tc = 0.35) => {
    k.set(lp.frequency, lo + (hi - lo) * swell * swell, when, tc);
    k.set(vol.gain, level * (0.25 + 0.75 * swell), when, tc);
  };
}

/** Água batendo de leve (margem do lago). */
function lapping(k: Kit, min: number, max: number, gain = 0.12, dest: AudioNode = k.out) {
  k.every(min, max, (when) => {
    k.burst(when, { dest, kind: "pink", type: "lowpass", freq: rand(500, 800), glideTo: rand(180, 260), q: 1.2, gain: gain * rand(0.6, 1), attack: rand(0.08, 0.18), decay: rand(0.5, 0.9) });
    if (chance(0.5)) k.burst(when + rand(0.15, 0.3), { dest, kind: "pink", type: "bandpass", freq: rand(700, 1100), glideTo: 400, q: 2, gain: gain * 0.35, attack: 0.04, decay: 0.3 });
  });
}

/** Grilos: trincas de pulsos curtos, espalhados no estéreo. `density` 0..1 a cada chamada. */
function crickets(k: Kit, gain = 0.012, density: () => number = () => 1) {
  const sides = [k.pan(-0.6), k.pan(0.5), k.pan(0.1)];
  k.every(0.35, 0.9, (when) => {
    if (!chance(density())) return;
    const dest = pick(sides);
    const f = rand(3300, 3900);
    const n = 2 + Math.floor(rand(0, 3));
    for (let i = 0; i < n; i++) k.tone(f, when + i * 0.055, { dest, gain, attack: 0.006, decay: 0.04 });
  });
}

/** Vento: duas faixas de ruído com rajadas lentas. Devolve controle de intensidade. */
function wind(k: Kit, level = 0.4, center = 500) {
  const vol = k.gain(level);
  const a = k.filter("bandpass", center, 0.9, k.gain(0.8, vol));
  const b = k.filter("bandpass", center * 2.1, 1.4, k.gain(0.35, vol));
  k.noise("pink", a);
  k.noise("pink", b);
  k.lfo(0.06, center * 0.45, a.frequency);
  k.lfo(0.11, center * 0.7, b.frequency);
  k.lfo(0.045, level * 0.35, vol.gain);
  return (x: number, when: number) => k.set(vol.gain, level * (0.45 + 0.55 * x), when, 0.4);
}

/** Batida de coração bem suave ("tum-tum"). */
function heartbeat(k: Kit, interval: number, gain = 0.3) {
  const thump = (when: number, g: number) => {
    k.tone(62, when, { gain: g, attack: 0.012, decay: 0.22 });
    k.tone(124, when, { gain: g * 0.22, attack: 0.01, decay: 0.12 });
    k.burst(when, { kind: "brown", type: "lowpass", freq: 180, gain: g * 0.5, attack: 0.01, decay: 0.12 });
  };
  k.every(interval, interval * 1.03, (when) => {
    thump(when, gain);
    thump(when + interval * 0.3, gain * 0.6);
  }, 0.4);
}

/** Bolhinhas (copo d'água / fundo do mar). */
function bubble(k: Kit, when: number, gain = 0.035, dest: AudioNode = k.out) {
  const f = rand(380, 950);
  k.tone(f, when, { dest, gain, attack: 0.004, decay: rand(0.05, 0.09), glideTo: f * rand(1.6, 2.2) });
}

/* ---------- As paisagens ---------- */

const C = 48; // C3 em MIDI
const chord = (...semis: number[]) => semis.map((s) => hz(C + s));

export const SCAPES: Record<string, ScapeBuilder> = {
  /** Mente acelerada: pad macio cujo "balanço" vai desacelerando. */
  racing: (k) => {
    const pad = k.pad(chord(-3, 4, 7, 11, 14), k.out, { level: 0.09, cutoff: 700 });
    const wobble = k.lfo(0.9, 220, pad.filter.frequency);
    const trem = k.lfo(0.9, 0.025, pad.vol.gain);
    return {
      update(b, _t, p, when) {
        const rate = 0.9 * (1 - p) + 0.08 * p;
        k.set(wobble.frequency, rate, when, 0.5);
        k.set(trem.frequency, rate, when, 0.5);
        k.set(pad.filter.frequency, 450 + 700 * b, when);
      },
    };
  },

  /** Ansiedade: ondas que crescem na inspiração e recuam na expiração. */
  anxious: (k) => {
    const swell = sea(k, 0.75);
    return {
      breathDepth: 0.1,
      update: (b, _t, _p, when) => swell(b, when),
      phase(_i, to, when) {
        if (to < 0.5) k.burst(when, { kind: "pink", type: "lowpass", freq: 1400, glideTo: 250, q: 0.6, gain: 0.12, attack: 0.4, decay: 3 });
      },
    };
  },

  /** Pânico: pad bem leve e "arejado" + água batendo devagar num lago calmo. */
  panic: (k) => {
    const pad = k.pad(chord(12, 19, 26), k.out, { type: "sine", level: 0.05, cutoff: 1100, detune: 5 });
    k.lfo(0.05, 0.015, pad.vol.gain);
    const air = k.filter("bandpass", 900, 0.7, k.gain(0.05));
    k.noise("pink", air);
    lapping(k, 1.8, 3.4, 0.1);
    return {
      breathDepth: 0.2,
      update: (b, _t, _p, when) => k.set(air.frequency, 600 + 700 * b, when, 0.3),
    };
  },

  /** Irritação: fogueira baixa e quente, os estalos diminuem enquanto "esfria". */
  angry: (k) => {
    const roar = k.filter("lowpass", 260, 0.6, k.gain(0.5));
    k.noise("brown", roar);
    let heat = 1;
    k.every(0.04, 0.3, (when) => {
      if (!chance(0.25 + 0.6 * heat)) return;
      const big = chance(0.12);
      k.burst(when, { freq: rand(1500, 3800), q: rand(0.8, 2), gain: big ? 0.16 : rand(0.03, 0.08), decay: big ? 0.035 : rand(0.008, 0.025) });
    });
    k.every(1.5, 4, (when) => k.burst(when, { kind: "pink", type: "lowpass", freq: 700, glideTo: 300, gain: 0.08, attack: 0.05, decay: 0.5 }));
    return {
      update(b, _t, p, when) {
        heat = (0.4 + 0.6 * b) * (1 - p * 0.5);
        k.set(roar.frequency, 220 + 140 * b, when, 0.3);
      },
    };
  },

  /** Sobrecarga: notas de sino esparsas sobre um pad espacial. */
  overwhelmed: (k) => {
    const pad = k.pad(chord(2, 9, 16), k.out, { level: 0.07, cutoff: 650 });
    k.lfo(0.07, 150, pad.filter.frequency);
    const notes = [74, 76, 78, 81, 83, 86].map(hz);
    const space = k.pan(0);
    let bright = 0;
    k.every(1.8, 3.6, (when) => {
      const n = bright > 0.5 ? notes.slice(2) : notes.slice(0, 4);
      k.bell(pick(n), when, { dest: space, gain: 0.05, decay: 4.5, partials: [1, 2.76] });
    }, 0.8);
    return {
      update(b, _t, _p, when) {
        bright = b;
        k.set(pad.filter.frequency, 500 + 400 * b, when);
      },
    };
  },

  /**
   * Respirar: respiração humana de verdade, bem perto (ASMR, baixinho).
   * O volume segue o FLUXO de ar (a velocidade com que a respiração enche/esvazia), então
   * começa e termina suave em cada fase, some na pausa e fica exatamente no ritmo.
   * Inspirar = ar fino pelo nariz (800–2500 Hz) que sobe e clareia; soltar = "haaa" mais
   * grave e quente pela boca (300–1200 Hz), mais longo, com um leve tremor de sopro.
   */
  breathe: (k) => {
    // Inspirar (nariz): ruído rosa → passa-alta → ressonância tipo formante + brilho leve.
    const inVol = k.gain(0);
    const inAir = k.filter("peaking", 2200, 1.5, inVol);
    inAir.gain.value = 4;
    const inBand = k.filter("bandpass", 1300, 1.1, inAir);
    k.noise("pink", k.filter("highpass", 750, 0.6, inBand));
    // Soltar (boca): ruído rosa → passa-baixa → "haaa" (formantes ~650 e ~1100 Hz) + tremor.
    const outVol = k.gain(0);
    const flutter = k.gain(1, outVol);
    k.lfo(7.5, 0.12, flutter.gain);
    const outF2 = k.filter("peaking", 1100, 2, flutter);
    outF2.gain.value = 5;
    const outBand = k.filter("bandpass", 650, 0.9, outF2);
    k.noise("pink", k.filter("lowpass", 1400, 0.5, outBand));
    // Cama morna, quase inaudível.
    k.pad(chord(-12, -5, 0), k.out, { type: "sine", level: 0.012, cutoff: 350 });

    let prevB = -1, prevT = 0;
    let maxIn = 0.2, maxOut = 0.15; // fluxo máximo visto (ajusta sozinho a qualquer ritmo)
    return {
      breathDepth: 0,
      update(bb, t, _p, when) {
        const dt = t - prevT;
        const ok = prevB >= 0 && dt > 0.02 && dt < 0.5;
        const flow = ok ? (bb - prevB) / dt : 0;
        prevB = bb; prevT = t;
        if (!ok) return;
        if (flow > 0) maxIn = Math.max(maxIn * 0.999, flow);
        else maxOut = Math.max(maxOut * 0.999, -flow);
        const fin = flow > 0 ? Math.min(1, flow / maxIn) : 0;
        const fout = flow < 0 ? Math.min(1, -flow / maxOut) : 0;
        // Inspirar cresce devagar ao longo da fase; soltar começa cheio e vai morrendo.
        k.set(inVol.gain, 0.5 * fin ** 0.8 * (0.45 + 0.55 * bb), when, 0.12);
        k.set(outVol.gain, 0.4 * fout ** 0.9 * (0.35 + 0.65 * bb), when, 0.16);
        k.set(inBand.frequency, 1100 + 800 * bb, when, 0.2);
        k.set(outBand.frequency, 480 + 300 * bb, when, 0.25);
      },
    };
  },

  /**
   * Chuva que acalma: SÓ gotas caindo na água (sem chiado de chuva, sem pad). Cada gota é uma
   * bolhinha ressonante ("plip": seno com subida rápida de tom em 20–40 ms) + um toque de ruído
   * bem curtinho; tom, volume e lado variam (gerador com semente). De vez em quando um "plop"
   * mais grave. Mais gotas na inspiração, menos na expiração; calmo, nunca tempestade.
   */
  rain: (k) => {
    const rnd = seeded(20251213);
    const r = (a: number, b: number) => a + rnd() * (b - a);
    // Água quase inaudível (só um fundo grave, sem chiado).
    k.noise("brown", k.filter("lowpass", 220, 0.5, k.gain(0.012)));
    const spots = [-0.75, -0.4, -0.1, 0.2, 0.5, 0.8].map((x) => k.pan(x));
    let b = 0;
    const drop = (when: number, deep: boolean) => {
      const dest = spots[Math.floor(rnd() * spots.length)];
      const f0 = deep ? r(260, 420) : r(550, 900);
      const f1 = f0 * (deep ? r(1.8, 2.3) : r(1.9, 2.6));
      const g = deep ? r(0.22, 0.3) : r(0.08, 0.22);
      k.tone(f0, when, { dest, gain: g, attack: 0.002, decay: deep ? r(0.12, 0.18) : r(0.05, 0.09), glideTo: f1, glideTime: r(0.02, 0.04) });
      k.burst(when, { dest, type: "highpass", freq: deep ? 1200 : 2200, q: 0.7, gain: g * 0.25, attack: 0.001, decay: 0.004 });
    };
    k.every(0.09, 0.22, (when) => {
      if (rnd() > 0.3 + 0.6 * b) return; // ~2–6 gotas/s seguindo a respiração
      drop(when + r(0, 0.05), rnd() < 0.07);
    });
    return {
      breathDepth: 0.1,
      update: (bb) => { b = bb; },
    };
  },

  /** Bom dia: passarinhos sintéticos sobre um pad maior e quente. */
  morning: (k) => {
    const pad = k.pad(chord(0, 4, 7, 14), k.out, { level: 0.08, cutoff: 600 });
    const left = k.pan(-0.5), right = k.pan(0.55);
    let progress = 0;
    k.every(1.0, 3.2, (when) => {
      if (!chance(0.45 + 0.55 * progress)) return;
      const dest = chance(0.5) ? left : right;
      const base = rand(2200, 3100);
      const n = 2 + Math.floor(rand(0, 3));
      const up = chance(0.5);
      for (let i = 0; i < n; i++) {
        const f = base * (1 + i * 0.04);
        k.chirp(when + i * rand(0.11, 0.16), up ? f : f * 1.35, up ? f * 1.35 : f, rand(0.07, 0.12), 0.022, dest);
      }
    }, 0.6);
    return {
      update(b, _t, p, when) {
        progress = p;
        k.set(pad.filter.frequency, 450 + 600 * b + 500 * p, when);
      },
    };
  },

  /** Cansaço: tom quente que "carrega" (sobe e abre) na inspiração. */
  tired: (k) => {
    const pad = k.pad(chord(-3, 4, 9), k.out, { level: 0.08, cutoff: 400 });
    const charge = k.gain(0);
    const lp = k.filter("lowpass", 900, 0.8, charge);
    const up = k.osc("triangle", hz(C + 9), lp);
    k.osc("sine", hz(C + 16), lp);
    return {
      update(b, _t, p, when) {
        k.set(pad.filter.frequency, 350 + 1000 * b, when);
        k.set(up.detune, 300 * b, when, 0.3);
        k.set(charge.gain, (0.015 + 0.03 * b) * (0.4 + 0.6 * p), when, 0.3);
      },
    };
  },

  /** Descansar a vista: vento suave sobre um campo aberto. */
  eyes: (k) => {
    const gust = wind(k, 0.32, 450);
    k.pad(chord(-5, 2), k.out, { type: "sine", level: 0.035, cutoff: 400 });
    return { update: (b, _t, _p, when) => gust(b, when) };
  },

  /** Boa noite: grilos (cada vez menos) e um zumbido grave e quente. */
  sleep: (k) => {
    const pad = k.pad(chord(-12, -5, 0), k.out, { level: 0.1, cutoff: 320 });
    let p = 0;
    crickets(k, 0.01, () => 0.85 - p * 0.5);
    return {
      update(b, _t, prog, when) {
        p = prog;
        k.set(pad.filter.frequency, 260 + 160 * b - 60 * prog, when, 0.4);
      },
    };
  },

  /** Dor de cabeça: zumbido grave, mínimo, sem agudos. */
  headache: (k) => {
    const pad = k.pad(chord(-5, 2, 7), k.out, { type: "sine", level: 0.13, cutoff: 380, detune: 3 });
    k.lfo(0.05, 0.03, pad.vol.gain);
    k.noise("brown", k.filter("lowpass", 180, 0.5, k.gain(0.12)));
    return {
      breathDepth: 0.15,
      update: (b, _t, p, when) => k.set(pad.filter.frequency, 300 + 120 * b - 80 * p, when, 0.4),
    };
  },

  /** Tomar água: água mexendo no copo e bolhinhas (mais na inspiração). */
  hungry: (k) => {
    const slosh = k.filter("lowpass", 500, 1.5, k.gain(0.28));
    k.noise("brown", slosh);
    k.lfo(0.3, 220, slosh.frequency);
    let b = 0;
    k.every(0.12, 0.5, (when) => { if (chance(0.25 + 0.6 * b)) bubble(k, when, 0.035); });
    return { update: (bb) => { b = bb; } };
  },

  /** Te alegrar: notinhas de caixinha de música, esperançosas. */
  low: (k) => {
    k.pad(chord(5, 9, 12), k.out, { level: 0.04, cutoff: 600 });
    const scale = [72, 74, 76, 79, 81, 84, 86, 88].map(hz);
    let i = 2;
    k.every(0.45, 0.85, (when) => {
      i = Math.max(0, Math.min(scale.length - 1, i + pick([-2, -1, 1, 1, 2])));
      k.bell(scale[i], when, { gain: 0.06, decay: 2.2, partials: [1, 4] });
    }, 0.3);
    return {};
  },

  /** Te animar: pad quente e animado + fogos bem distantes e suaves. */
  cheer: (k) => {
    const pad = k.pad(chord(2, 6, 9, 14), k.out, { level: 0.08, cutoff: 750 });
    k.lfo(1.66, 0.02, pad.vol.gain);
    k.every(1.6, 3.6, (when) => {
      k.burst(when, { kind: "pink", type: "lowpass", freq: 500, glideTo: 120, gain: 0.14, attack: 0.005, decay: 0.35 });
      for (let i = 0; i < 6; i++) k.burst(when + 0.15 + rand(0, 0.7), { freq: rand(2500, 4000), q: 1, gain: 0.012, decay: 0.02 });
    }, 1.2);
    return { update: (b, _t, _p, when) => k.set(pad.filter.frequency, 600 + 800 * b, when) };
  },

  /** Coragem: vento + pad grave e quente que sobe ao longo do Pulso. */
  courage: (k) => {
    const gust = wind(k, 0.22, 350);
    const pad = k.pad(chord(-12, -5, 0, 4), k.out, { type: "sawtooth", level: 0.05, cutoff: 260, detune: 9 });
    return {
      update(b, _t, p, when) {
        gust(1 - b * 0.5, when);
        k.set(pad.filter.frequency, 220 + 450 * b + 600 * p, when, 0.3);
      },
    };
  },

  /** Saudades: pad terno (menor) + água leve e um sininho de vez em quando. */
  longing: (k) => {
    const pad = k.pad(chord(-3, 0, 4, 7), k.out, { level: 0.08, cutoff: 650 });
    lapping(k, 2.2, 4.5, 0.07);
    k.every(4, 8, (when) => k.bell(pick([69, 72, 76].map(hz)), when, { gain: 0.03, decay: 4, partials: [1, 2.76] }));
    return { update: (b, _t, _p, when) => k.set(pad.filter.frequency, 500 + 450 * b, when) };
  },

  /**
   * Carinho (balões com frases gentis): alegre e brincalhão. Pad maior "saltitante",
   * melodia de marimba/caixinha de música e um brilho ("pop" + sininhos subindo) a cada
   * balão novo (começo de cada inspiração).
   */
  selfcare: (k) => {
    const pad = k.pad(chord(0, 4, 7, 14), k.out, { level: 0.07, cutoff: 900 });
    k.lfo(1.5, 0.018, pad.vol.gain); // balanço leve, "saltitante"
    const scale = [67, 69, 72, 74, 76, 79, 81, 84].map(hz); // dó maior pentatônica
    const l = k.pan(-0.35), r = k.pan(0.35);
    let i = 3, step = 0, b = 0;
    const pluck = (f: number, when: number, dest: AudioNode, g: number) => {
      k.tone(f, when, { dest, gain: g, attack: 0.004, decay: 0.55 });
      k.tone(f * 4, when, { dest, gain: g * 0.12, attack: 0.002, decay: 0.12 }); // "toc" de marimba
    };
    k.every(0.3, 0.4, (when) => {
      if (step % 8 === 7 && chance(0.6)) { step++; return; } // respiro na frase
      i = Math.max(0, Math.min(scale.length - 1, i + pick([-1, -1, 1, 1, 2, -2]) + (b > 0.6 && i < 5 ? 1 : 0)));
      pluck(scale[i], when, step % 2 ? l : r, 0.045);
      step++;
    }, 0.5);
    const sparkle = (when: number) => {
      k.burst(when, { kind: "pink", freq: 900, q: 1.2, gain: 0.05, attack: 0.003, decay: 0.06, glideTo: 1500 });
      [84, 88, 91].forEach((m, n) => k.bell(hz(m), when + 0.08 + n * 0.09, { dest: n % 2 ? l : r, gain: 0.03, decay: 1.4, partials: [1, 3] }));
    };
    sparkle(k.start + 0.4);
    return {
      update(bb, _t, _p, when) {
        b = bb;
        k.set(pad.filter.frequency, 750 + 600 * bb, when);
      },
      phase(index, _to, when) { if (index === 0) sparkle(when); }, // 1 balão por respiração
    };
  },

  /**
   * Te amo: canção de ninar em família (serve de filho para pai/mãe também). Melodia simples,
   * lenta e terna de caixinha de música/celesta em fá maior — uma nota a cada 1,25 s, presa
   * ao relógio do Pulso (frase que sobe na inspiração e repousa na expiração) — sobre um pad
   * claro e morno. Coração bem baixinho.
   */
  love: (k) => {
    const pad = k.pad(chord(5, 9, 12, 17), k.out, { level: 0.06, cutoff: 650, detune: 4 });
    heartbeat(k, 1.0, 0.1);
    // Melodia original (MIDI; 0 = pausa). 8 notas = 10 s = uma respiração 5–5.
    const MELODY = [
      69, 72, 69, 65, 67, 69, 67, 0, //   inspira: lá dó lá fá · sol lá sol
      69, 72, 74, 72, 69, 67, 65, 0, //   solta:   lá dó ré dó · lá sol fá
    ];
    const STEP = 1.25;
    let last = -1;
    return {
      update(b, t, _p, when) {
        k.set(pad.filter.frequency, 550 + 450 * b, when);
        const idx = Math.floor(t / STEP);
        if (idx === last) return;
        last = idx;
        const m = MELODY[idx % MELODY.length];
        if (m) {
          k.bell(hz(m), when, { gain: 0.07, decay: 2.6, partials: [1, 4] }); // celesta
          if (idx % 8 === 0) k.tone(hz(m - 24), when, { gain: 0.03, attack: 0.03, decay: 2.2 }); // baixo suave
        }
      },
    };
  },

  /** Gratidão: campo à noite com grilos e brilhinhos. */
  gratitude: (k) => {
    k.pad(chord(-7, 0, 4), k.out, { type: "sine", level: 0.04, cutoff: 450 });
    crickets(k, 0.009);
    const twinkle = [76, 79, 81, 83, 86, 88].map(hz);
    const spots = [k.pan(-0.6), k.pan(0), k.pan(0.6)];
    let b = 0;
    k.every(0.6, 1.8, (when) => {
      if (chance(0.4 + 0.5 * b)) k.bell(pick(twinkle), when, { dest: pick(spots), gain: 0.025, decay: 1.6, partials: [1, 3] });
    });
    return { update: (bb) => { b = bb; } };
  },

  /** Mudança de tarefa: zumbido de neon suave + um "tic" a cada fase. */
  switch: (k) => {
    const humVol = k.gain(0.06);
    const hum = k.filter("lowpass", 380, 1, humVol);
    k.osc("sawtooth", 100, hum);
    k.osc("sine", 200, hum);
    k.lfo(7, 0.006, humVol.gain); // tremidinha de lâmpada
    k.pad(chord(0, 7), k.out, { type: "sine", level: 0.03, cutoff: 500 });
    return {
      update: (b, _t, _p, when) => k.set(hum.frequency, 300 + 400 * b, when),
      phase(_i, to, when) {
        k.burst(when, { type: "highpass", freq: 2500, gain: 0.05, decay: 0.012 });
        k.tone(to > 0.5 ? 1320 : 990, when, { gain: 0.035, attack: 0.002, decay: 0.12 });
      },
    };
  },

  /** Foco: tom contínuo suave; o filtro "fecha" (estreita) na pausa. */
  focus: (k) => {
    const lp = k.filter("lowpass", 600, 1, k.gain(0.09));
    k.osc("triangle", hz(C + 9), lp);
    k.osc("triangle", hz(C + 16), lp, 4);
    k.osc("sine", hz(C - 3), lp);
    let holding = false;
    let last = 0;
    return {
      update(b, _t, _p, when) {
        k.set(lp.frequency, holding ? 320 : 450 + 1000 * b, when, 0.25);
        k.set(lp.Q, holding ? 7 : 1, when, 0.3);
      },
      phase(_i, to, when) {
        holding = to === last;
        last = to;
        k.tone(holding ? hz(C + 21) : hz(C + 28), when, { gain: 0.012, attack: 0.05, decay: 1 });
      },
    };
  },

  /** Criatividade: arpejo brincalhão de sininhos. */
  creative: (k) => {
    k.pad(chord(0, 7, 18), k.out, { type: "sine", level: 0.035, cutoff: 600 });
    const scale = [60, 62, 64, 66, 67, 69, 71, 72, 74, 76, 78, 79, 81].map(hz);
    const patterns = [[0, 2, 4, 2], [0, 1, 2, 4], [4, 2, 1, 0], [0, 4, 2, 5]];
    let pat = patterns[0], step = 0, root = 3, b = 0;
    const l = k.pan(-0.4), r = k.pan(0.4);
    k.every(0.22, 0.3, (when) => {
      if (step % 8 === 0) { pat = pick(patterns); root = Math.round(2 + b * 4 + rand(-1, 1)); }
      const idx = Math.min(scale.length - 1, Math.max(0, root + pat[step % pat.length]));
      k.tone(scale[idx], when, { dest: step % 2 ? l : r, type: "triangle", gain: 0.03, attack: 0.005, decay: 0.8 });
      step++;
    }, 0.4);
    return { update: (bb) => { b = bb; } };
  },

  /** Decisão: som "debaixo d'água" que vai clareando ao longo do Pulso. */
  decide: (k) => {
    const murk = k.filter("lowpass", 300, 0.8, k.gain(0.35));
    k.noise("brown", murk);
    const clear = k.pad(chord(0, 7, 12, 19), k.out, { type: "sine", level: 0, cutoff: 1200 });
    let p = 0;
    k.every(0.3, 1.2, (when) => { if (chance(0.7 - p * 0.6)) bubble(k, when, 0.025, murk); });
    return {
      update(b, _t, prog, when) {
        p = prog;
        k.set(murk.frequency, 250 + 1400 * prog * prog + 150 * b, when, 0.4);
        k.set(clear.vol.gain, 0.08 * prog, when, 0.5);
      },
    };
  },

  /** Meditação: tigela tibetana no começo de cada respiração + drone. */
  meditate: (k) => {
    const drone = k.pad(chord(-12, -5), k.out, { type: "sine", level: 0.08, cutoff: 400, detune: 2 });
    k.lfo(0.08, 0.02, drone.vol.gain);
    const strike = (when: number) => {
      const f = hz(C + 9);
      k.bell(f, when, { gain: 0.09, decay: 8, partials: [1, 2.71, 5.15], attack: 0.01 });
      k.bell(f + 1.3, when, { gain: 0.05, decay: 7, partials: [1, 2.71], attack: 0.01 }); // batimento
    };
    strike(k.start + 0.3);
    return {
      breathDepth: 0.15,
      phase(i, _to, when) { if (i === 0) strike(when); },
    };
  },

  /** Confiança: mar nas pedras + uma buzina de nevoeiro grave, bem longe. */
  confidence: (k) => {
    const swell = sea(k, 0.6, 250, 1200);
    const horn = k.gain(0);
    const lp = k.filter("lowpass", 260, 0.7, horn);
    k.osc("sawtooth", hz(C - 14), lp, -4);
    k.osc("sawtooth", hz(C - 14), lp, 5);
    return {
      breathDepth: 0.1,
      update: (b, _t, _p, when) => swell(0.3 + 0.7 * b, when),
      phase(_i, to, when) {
        if (to < 0.5) {
          horn.gain.cancelScheduledValues(when);
          horn.gain.setTargetAtTime(0.09, when, 0.5);
          horn.gain.setTargetAtTime(0, when + 2.2, 0.9);
        } else {
          k.burst(when + 1, { kind: "white", type: "lowpass", freq: 2200, glideTo: 400, gain: 0.07, attack: 0.15, decay: 1.6 });
        }
      },
    };
  },
};

/**
 * Ajuste de volume de cada paisagem, medido renderizando offline (todas ficam perto de
 * -27 dBFS RMS; "Dor de cabeça" e "Foco" um pouco mais baixas de propósito).
 */
const LEVELS: Record<string, number> = {
  racing: 2, anxious: 0.8, panic: 2, angry: 0.85, overwhelmed: 1.9, breathe: 2.2, rain: 1.6, morning: 2,
  tired: 1.6, eyes: 2.2, sleep: 1.4, headache: 0.6, hungry: 1.2, low: 2, cheer: 2, courage: 3,
  longing: 2, selfcare: 2.3, love: 1.8, gratitude: 2.8, switch: 1.1, focus: 0.55, creative: 2.6,
  decide: 1.1, meditate: 1.2, confidence: 0.85,
};

/** Paisagem do estado (ou "Respirar" se não houver uma própria). */
export function scapeFor(stateId: string): ScapeBuilder {
  const id = stateId in SCAPES ? stateId : "breathe";
  const build = SCAPES[id];
  return (k) => {
    const scape = build(k);
    return { ...scape, level: scape.level ?? LEVELS[id] ?? 1 };
  };
}

export type { Scape };
