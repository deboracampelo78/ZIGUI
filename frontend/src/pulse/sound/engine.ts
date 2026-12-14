/**
 * Motor de som ambiente do Pulso: tudo sintetizado na hora com a Web Audio API
 * (sem arquivos de áudio, funciona offline). Um único AudioContext é reaproveitado entre Pulsos.
 *
 * Cada paisagem sonora ("scape") é montada com os blocos do `Kit` (ruídos filtrados, pads,
 * sinos, estalos, gotas...) e recebe a respiração (0..1) algumas vezes por segundo.
 * Todos os tempos são em "tempo de áudio" (`when`), então a mesma paisagem pode ser
 * renderizada num OfflineAudioContext para testes.
 */

export type NoiseKind = "white" | "pink" | "brown";

/** O que uma paisagem sonora faz com a respiração. Tudo opcional. */
export interface Scape {
  /** Chamado ~10x/s: b = respiração 0..1, t = segundos do Pulso, p = progresso 0..1. */
  update?(b: number, t: number, p: number, when: number): void;
  /** Chamado quando muda a fase (inspirar/segurar/soltar). `to` = 1 enche, 0 esvazia. */
  phase?(index: number, to: number, when: number): void;
  /** Quanto o volume geral sobe/desce com a respiração (0..1). Padrão 0.25. */
  breathDepth?: number;
  /** Ajuste de volume desta paisagem (para todas soarem parecido). Padrão 1. */
  level?: number;
}
export type ScapeBuilder = (k: Kit) => Scape;

const NOISE_SECONDS = 4;
const noiseCache = new WeakMap<BaseAudioContext, Record<NoiseKind, AudioBuffer>>();

/** Ruídos (branco, rosa, marrom) criados uma vez por contexto e reaproveitados. */
function noiseBuffers(ctx: BaseAudioContext): Record<NoiseKind, AudioBuffer> {
  const cached = noiseCache.get(ctx);
  if (cached) return cached;
  const len = Math.floor(ctx.sampleRate * NOISE_SECONDS);
  const make = (fill: (data: Float32Array) => void) => {
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    fill(buf.getChannelData(0));
    return buf;
  };
  const white = make((d) => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; });
  const pink = make((d) => {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
  });
  const brown = make((d) => {
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = last * 3.5;
    }
  });
  // Emenda suave no fim do loop (evita "clique" a cada 4 s).
  for (const buf of [white, pink, brown]) {
    const d = buf.getChannelData(0);
    const fade = Math.floor(ctx.sampleRate * 0.05);
    for (let i = 0; i < fade; i++) {
      const k = i / fade;
      d[d.length - fade + i] = d[d.length - fade + i] * (1 - k) + d[i] * k;
    }
  }
  const all = { white, pink, brown };
  noiseCache.set(ctx, all);
  return all;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
/** Nota MIDI → Hz. */
export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

interface Timer { next: number; min: number; max: number; fn: (when: number) => void }

interface OneShotOpts {
  dest?: AudioNode;
  gain?: number;
  attack?: number;
  decay?: number;
  type?: OscillatorType;
}

/** Blocos de montagem das paisagens sonoras. Guarda tudo o que cria para limpar no fim. */
export class Kit {
  private sources: AudioScheduledSourceNode[] = [];
  private timers: Timer[] = [];
  /** Quando (tempo de áudio) termina cada som curto em andamento. */
  private voiceEnds: number[] = [];
  /** Máximo de sons curtos tocando ao mesmo tempo (leve no celular). */
  static MAX_VOICES = 14;

  constructor(readonly ctx: BaseAudioContext, readonly out: AudioNode, readonly start: number) {}

  gain(value: number, dest: AudioNode = this.out): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = value;
    g.connect(dest);
    return g;
  }

  filter(type: BiquadFilterType, freq: number, q = 0.7, dest: AudioNode = this.out): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    f.connect(dest);
    return f;
  }

  pan(value: number, dest: AudioNode = this.out): AudioNode {
    if (typeof this.ctx.createStereoPanner !== "function") return dest;
    const p = this.ctx.createStereoPanner();
    p.pan.value = value;
    p.connect(dest);
    return p;
  }

  /** Ruído contínuo (em loop) ligado a `dest`. */
  noise(kind: NoiseKind, dest: AudioNode, rate = 1): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = noiseBuffers(this.ctx)[kind];
    src.loop = true;
    src.playbackRate.value = rate;
    src.connect(dest);
    src.start(this.start, rand(0, NOISE_SECONDS - 0.1));
    this.sources.push(src);
    return src;
  }

  osc(type: OscillatorType, freq: number, dest: AudioNode, detune = 0): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    o.connect(dest);
    o.start(this.start);
    this.sources.push(o);
    return o;
  }

  /** Oscilador lento que soma `depth` (±) ao parâmetro. */
  lfo(rate: number, depth: number, param: AudioParam, type: OscillatorType = "sine"): OscillatorNode {
    const depthGain = this.ctx.createGain();
    depthGain.gain.value = depth;
    depthGain.connect(param);
    return this.osc(type, rate, depthGain);
  }

  /**
   * Pad: acorde com 2 osciladores levemente desafinados por nota, num filtro passa-baixa.
   * Devolve o filtro (para abrir/fechar) e o volume.
   */
  pad(freqs: number[], dest: AudioNode = this.out, { type = "triangle" as OscillatorType, detune = 7, level = 0.05, cutoff = 900, q = 0.5 } = {}) {
    const vol = this.gain(level, dest);
    const filter = this.filter("lowpass", cutoff, q, vol);
    const oscs: OscillatorNode[] = [];
    for (const f of freqs) {
      const g = this.gain(1 / freqs.length, filter);
      oscs.push(this.osc(type, f, g, -detune), this.osc(type, f, g, detune));
    }
    return { vol, filter, oscs };
  }

  /** Suaviza um parâmetro até `value` (constante de tempo `tc` segundos). */
  set(param: AudioParam, value: number, when: number, tc = 0.15): void {
    param.setTargetAtTime(value, when, tc);
  }

  /** Reserva uma "voz" de `when` até `end` (conta pelo tempo de áudio: vale também offline). */
  private claim(when: number, end: number): boolean {
    this.voiceEnds = this.voiceEnds.filter((e) => e > when);
    if (this.voiceEnds.length >= Kit.MAX_VOICES) return false;
    this.voiceEnds.push(end);
    return true;
  }

  /** Nota curta com envelope (pluck/caixinha de música). */
  tone(freq: number, when: number, { dest = this.out, gain = 0.1, attack = 0.01, decay = 1.2, type = "sine", glideTo = 0, glideTime = 0 }: OneShotOpts & { glideTo?: number; glideTime?: number } = {}): void {
    if (!this.claim(when, when + attack + decay)) return;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(gain, when + attack);
    env.gain.setTargetAtTime(0, when + attack, decay / 4);
    env.connect(dest);
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, when);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, when + (glideTime || attack + decay * 0.5));
    o.connect(env);
    o.start(when);
    o.stop(when + attack + decay + 0.1);
    o.onended = () => { o.disconnect(); env.disconnect(); };
  }

  /** Sino: soma de parciais inarmônicas com decaimentos diferentes (sino / tigela / chime). */
  bell(freq: number, when: number, { dest = this.out, gain = 0.08, decay = 3, partials = [1, 2.76, 5.4], attack = 0.004 }: OneShotOpts & { partials?: number[] } = {}): void {
    partials.forEach((ratio, i) => {
      const f = freq * ratio;
      if (f > 6000) return; // nada de agudos ásperos
      this.tone(f, when, { dest, gain: gain / (1 + i * 1.4), attack, decay: decay / (1 + i * 0.6) });
    });
  }

  /** Rajada curta de ruído filtrado (estalo, gota, onda, "pop"). */
  burst(when: number, { dest = this.out, gain = 0.1, attack = 0.002, decay = 0.05, freq = 1500, q = 1, type = "bandpass" as BiquadFilterType, kind = "white" as NoiseKind, glideTo = 0 } = {}): void {
    if (!this.claim(when, when + attack + decay * 1.5)) return;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(gain, when + attack);
    env.gain.setTargetAtTime(0, when + attack, decay / 3);
    env.connect(dest);
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, when);
    if (glideTo) f.frequency.exponentialRampToValueAtTime(glideTo, when + attack + decay);
    f.Q.value = q;
    f.connect(env);
    const src = this.ctx.createBufferSource();
    src.buffer = noiseBuffers(this.ctx)[kind];
    src.connect(f);
    src.start(when, rand(0, NOISE_SECONDS - 1));
    src.stop(when + attack + decay * 1.5 + 0.05);
    src.onended = () => { src.disconnect(); f.disconnect(); env.disconnect(); };
  }

  /** Piado curto (passarinho sintético): seno com glissando. */
  chirp(when: number, from: number, to: number, dur: number, gain: number, dest: AudioNode = this.out): void {
    if (!this.claim(when, when + dur)) return;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(gain, when + dur * 0.25);
    env.gain.linearRampToValueAtTime(0, when + dur);
    env.connect(dest);
    const o = this.ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(from, when);
    o.frequency.exponentialRampToValueAtTime(to, when + dur);
    o.connect(env);
    o.start(when);
    o.stop(when + dur + 0.02);
    o.onended = () => { o.disconnect(); env.disconnect(); };
  }

  /** Repete `fn(when)` em intervalos aleatórios entre `min` e `max` segundos. */
  every(min: number, max: number, fn: (when: number) => void, firstDelay = rand(min, max)): void {
    this.timers.push({ next: this.start + firstDelay, min, max, fn });
  }

  /** Dispara os eventos que caem até `now + lookahead`. */
  tick(now: number, lookahead = 0.25): void {
    for (const tm of this.timers) {
      if (tm.next < now - 0.5) tm.next = now + rand(0, tm.max); // voltou de uma pausa
      let guard = 0;
      while (tm.next < now + lookahead && guard++ < 16) {
        tm.fn(Math.max(tm.next, now));
        tm.next += rand(tm.min, tm.max);
      }
    }
  }

  stop(at: number): void {
    for (const s of this.sources) {
      try { s.stop(at); } catch { /* já parado */ }
      s.onended = () => s.disconnect();
    }
    this.sources = [];
    this.timers = [];
  }
}

/** Uma paisagem sonora tocando: barramento → respiração → fade → saída. */
export class Session {
  readonly kit: Kit;
  private scape: Scape;
  private breathGain: GainNode;
  private fade: GainNode;
  private depth: number;
  private disposed = false;
  private lastPhase = -1;

  constructor(readonly ctx: BaseAudioContext, dest: AudioNode, builder: ScapeBuilder, at = ctx.currentTime) {
    this.fade = ctx.createGain();
    this.fade.gain.value = 0;
    this.fade.connect(dest);
    this.breathGain = ctx.createGain();
    this.breathGain.connect(this.fade);
    const bus = ctx.createGain();
    bus.connect(this.breathGain);
    this.kit = new Kit(ctx, bus, at);
    this.scape = builder(this.kit);
    this.depth = this.scape.breathDepth ?? 0.25;
    bus.gain.value = this.scape.level ?? 1;
    this.breathGain.gain.value = 1 - this.depth;
  }

  /** Avança a paisagem: respiração b (0..1), segundo t, progresso p, no tempo de áudio `when`. */
  step(b: number, t: number, p: number, phaseIndex: number, phaseTo: number, when = this.ctx.currentTime): void {
    if (this.disposed) return;
    if (phaseIndex !== this.lastPhase) {
      if (this.lastPhase !== -1) this.scape.phase?.(phaseIndex, phaseTo, when);
      this.lastPhase = phaseIndex;
    }
    this.scape.update?.(b, t, p, when);
    this.breathGain.gain.setTargetAtTime(1 - this.depth + this.depth * b, when, 0.2);
    this.kit.tick(when);
  }

  /** Volume desta sessão até `value` em ~`seconds`. */
  fadeTo(value: number, seconds: number, when = this.ctx.currentTime): void {
    if (this.disposed) return;
    const g = this.fade.gain;
    g.cancelScheduledValues(when);
    g.setValueAtTime(g.value, when);
    g.setTargetAtTime(value, when, Math.max(0.02, seconds / 4));
  }

  /** Para tudo (com um fade curto) e solta os nós. */
  dispose(): void {
    if (this.disposed) return;
    this.fadeTo(0, 0.3);
    this.disposed = true;
    const end = this.ctx.currentTime + 0.45;
    this.kit.stop(end);
    const fade = this.fade;
    setTimeout(() => fade.disconnect(), 700);
  }
}

/* ---------- Contexto único (tempo real) ---------- */

interface Shared { ctx: AudioContext; input: GainNode }
let shared: Shared | null = null;
let activeCount = 0;
let suspendTimer: ReturnType<typeof setTimeout> | undefined;

/** Volume geral (antes do limitador). */
export const MASTER_VOLUME = 0.35;

/** O AudioContext compartilhado (criado na primeira vez). `null` se o navegador não tem Web Audio. */
export function sharedAudio(): Shared | null {
  if (shared) return shared;
  const Ctor: typeof AudioContext | undefined =
    typeof window === "undefined" ? undefined : window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    const ctx = new Ctor({ latencyHint: "playback" });
    shared = { ctx, input: masterChain(ctx) };
    // App em segundo plano: silencia (e economiza bateria); ao voltar, retoma se havia som.
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) void ctx.suspend().catch(() => undefined);
      else if (activeCount > 0) void ctx.resume().catch(() => undefined);
    });
  } catch {
    return null;
  }
  return shared;
}

/** Volume geral → corta agudos ásperos → limitador suave → saída. */
export function masterChain(ctx: BaseAudioContext): GainNode {
  const input = ctx.createGain();
  input.gain.value = MASTER_VOLUME;
  const tame = ctx.createBiquadFilter();
  tame.type = "lowpass";
  tame.frequency.value = 7500;
  tame.Q.value = 0.5;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -18;
  limiter.knee.value = 12;
  limiter.ratio.value = 4;
  limiter.attack.value = 0.01;
  limiter.release.value = 0.3;
  input.connect(tame).connect(limiter).connect(ctx.destination);
  return input;
}

/** Marca uma sessão como tocando (ou não). Sem nenhuma tocando por um tempo, o contexto dorme (bateria). */
export function setAudible(on: boolean, sleepAfter = 2.5): void {
  const s = shared;
  if (!s) return;
  activeCount = Math.max(0, activeCount + (on ? 1 : -1));
  clearTimeout(suspendTimer);
  if (activeCount > 0) {
    if (s.ctx.state !== "running") void s.ctx.resume().catch(() => undefined);
  } else {
    suspendTimer = setTimeout(() => {
      if (activeCount === 0 && s.ctx.state === "running") void s.ctx.suspend().catch(() => undefined);
    }, sleepAfter * 1000);
  }
}
