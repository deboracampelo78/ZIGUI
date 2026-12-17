/**
 * Situações do ZIGUI. Cada uma tem o SEU Pulso: um visual exclusivo, um ritmo de respiração,
 * frases próprias e uma paleta de cores para a pessoa escolher (a 1ª é a padrão).
 */
import type { ZiguiCheckin, ZiguiState } from "./api";
import { exhale, hold, inhale, RHYTHMS, rhythm, type Rhythm } from "./pulse/rhythms";

export type GroupId = "calm" | "body" | "feelings" | "mind";

export const GROUPS: { id: GroupId; label: string; emoji: string }[] = [
  { id: "calm", label: "Acalmar", emoji: "🌊" },
  { id: "body", label: "Corpo", emoji: "🌿" },
  { id: "feelings", label: "Sentimentos", emoji: "💛" },
  { id: "mind", label: "Foco & mente", emoji: "✨" },
];

export interface StateConfig {
  id: ZiguiState;
  group: GroupId;
  label: string;
  hint: string; // nome do Pulso / o que ele faz
  visual: string; // id em pulse/visuals.ts (exclusivo desta situação)
  scenes?: string[]; // outras cenas que a pessoa pode escolher (a 1ª é a padrão = visual)
  rhythm: Rhythm;
  colors: number[]; // matizes oferecidos (o 1º é o padrão)
  tint?: number; // cor do botão na tela inicial (padrão: colors[0])
  closing: string; // frase de despedida que aparece sobre a cena quando o Pulso termina
  note?: string; // recado gentil no final (cuidados / onde buscar ajuda)
  icon: string; // path SVG 26x20
}

export const STATES: StateConfig[] = [
  // ---------- Acalmar ----------
  {
    id: "racing", group: "calm", label: "Desacelerar", hint: "Fio · desacelerar",
    closing: "Fique calmo e tranquilo(a).",
    visual: "thread", rhythm: RHYTHMS.calm, colors: [262, 200, 320, 160, 30],
    icon: "M3 14 L7 6 L11 14 L15 6 L19 14 L23 6",
  },
  {
    id: "anxious", group: "calm", label: "Ansiedade", hint: "Maré · acalmar",
    closing: "Fique em paz e leve.",
    visual: "tide", rhythm: RHYTHMS.calm, colors: [186, 215, 255, 150, 330],
    icon: "M2 12 C 5 8, 8 8, 10 12 S 15 16, 18 12 S 22 8, 24 12",
  },
  {
    id: "panic", group: "calm", label: "Acalmar a mente", hint: "Pena · desacelerar",
    closing: "Está tudo bem. Você está seguro(a).",
    visual: "anchor", rhythm: RHYTHMS.sigh, colors: [205, 185, 225, 160],
    icon: "M19 3 C11 4, 7 10, 7 17 M7 17 C12 16, 17 12, 19 3 M9 13 L13 11 M10 9.5 L15 7.5",
    note: "Isso passa. Se as crises forem frequentes, vale conversar com um profissional de saúde. Em emergência, ligue 192 (SAMU).",
  },
  {
    id: "angry", group: "calm", label: "Acabar com a irritação", hint: "Fogueira · acalmar o fogo",
    closing: "O fogo se acalmou. Siga em paz.",
    visual: "ember", rhythm: RHYTHMS.cool, colors: [205, 175, 250, 280], tint: 8,
    icon: "M13 18 C7 18, 7 11, 11 8 C11 11, 13 11, 13 9 C13 6, 15 4, 16 3 C17 8, 20 10, 19 14 C18 17, 16 18, 13 18 Z",
  },
  {
    id: "overwhelmed", group: "calm", label: "Limpar a alma", hint: "Constelação · organizar",
    closing: "Alma limpa, coração leve.",
    visual: "constellation", rhythm: RHYTHMS.calm, colors: [236, 190, 290, 40],
    icon: "M5 5 L9 9 M21 4 L16 9 M4 16 L9 12 M22 16 L17 12 M11 10 a2 2 0 1 0 4 0 a2 2 0 1 0 -4 0",
  },
  {
    id: "breathe", group: "calm", label: "Respirar", hint: "Bolha · só respirar",
    closing: "Respire fundo e siga leve.",
    visual: "bubble",
    rhythm: rhythm("coherent", "Coerência cardíaca · 5–5", inhale(5), exhale(5)),
    colors: [195, 270, 330, 150, 45],
    icon: "M13 17 a6 6 0 1 0 0 -12 a6 6 0 1 0 0 12 M10 9 a2 1 -40 1 0 2 -1",
  },
  {
    id: "rain", group: "calm", label: "Chuva que acalma", hint: "Chuva · acalmar a alma",
    closing: "Deixe a chuva levar o que pesa.",
    visual: "rain",
    rhythm: rhythm("rain", "Respiração da chuva · 4–6",
      inhale(4, "Inspire o cheiro da chuva…"), exhale(6, "Solte… deixe a chuva lavar…")),
    colors: [210, 190, 240, 165, 280],
    icon: "M7 11 A4 4 0 0 1 9 4 A5 5 0 0 1 18 5 A3.5 3.5 0 0 1 19 11 Z M9 14 L8 17 M13 14 L12 17 M17 14 L16 17",
  },

  // ---------- Corpo ----------
  {
    id: "morning", group: "body", label: "Bom dia", hint: "Nascer do sol · despertar",
    closing: "Bom dia! Que seu dia seja lindo.",
    visual: "sunrise", scenes: ["sunrise", "sunriseSea", "sunriseField", "sunriseLake"],
    rhythm: rhythm("morning", "Despertar · 4–4",
      inhale(4, "Inspire o dia novo…"), exhale(4, "Solte devagar…")),
    colors: [34, 15, 350, 50],
    icon: "M3 16 H23 M7 16 A6 6 0 0 1 19 16 M13 4 V7 M5 8 L7 10 M21 8 L19 10",
  },
  {
    id: "tired", group: "body", label: "Recarregar energias", hint: "Recarga · recarregar",
    closing: "Energias renovadas. Vá com tudo!",
    visual: "recharge",
    rhythm: rhythm("recharge", "Respiração de recarga · 4–2–4",
      inhale(4, "Inspire… carregando…"), hold(2, 1, "Segure a energia…"), exhale(4, "Solte o cansaço…")),
    colors: [150, 190, 95, 45, 280],
    icon: "M3 5 H19 V15 H3 Z M19 8 H22 V12 H19 M6 8 V12 M9.5 8 V12 M13 8 V12",
  },
  {
    id: "eyes", group: "body", label: "Descansar a vista", hint: "Horizonte · olhar longe",
    closing: "Olhos descansados, mente clara.",
    visual: "horizon",
    rhythm: rhythm("eyes", "Descanso visual · 4–6",
      inhale(4, "Inspire… olhe para longe…"), exhale(6, "Solte… pisque devagar…")),
    colors: [140, 170, 100, 200],
    icon: "M2 10 C6 4, 20 4, 24 10 C20 16, 6 16, 2 10 Z M13 12 a2 2 0 1 0 0 -4 a2 2 0 1 0 0 4",
    note: "Regra 20-20-20: a cada 20 minutos de tela, olhe para algo a uns 6 metros por 20 segundos.",
  },
  {
    id: "sleep", group: "body", label: "Boa noite", hint: "Noite · desligar",
    closing: "Boa noite. Durma bem e sonhe bonito.",
    visual: "night", scenes: ["night", "nightSea", "nightCabin", "nightAurora"],
    rhythm: rhythm("478", "Respiração 4–7–8",
      inhale(4, "Inspire pelo nariz…"), hold(7, 1, "Segure suavemente…"),
      exhale(8, "Solte pela boca… deixe o corpo pesar…")),
    colors: [230, 260, 200, 290],
    icon: "M17 4 A8 8 0 1 0 22 14 A6 6 0 1 1 17 4 Z",
    note: "Boa noite. Deixe o celular longe da cama e diminua as luzes do ambiente.",
  },
  {
    id: "headache", group: "body", label: "Aliviar dor de cabeça", hint: "Lavanda · aliviar a dor",
    closing: "Que a dor vá embora devagar.",
    visual: "fog", rhythm: RHYTHMS.calm, colors: [222, 190, 260, 150],
    icon: "M13 18 V7 M13 7 a1.3 1.8 0 1 1 0.01 0 M13 10 L11 9 M13 10 L15 9 M13 13 L11 12 M13 13 L15 12 M8 18 V11 M8 11 L7 10 M8 13 L7 12 M18 18 V11 M18 11 L19 10 M18 13 L19 12",
    note: "Beba um copo d’água e descanse os olhos da tela. Se a dor for muito forte, diferente do normal ou não passar, procure atendimento médico.",
  },
  {
    id: "hungry", group: "body", label: "Tomar água", hint: "Copo d'água · refrescar",
    closing: "Refrescado(a) e pronto(a) para seguir.",
    visual: "glass",
    rhythm: rhythm("refresh", "Respiração refrescante · 4–6",
      inhale(4, "Inspire… sinta o frescor…"), exhale(6, "Solte devagar… gole a gole…")),
    colors: [196, 170, 230, 140],
    icon: "M8 3 H18 L16.5 18 H9.5 Z M8.6 8 H17.4",
    note: "Água ajuda a manter o foco e a disposição. Que tal encher o copo agora, antes da próxima tarefa?",
  },

  // ---------- Sentimentos ----------
  {
    id: "low", group: "feelings", label: "Te alegrar", hint: "Flor · brotar devagar",
    closing: "Sorria: o dia ainda pode ser lindo.",
    visual: "bloom", scenes: ["bloom", "joyRainbow", "joyKites", "joyButterflies"],
    rhythm: RHYTHMS.balance, colors: [335, 280, 20, 190, 50],
    icon: "M13 18 V10 M13 12 C9 12, 7 9, 7 6 C10 6, 13 8, 13 12 M13 10 C13 7, 16 5, 19 5 C19 8, 16 10, 13 10",
    note: "Se o desânimo estiver pesado há dias, conversar ajuda. CVV: ligue 188, 24h e gratuito, ou acesse cvv.org.br.",
  },
  {
    id: "cheer", group: "feelings", label: "Te animar", hint: "Fogos · energia",
    closing: "Bora! Você consegue.",
    visual: "fireworks",
    rhythm: rhythm("energize", "Respiração energizante · 3–3",
      inhale(3, "Inspire fundo!"), exhale(3, "Solte com vontade!")),
    colors: [320, 45, 190, 270, 0],
    icon: "M13 3 V7 M13 13 V17 M3 10 H7 M19 10 H23 M6 4 L8 6 M18 14 L20 16 M20 4 L18 6 M8 14 L6 16",
  },
  {
    id: "courage", group: "feelings", label: "Coragem", hint: "Montanha · subir",
    closing: "Você é mais forte do que imagina.",
    visual: "mountain",
    rhythm: rhythm("courage", "Respiração de força · 4–2–4",
      inhale(4, "Inspire… encha o peito…"), hold(2, 1, "Segure… sinta sua força…"), exhale(4, "Solte… você consegue.")),
    colors: [30, 350, 200, 270],
    icon: "M2 18 L10 6 L14 12 L17 8 L24 18 Z M10 6 L10 2 L13 3 L10 4",
  },
  {
    id: "longing", group: "feelings", label: "Saudades", hint: "Lanternas · lembrar",
    closing: "Quem a gente ama mora no coração.",
    visual: "lanterns",
    rhythm: rhythm("longing", "Respiração afetuosa · 4–6",
      inhale(4, "Inspire… lembre com carinho…"), exhale(6, "Solte… deixe a lanterna subir…")),
    colors: [28, 345, 50, 200],
    icon: "M9 5 H17 L18 13 H8 Z M11 13 V15 H15 V13 M13 5 V3",
    note: "Saudade é amor que ficou. Se fizer sentido, que tal mandar uma mensagem para essa pessoa hoje?",
  },
  {
    id: "selfcare", group: "feelings", label: "Carinho", hint: "Balões · palavras de carinho",
    closing: "Você merece todo o carinho do mundo.",
    visual: "hug", scenes: ["hug", "careBubbles", "careSand", "careLetter"],
    rhythm: rhythm("selfcare", "Autocompaixão · 5–5",
      inhale(5, "Inspire… mão no peito…"), exhale(5, "Solte… você está fazendo o seu melhor.")),
    colors: [345, 15, 290, 190],
    icon: "M10 3 C6.5 3, 5 6, 5 8 C5 11, 8 13, 10 14 C12 13, 15 11, 15 8 C15 6, 13.5 3, 10 3 Z M10 14 C9 16, 11 17, 10 19 M18 6 C16 6, 15 7.5, 15.5 9 M18 6 C20 6, 21.5 7.5, 21 9.5 C20.5 11, 19 12, 18 12.5 C17.5 12, 16 11, 15.5 9.5 M18 12.5 C17.5 14, 19 15, 18 17",
  },
  {
    id: "love", group: "feelings", label: "Te amo", hint: "Coração · amor",
    closing: "Você é muito amado(a).",
    visual: "heart",
    rhythm: rhythm("love", "Respiração do coração · 5–5",
      inhale(5, "Inspire… pense em quem você ama…"), exhale(5, "Solte… envie esse carinho.")),
    colors: [20, 345, 45, 300],
    icon: "M13 17 C5 11, 6 5, 10 5 C12 5, 13 7, 13 7 C13 7, 14 5, 16 5 C20 5, 21 11, 13 17 Z",
  },
  {
    id: "gratitude", group: "feelings", label: "Gratidão", hint: "Vaga-lumes · agradecer",
    closing: "Obrigado(a) por tudo de bom.",
    visual: "fireflies",
    rhythm: rhythm("gratitude", "Respiração de gratidão · 4–6",
      inhale(4, "Inspire… pense em algo bom…"), exhale(6, "Solte… agradeça por isso.")),
    colors: [65, 45, 170, 300],
    icon: "M13 8 a2 2 0 1 0 0.01 0 M6 13 a1.5 1.5 0 1 0 0.01 0 M20 12 a1.5 1.5 0 1 0 0.01 0 M3 18 H23",
  },

  // ---------- Foco & mente ----------
  {
    id: "switch", group: "mind", label: "Mudança de tarefa", hint: "Neon · zerar",
    closing: "Mente zerada. Próximo passo!",
    visual: "neon", rhythm: RHYTHMS.box, colors: [292, 190, 330, 60, 140],
    icon: "M4 7 H19 L16 4 M22 13 H7 L10 16",
  },
  {
    id: "focus", group: "mind", label: "Foco", hint: "Foco · convergir",
    closing: "Foco total. Você consegue.",
    visual: "lens",
    rhythm: rhythm("triangle", "Respiração triangular · 4–4–4",
      inhale(4, "Inspire…"), hold(4, 1, "Segure… mire num ponto…"), exhale(4, "Solte… só uma coisa agora.")),
    colors: [175, 215, 45, 300],
    icon: "M13 16 a6 6 0 1 0 0 -12 a6 6 0 1 0 0 12 M13 12 a2 2 0 1 0 0 -4 a2 2 0 1 0 0 4",
  },
  {
    id: "creative", group: "mind", label: "Criatividade", hint: "Caleidoscópio · criar",
    closing: "Deixe as ideias fluírem.",
    visual: "kaleidoscope", rhythm: RHYTHMS.balance, colors: [280, 20, 170, 50],
    icon: "M13 2 L15 8 L21 8 L16 12 L18 18 L13 14 L8 18 L10 12 L5 8 L11 8 Z",
  },
  {
    id: "decide", group: "mind", label: "Decisão", hint: "Clareza · assentar",
    closing: "Confie em você. Você sabe o caminho.",
    visual: "clarity",
    rhythm: rhythm("decide", "Expiração longa · 4–6",
      inhale(4, "Inspire…"), exhale(6, "Solte… deixe assentar…")),
    colors: [190, 160, 220, 40],
    icon: "M13 18 V10 M13 10 L7 4 M13 10 L19 4",
  },
  {
    id: "meditate", group: "mind", label: "Meditação", hint: "Mandala sagrada · presença",
    closing: "Fique presente. Fique em paz.",
    visual: "mandala",
    rhythm: rhythm("mindful", "Respiração consciente · 4–2–6",
      inhale(4, "Inspire… perceba o ar…"), hold(2, 1, "Pausa…"), exhale(6, "Solte… apenas observe.")),
    colors: [42, 280, 190, 330],
    icon: "M13 4 a2 2 0 1 0 0.01 0 M7 17 C7 12, 19 12, 19 17 M4 18 H22 M9 13 L6 15 M17 13 L20 15",
  },
];

export const stateConfig = (id: ZiguiState | null) => STATES.find((s) => s.id === id) ?? null;

/** Para quem vai ao Pulso sem escolher: "Respirar". */
export const DEFAULT_PULSE_STATE: ZiguiState = "breathe";

export function pathFor(state: ZiguiState): string {
  return `/pulso?estado=${state}`;
}

export function parseState(value: string | null): ZiguiState | null {
  return STATES.some((s) => s.id === value) ? (value as ZiguiState) : null;
}

/** Sorteia uma situação diferente da última sorteada. */
export function surprise(last?: ZiguiState | null): StateConfig {
  const options = STATES.filter((s) => s.id !== last);
  return options[Math.floor(Math.random() * options.length)];
}

export const swatch = (hue: number) => `hsl(${hue} 75% 62%)`;

/** Duração (s) da troca suave de uma cor para a próxima. */
const HUE_FADE = 2.5;

/**
 * Cor do Pulso no instante t: começa na cor principal e passa, sozinha, por todas as
 * cores da situação ao longo do respiro (cada uma fica um trecho igual do tempo).
 * Devolve [cor anterior, cor atual, quanto da atual já apareceu (0..1)].
 */
export function hueBlend(colors: number[], t: number, total: number): [number, number, number] {
  if (colors.length < 2 || total <= 0) return [colors[0], colors[0], 1];
  const seg = total / colors.length;
  const i = Math.min(colors.length - 1, Math.floor(Math.max(0, t) / seg));
  if (i === 0) return [colors[0], colors[0], 1];
  const k = Math.min(1, (t - i * seg) / Math.min(HUE_FADE, seg * 0.5));
  const m = k * k * (3 - 2 * k); // começa e termina devagar
  return [colors[i - 1], colors[i], m];
}

export const CHECKINS: { id: ZiguiCheckin; label: string; reply: string }[] = [
  { id: "lighter", label: "Mais leve", reply: "Que bom. Leve essa calma para a próxima tarefa." },
  { id: "same", label: "Igual", reply: "Tudo bem. Às vezes um segundo ZIGUI ajuda — ou só um copo d’água." },
  { id: "ready", label: "Pronto para seguir", reply: "Bora. Contexto limpo, próximo passo." },
];

/** Cenas que a pessoa pode escolher nesta situação (a 1ª é a padrão). */
export const scenesOf = (config: StateConfig): string[] => config.scenes ?? [config.visual];

/** Parâmetro da URL com a cena escolhida antes de abrir o ZIGUI. */
export const SCENE_PARAM = "cena";

const sceneKey = (state: string) => `zigui:v1:scene:${state}`;

/** Última cena escolhida para esta situação (lembrada neste aparelho). */
export function savedScene(state: string, scenes: string[]): string {
  try {
    const v = window.localStorage.getItem(sceneKey(state));
    if (v && scenes.includes(v)) return v;
  } catch {
    /* sem localStorage */
  }
  return scenes[0];
}

export function saveScene(state: string, id: string) {
  try {
    window.localStorage.setItem(sceneKey(state), id);
  } catch {
    /* ignore */
  }
}
