/**
 * Paisagens sonoras de cada ZIGUI (pelo id da situação). Todas sintetizadas com o `Kit`
 * (engine.ts) e seguindo a respiração (b: 0 vazio → 1 cheio).
 *
 * Gosto da usuária: NADA de chiado (sem camadas contínuas de ruído: vento, mar, fogo, chuva…).
 * Tudo é feito de sons tonais de meditação: tigelas tibetanas (batidas e "esfregadas"),
 * tigelas de cristal, sinos de vento (koshi), celesta/caixinha de música, pads macios e
 * gotas d'água tonais. Única exceção: "Respirar", que imita uma respiração de verdade.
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

/* ---------- Instrumentos (todos tonais) ---------- */

/** Tigela tibetana batida: parciais inarmônicas e longas + cópia levemente desafinada (batimento lento). */
function singingBowl(k: Kit, f: number, when: number, gain = 0.08, decay = 8, dest: AudioNode = k.out) {
  k.bell(f, when, { dest, gain, decay, partials: [1, 2.71, 5.15], attack: 0.012 });
  k.bell(f * 1.006, when, { dest, gain: gain * 0.55, decay: decay * 0.85, partials: [1, 2.71], attack: 0.012 });
}

/** Tigela de cristal batida: som mais puro (quase só a fundamental) com um brilho que ondula. */
function crystalBowl(k: Kit, f: number, when: number, gain = 0.06, decay = 7, dest: AudioNode = k.out) {
  k.bell(f, when, { dest, gain, decay, partials: [1, 3], attack: 0.04 });
  k.tone(f * 1.004, when, { dest, gain: gain * 0.5, attack: 0.04, decay: decay * 0.9 });
}

/**
 * Tigela "esfregada" (baqueta girando na borda): som contínuo com o "uá-uá" lento da volta da
 * baqueta e um batimento suave. Devolve um controle de volume (para crescer na inspiração).
 */
function rubbedBowl(k: Kit, f: number, dest: AudioNode = k.out, { partials = [1, 2.71], beat = 0.8, wah = 0.7 } = {}) {
  const vol = k.gain(0, dest);
  const rot = k.gain(1, vol);
  k.lfo(wah, 0.14, rot.gain);
  partials.forEach((r, i) => {
    if (f * r > 4000) return;
    const g = k.gain(1 / (1 + i * 2.5), rot);
    k.osc("sine", f * r, g);
    if (i === 0) k.osc("sine", f * r + beat, k.gain(0.45, g));
  });
  return (level: number, when: number, tc = 0.4) => k.set(vol.gain, level, when, tc);
}

/** Sinos de vento (koshi): 2–4 toques suaves e espaçados, cada um numa posição do estéreo. */
function koshi(k: Kit, when: number, notes: readonly number[], dests: readonly AudioNode[], gain = 0.03) {
  const n = 2 + Math.floor(rand(0, 3));
  let at = when;
  for (let i = 0; i < n; i++) {
    k.bell(pick(notes), at, { dest: pick(dests), gain: gain * rand(0.55, 1), decay: rand(2.5, 4), partials: [1, 2.76] });
    at += rand(0.15, 0.45);
  }
}

/** Celesta / caixinha de música: nota com um brilho de oitava dupla que some rápido. */
function celesta(k: Kit, f: number, when: number, gain = 0.05, dest: AudioNode = k.out, decay = 2.2) {
  k.bell(f, when, { dest, gain, decay, partials: [1, 4] });
}

/**
 * Gota d'água tonal ("plip"): seno com subida rápida de tom em 20–40 ms. `deep` = "plop" mais
 * grave. Sem nenhum ruído. `rnd` permite variação com semente.
 */
function waterDrop(k: Kit, when: number, { deep = false, gain = 1, dest = k.out as AudioNode, rnd = Math.random } = {}) {
  const r = (a: number, b: number) => a + rnd() * (b - a);
  const f0 = deep ? r(260, 420) : r(550, 900);
  const f1 = f0 * (deep ? r(1.8, 2.3) : r(1.9, 2.6));
  const g = (deep ? r(0.22, 0.3) : r(0.08, 0.22)) * gain;
  k.tone(f0, when, { dest, gain: g, attack: 0.002, decay: deep ? r(0.12, 0.18) : r(0.05, 0.09), glideTo: f1, glideTime: r(0.02, 0.04) });
}

/** Bolhinha (copo d'água). */
function bubble(k: Kit, when: number, gain = 0.035, dest: AudioNode = k.out) {
  const f = rand(380, 950);
  k.tone(f, when, { dest, gain, attack: 0.004, decay: rand(0.05, 0.09), glideTo: f * rand(1.6, 2.2) });
}

/** Grilos tonais (senos curtinhos), bem baixinhos. `density` 0..1 a cada chamada. */
function crickets(k: Kit, gain = 0.006, density: () => number = () => 1) {
  const sides = [k.pan(-0.6), k.pan(0.5), k.pan(0.1)];
  k.every(0.5, 1.2, (when) => {
    if (!chance(density())) return;
    const dest = pick(sides);
    const f = rand(2500, 2900);
    const n = 2 + Math.floor(rand(0, 2));
    for (let i = 0; i < n; i++) k.tone(f, when + i * 0.06, { dest, gain, attack: 0.008, decay: 0.045 });
  });
}

/** Batida de coração bem suave ("tum-tum"), só com tons graves. */
function heartbeat(k: Kit, interval: number, gain = 0.3) {
  const thump = (when: number, g: number) => {
    k.tone(62, when, { gain: g, attack: 0.012, decay: 0.22 });
    k.tone(124, when, { gain: g * 0.22, attack: 0.01, decay: 0.12 });
  };
  k.every(interval, interval * 1.03, (when) => {
    thump(when, gain);
    thump(when + interval * 0.3, gain * 0.6);
  }, 0.4);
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

  /** Ansiedade (maré): tigela de cristal esfregada que cresce na inspiração + gotas esparsas. */
  anxious: (k) => {
    const bowl = rubbedBowl(k, hz(C + 9), k.out, { partials: [1, 2.0], beat: 0.6, wah: 0.5 });
    const high = rubbedBowl(k, hz(C + 16), k.out, { partials: [1], beat: 0.9, wah: 0.35 });
    k.pad(chord(-3, 4), k.out, { type: "sine", level: 0.025, cutoff: 300 });
    const spots = [k.pan(-0.5), k.pan(0.1), k.pan(0.6)];
    let b = 0;
    k.every(1.2, 2.6, (when) => { if (chance(0.7 - 0.4 * b)) waterDrop(k, when, { dest: pick(spots), gain: 0.6, deep: chance(0.2) }); });
    return {
      breathDepth: 0.1,
      update(bb, _t, _p, when) {
        b = bb;
        bowl(0.05 + 0.13 * bb, when, 0.5);
        high(0.015 + 0.03 * bb * bb, when, 0.6);
      },
    };
  },

  /** Pânico (pena num lago calmo): tigela de cristal esfregada, bem leve, + gotas lentas. */
  panic: (k) => {
    const bowl = rubbedBowl(k, hz(C + 14), k.out, { partials: [1, 2.0], beat: 0.5, wah: 0.4 });
    k.pad(chord(2, 9), k.out, { type: "sine", level: 0.03, cutoff: 500 });
    const spots = [k.pan(-0.4), k.pan(0.4)];
    k.every(2.2, 4, (when) => waterDrop(k, when, { dest: pick(spots), gain: 0.55, deep: chance(0.35) }));
    return {
      breathDepth: 0.15,
      update: (b, _t, _p, when) => bowl(0.04 + 0.08 * b, when, 0.5),
      phase(index, _to, when) { if (index === 2) crystalBowl(k, hz(C + 26), when, 0.03, 6); }, // na expiração longa
    };
  },

  /**
   * Irritação (fogueira que esfria): tigelas tibetanas graves e quentes; a cada expiração
   * uma batida grave. Estalinhos tonais bem raros e baixinhos que somem ao longo do Pulso.
   */
  angry: (k) => {
    const warm = rubbedBowl(k, hz(C - 7), k.out, { partials: [1, 2.71], beat: 0.7, wah: 0.6 });
    k.pad(chord(-12, -5, 0), k.out, { level: 0.05, cutoff: 280 });
    let heat = 1;
    k.every(0.4, 1.4, (when) => {
      if (!chance(0.35 * heat)) return;
      k.tone(rand(1300, 2000), when, { gain: rand(0.012, 0.025), attack: 0.001, decay: 0.01 });
    });
    return {
      update(b, _t, p, when) {
        heat = (0.4 + 0.6 * b) * (1 - p * 0.8);
        warm(0.05 + 0.06 * b, when, 0.5);
      },
      phase(_i, to, when) { if (to < 0.5) singingBowl(k, hz(C - 5), when, 0.09, 9); },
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
   * Respirar: respiração humana de verdade, bem perto e baixinha — mais escura e macia
   * (sem chiado agudo), com uma tigela tibetana suave por baixo.
   * O volume segue o FLUXO de ar (a velocidade com que a respiração enche/esvazia), então
   * começa e termina suave em cada fase, some na pausa e fica exatamente no ritmo.
   * Inspirar = ar pelo nariz (~500–1400 Hz) que sobe de leve; soltar = "haaa" grave e quente
   * pela boca (~300–900 Hz), mais longo, com um leve tremor de sopro.
   */
  breathe: (k) => {
    // Inspirar (nariz): ruído rosa limitado a ~1,6 kHz → ressonância suave.
    const inVol = k.gain(0);
    const inBand = k.filter("bandpass", 800, 1.2, inVol);
    k.noise("pink", k.filter("lowpass", 1600, 0.5, k.filter("highpass", 400, 0.6, inBand)));
    // Soltar (boca): "haaa" grave (formantes ~500 e ~850 Hz) + tremor.
    const outVol = k.gain(0);
    const flutter = k.gain(1, outVol);
    k.lfo(7, 0.1, flutter.gain);
    const outF2 = k.filter("peaking", 850, 2, flutter);
    outF2.gain.value = 3;
    const outBand = k.filter("bandpass", 500, 0.9, outF2);
    k.noise("pink", k.filter("lowpass", 1000, 0.5, outBand));
    // Tigela tibetana por baixo: esfregada bem baixinho + uma batida suave a cada respiração.
    const bowl = rubbedBowl(k, hz(C + 7), k.out, { partials: [1, 2.71], beat: 0.6, wah: 0.4 });
    singingBowl(k, hz(C + 7), k.start + 0.2, 0.04, 8);

    let prevB = -1, prevT = 0;
    let maxIn = 0.2, maxOut = 0.15; // fluxo máximo visto (ajusta sozinho a qualquer ritmo)
    return {
      breathDepth: 0,
      update(bb, t, _p, when) {
        bowl(0.02 + 0.015 * bb, when, 0.6);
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
        k.set(inVol.gain, 0.17 * fin ** 0.8 * (0.45 + 0.55 * bb), when, 0.14);
        k.set(outVol.gain, 0.15 * fout ** 0.9 * (0.35 + 0.65 * bb), when, 0.18);
        k.set(inBand.frequency, 650 + 450 * bb, when, 0.2);
        k.set(outBand.frequency, 380 + 220 * bb, when, 0.25);
      },
      phase(index, _to, when) { if (index === 0) singingBowl(k, hz(C + 7), when, 0.035, 8); },
    };
  },

  /**
   * Chuva que acalma: chuva calma caindo num lago (a única paisagem com um leve fundo de
   * ruído, porque a usuária pediu chuva de verdade — mas escuro e baixinho, nada de chiado).
   * 1) Fundo: chuva distante = ruído rosa ESCURO (passa-alta 150 Hz, passa-baixa ~1,8–2,3 kHz)
   *    com ondas lentas de volume, bem baixo por baixo das gotas.
   * 2) "Patter": muitas micro-gotinhas tonais (1,5–3,5 kHz, curtíssimas, bem baixinhas,
   *    espalhadas no estéreo) — é o que soa como chuva batendo na água.
   * 3) Gotas próximas mais claras (o "plip/plop" tonal), mais raras.
   * Respiração: um pouco mais de chuva na inspiração, mais mansa na expiração; ao longo do
   * Pulso a chuva vai acalmando. Nada áspero acima de ~4 kHz.
   */
  rain: (k) => {
    const rnd = seeded(20251213);
    const r = (a: number, b: number) => a + rnd() * (b - a);
    const spots = [-0.8, -0.5, -0.2, 0.1, 0.4, 0.7].map((x) => k.pan(x));
    const spot = () => spots[Math.floor(rnd() * spots.length)];
    // 1) Fundo de chuva distante, escuro e baixo.
    const bed = k.gain(0.07);
    const dark = k.filter("lowpass", 2000, 0.5, k.filter("lowpass", 2200, 0.5, bed));
    k.noise("pink", k.filter("highpass", 150, 0.5, dark));
    k.lfo(0.05, 0.015, bed.gain);
    // 2) Patter: micro-gotinhas tonais na superfície da água.
    let b = 0, ease = 1;
    k.every(0.025, 0.07, (when) => {
      if (rnd() > (0.5 + 0.4 * b) * ease) return; // ~10–25 por segundo
      const f = r(1500, 3500);
      k.tone(f, when + rnd() * 0.02, { dest: spot(), gain: r(0.008, 0.028), attack: 0.001, decay: r(0.012, 0.028), glideTo: f * r(1.15, 1.4), glideTime: 0.01 });
    });
    // 3) Gotas próximas, mais claras e raras.
    k.every(0.3, 0.8, (when) => {
      if (rnd() > (0.45 + 0.3 * b) * ease) return; // ~1–2 por segundo
      waterDrop(k, when + rnd() * 0.05, { deep: rnd() < 0.12, gain: 0.35, dest: spot(), rnd });
    });
    return {
      breathDepth: 0.1,
      update(bb, _t, p, when) {
        b = bb;
        ease = 1 - 0.3 * p;
        k.set(bed.gain, (0.055 + 0.03 * bb) * (1 - 0.25 * p), when, 0.5);
        k.set(dark.frequency, 1800 + 500 * bb, when, 0.5);
      },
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

  /** Descansar a vista (horizonte): sinos de vento koshi espaçados + pad aberto e macio. */
  eyes: (k) => {
    const pad = k.pad(chord(-5, 2, 9), k.out, { type: "sine", level: 0.05, cutoff: 450 });
    const notes = [72, 74, 77, 79, 81].map(hz); // afinação "ar" clara
    const dests = [k.pan(-0.7), k.pan(-0.2), k.pan(0.3), k.pan(0.7)];
    let b = 0;
    k.every(2.2, 4.5, (when) => { if (chance(0.5 + 0.4 * b)) koshi(k, when, notes, dests, 0.032); }, 0.8);
    return {
      update(bb, _t, _p, when) {
        b = bb;
        k.set(pad.filter.frequency, 380 + 300 * bb, when, 0.4);
      },
    };
  },

  /** Boa noite: celesta bem suave (cada vez mais rara) sobre um drone grave e morno. */
  sleep: (k) => {
    const pad = k.pad(chord(-12, -5, 0), k.out, { level: 0.1, cutoff: 320 });
    const notes = [67, 69, 72, 74, 76, 79].map(hz);
    const dests = [k.pan(-0.5), k.pan(0), k.pan(0.5)];
    let p = 0;
    k.every(1.4, 3, (when) => { if (chance(0.85 - 0.5 * p)) celesta(k, pick(notes), when, 0.035, pick(dests), 2.6); }, 1);
    return {
      update(b, _t, prog, when) {
        p = prog;
        k.set(pad.filter.frequency, 260 + 160 * b - 60 * prog, when, 0.4);
      },
    };
  },

  /**
   * Dor de cabeça (campo de lavanda ao entardecer): tigela de cristal grave esfregada bem
   * baixinho + gotas graves raras + base morna quase inaudível. Nada agudo; fica ainda mais
   * mansa ao longo do Pulso.
   */
  headache: (k) => {
    const bowl = rubbedBowl(k, hz(C), k.out, { partials: [1, 2.0], beat: 0.4, wah: 0.3 });
    k.pad(chord(-17, -10), k.out, { type: "sine", level: 0.03, cutoff: 250, detune: 2 });
    k.every(3.5, 7, (when) => waterDrop(k, when, { deep: true, gain: 0.35 }), 2.5);
    return {
      breathDepth: 0.1,
      update: (b, _t, p, when) => bowl((0.06 + 0.05 * b) * (1 - 0.3 * p), when, 0.6),
    };
  },

  /** Tomar água: gotas e bolhinhas no copo (mais na inspiração) + um "tim" de vidro a cada respiração. */
  hungry: (k) => {
    k.pad(chord(4, 11), k.out, { type: "sine", level: 0.025, cutoff: 500 });
    const spots = [k.pan(-0.3), k.pan(0.3)];
    let b = 0;
    k.every(0.15, 0.5, (when) => {
      if (!chance(0.25 + 0.6 * b)) return;
      if (chance(0.6)) bubble(k, when, 0.04, pick(spots));
      else waterDrop(k, when, { dest: pick(spots), gain: 0.7, deep: chance(0.25) });
    });
    return {
      update: (bb) => { b = bb; },
      phase(index, _to, when) { if (index === 0) crystalBowl(k, hz(84), when, 0.02, 2.5); },
    };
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

  /** Te animar: pad quente e animado + "fogos" tonais bem distantes (um "pum" grave e brilhinhos). */
  cheer: (k) => {
    const pad = k.pad(chord(2, 6, 9, 14), k.out, { level: 0.08, cutoff: 750 });
    k.lfo(1.66, 0.02, pad.vol.gain);
    const notes = [78, 81, 83, 86, 90].map(hz);
    const dests = [k.pan(-0.6), k.pan(0), k.pan(0.6)];
    k.every(1.8, 3.8, (when) => {
      k.tone(rand(180, 240), when, { gain: 0.12, attack: 0.004, decay: 0.3, glideTo: 90, glideTime: 0.25 });
      const n = 3 + Math.floor(rand(0, 3));
      for (let i = 0; i < n; i++) celesta(k, pick(notes), when + 0.2 + i * rand(0.08, 0.16), 0.02, pick(dests), 1.2);
    }, 1.2);
    return { update: (b, _t, _p, when) => k.set(pad.filter.frequency, 600 + 800 * b, when) };
  },

  /** Coragem (montanha): pad grave e quente que sobe ao longo do Pulso, tigela grave a cada respiração e koshi raros. */
  courage: (k) => {
    const pad = k.pad(chord(-12, -5, 0, 4), k.out, { type: "sawtooth", level: 0.05, cutoff: 260, detune: 9 });
    const notes = [60, 62, 65, 67, 69].map(hz); // koshi mais grave ("terra")
    const dests = [k.pan(-0.6), k.pan(0.6)];
    k.every(4, 7, (when) => koshi(k, when, notes, dests, 0.025), 2);
    return {
      update(b, _t, p, when) {
        k.set(pad.filter.frequency, 220 + 450 * b + 600 * p, when, 0.3);
      },
      phase(index, _to, when) { if (index === 0) singingBowl(k, hz(C - 12), when, 0.08, 8); },
    };
  },

  /** Saudades (lanternas): pad terno (menor) + gotas suaves e um sininho de vez em quando. */
  longing: (k) => {
    const pad = k.pad(chord(-3, 0, 4, 7), k.out, { level: 0.08, cutoff: 650 });
    const spots = [k.pan(-0.4), k.pan(0.4)];
    k.every(2, 4, (when) => waterDrop(k, when, { dest: pick(spots), gain: 0.45, deep: chance(0.4) }));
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
      waterDrop(k, when, { gain: 0.35, dest: r }); // "pop" do balão soltando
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

  /** Gratidão: campo à noite com grilos tonais bem baixinhos e brilhinhos de celesta. */
  gratitude: (k) => {
    k.pad(chord(-7, 0, 4), k.out, { type: "sine", level: 0.04, cutoff: 450 });
    crickets(k, 0.005);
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
        k.tone(2000, when, { gain: 0.012, attack: 0.001, decay: 0.02 }); // "tic" tonal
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

  /** Decisão (clareza): gotas d'água que vão rareando + tigela de cristal que "clareia" ao longo do Pulso. */
  decide: (k) => {
    const clarity = k.filter("lowpass", 300, 0.7);
    const bowl = rubbedBowl(k, hz(C + 12), clarity, { partials: [1, 2.0, 3.0], beat: 0.5, wah: 0.45 });
    const clear = k.pad(chord(0, 7, 12, 19), k.out, { type: "sine", level: 0, cutoff: 1200 });
    const spots = [k.pan(-0.5), k.pan(0), k.pan(0.5)];
    let p = 0;
    k.every(0.4, 1.2, (when) => { if (chance(0.75 - p * 0.6)) waterDrop(k, when, { dest: pick(spots), gain: 0.55, deep: chance(0.3) }); });
    return {
      update(b, _t, prog, when) {
        p = prog;
        k.set(clarity.frequency, 300 + 2500 * prog * prog + 150 * b, when, 0.4);
        bowl(0.08 + 0.05 * b, when, 0.5);
        k.set(clear.vol.gain, 0.05 * prog, when, 0.5);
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
};

/**
 * Ajuste de volume de cada paisagem, medido renderizando offline (todas ficam perto de
 * -28 dBFS RMS; "Dor de cabeça" um pouco mais baixa de propósito; gotas d'água — chuva e
 * copo — medidas pelo pico, já que são sons curtinhos).
 */
const LEVELS: Record<string, number> = {
  racing: 2, anxious: 0.58, panic: 0.87, angry: 0.8, overwhelmed: 1.9, breathe: 2.2, rain: 6, morning: 2,
  tired: 1.6, eyes: 2.2, sleep: 1.4, headache: 0.69, hungry: 2, low: 2, cheer: 2, courage: 2.7,
  longing: 2, selfcare: 2.3, love: 1.8, gratitude: 2.8, switch: 1.1, focus: 0.55, creative: 2.6,
  decide: 0.69, meditate: 1.03,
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
