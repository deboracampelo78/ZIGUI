/**
 * Registro dos Pulsos: cada situação tem o SEU Pulso (um visual exclusivo).
 * O desenho de cada um fica em pulse/draw/, separado por grupo.
 */
import { anchor, bubble, constellation, ember, thread, tide } from "./draw/calm";
import { rain, glass, fog, horizon, night, recharge, sunrise } from "./draw/body";
import { sunriseField, sunriseLake, sunriseSea } from "./draw/morning";
import { nightAurora, nightCabin, nightSea } from "./draw/night";
import { careBubbles, careLetter, careSand } from "./draw/care";
import { joyButterflies, joyKites, joyRainbow } from "./draw/joy";
import type { Draw } from "./draw/core";
import type { PostFx } from "./draw/post";
import { bloom, fireflies, fireworks, heart, hug, lanterns, mountain } from "./draw/feelings";
import { clarity, kaleidoscope, lens, mandala, neon } from "./draw/mind";

export type { Frame } from "./draw/core";

export interface Visual {
  id: string;
  name: string;
  draw: Draw;
  /** Ajuste do acabamento de cinema deste Pulso (padrões em draw/post.ts). */
  fx?: PostFx;
}

const list: Visual[] = [
  { id: "thread", name: "Fio", draw: thread },
  { id: "tide", name: "Maré", draw: tide },
  { id: "anchor", name: "Pena", draw: anchor },
  { id: "constellation", name: "Constelação", draw: constellation },
  { id: "ember", name: "Fogueira", draw: ember },
  { id: "bubble", name: "Bolha", draw: bubble },
  { id: "sunrise", name: "Montanhas", draw: sunrise },
  { id: "sunriseSea", name: "Mar", draw: sunriseSea },
  { id: "sunriseField", name: "Girassóis", draw: sunriseField },
  { id: "sunriseLake", name: "Lago", draw: sunriseLake },
  { id: "recharge", name: "Recarga", draw: recharge },
  { id: "fog", name: "Lavanda", draw: fog },
  { id: "rain", name: "Chuva", draw: rain },
  { id: "glass", name: "Copo d'água", draw: glass },
  { id: "horizon", name: "Horizonte", draw: horizon, fx: { bokeh: 0.3 } },
  { id: "night", name: "Estrelas", draw: night, fx: { bokeh: 0.3 } },
  { id: "nightSea", name: "Lua no mar", draw: nightSea, fx: { bokeh: 0.3 } },
  { id: "nightCabin", name: "Chalé", draw: nightCabin, fx: { bokeh: 0.3 } },
  { id: "nightAurora", name: "Aurora", draw: nightAurora, fx: { bokeh: 0.3 } },
  { id: "bloom", name: "Flor", draw: bloom },
  { id: "joyRainbow", name: "Arco-íris", draw: joyRainbow },
  { id: "joyKites", name: "Pipas", draw: joyKites },
  { id: "joyButterflies", name: "Borboletas", draw: joyButterflies },
  { id: "lanterns", name: "Lanternas", draw: lanterns },
  { id: "hug", name: "Balões", draw: hug },
  { id: "careBubbles", name: "Bolhas", draw: careBubbles },
  { id: "careSand", name: "Areia", draw: careSand },
  { id: "careLetter", name: "Cartinha", draw: careLetter },
  { id: "heart", name: "Coração", draw: heart },
  { id: "fireflies", name: "Vaga-lumes", draw: fireflies },
  { id: "fireworks", name: "Fogos", draw: fireworks },
  { id: "mountain", name: "Montanha", draw: mountain },
  { id: "neon", name: "Neon", draw: neon },
  { id: "lens", name: "Foco", draw: lens },
  { id: "kaleidoscope", name: "Caleidoscópio", draw: kaleidoscope },
  { id: "clarity", name: "Clareza", draw: clarity },
  { id: "mandala", name: "Mandala sagrada", draw: mandala },
];

export const VISUALS: Record<string, Visual> = Object.fromEntries(list.map((v) => [v.id, v]));
