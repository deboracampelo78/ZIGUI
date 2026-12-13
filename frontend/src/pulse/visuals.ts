/**
 * Registro dos Pulsos: cada situação tem o SEU Pulso (um visual exclusivo).
 * O desenho de cada um fica em pulse/draw/, separado por grupo.
 */
import { anchor, bubble, constellation, ember, thread, tide } from "./draw/calm";
import { drops, fog, horizon, night, recharge, sunrise } from "./draw/body";
import type { Draw } from "./draw/core";
import { bloom, embrace, fireflies, fireworks, lanterns, mountain } from "./draw/feelings";
import { clarity, kaleidoscope, lens, mandala, neon } from "./draw/mind";

export type { Frame } from "./draw/core";

export interface Visual {
  id: string;
  name: string;
  draw: Draw;
}

const list: Visual[] = [
  { id: "thread", name: "Fio", draw: thread },
  { id: "tide", name: "Maré", draw: tide },
  { id: "anchor", name: "Âncora", draw: anchor },
  { id: "constellation", name: "Constelação", draw: constellation },
  { id: "ember", name: "Brasa", draw: ember },
  { id: "bubble", name: "Bolha", draw: bubble },
  { id: "sunrise", name: "Nascer do sol", draw: sunrise },
  { id: "recharge", name: "Recarga", draw: recharge },
  { id: "fog", name: "Buraco negro", draw: fog },
  { id: "drops", name: "Gotas", draw: drops },
  { id: "horizon", name: "Horizonte", draw: horizon },
  { id: "night", name: "Noite", draw: night },
  { id: "bloom", name: "Flor", draw: bloom },
  { id: "lanterns", name: "Lanternas", draw: lanterns },
  { id: "embrace", name: "Abraço", draw: embrace },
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
