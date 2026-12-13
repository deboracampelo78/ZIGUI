/**
 * Enviar um ZIGUI para alguém: monta o link (abre direto aquele Pulso, sem login) e a mensagem.
 * `presente=1` faz quem recebe ver uma tela de boas-vindas antes de começar.
 */
import type { StateConfig } from "./zigui";

export const GIFT_PARAM = "presente";

export interface ShareContent {
  url: string;
  title: string;
  text: string; // mensagem sem o link
  message: string; // mensagem completa, com o link
}

export function shareContent(config: StateConfig): ShareContent {
  const url = `${window.location.origin}/pulso?estado=${config.id}&${GIFT_PARAM}=1`;
  const title = `ZIGUI · ${config.label}`;
  const text = `Te enviei um ZIGUI 💜 "${config.label}": 1 minutinho de respiro guiado. Abre aqui:`;
  return { url, title, text, message: `${text} ${url}` };
}

export interface ShareChannel {
  id: "whatsapp" | "teams" | "email";
  label: string;
  href: (c: ShareContent) => string;
}

const enc = encodeURIComponent;

export const CHANNELS: ShareChannel[] = [
  { id: "whatsapp", label: "WhatsApp", href: (c) => `https://wa.me/?text=${enc(c.message)}` },
  {
    id: "teams",
    label: "Teams",
    href: (c) => `https://teams.microsoft.com/share?href=${enc(c.url)}&msgText=${enc(c.text)}&preview=true`,
  },
  { id: "email", label: "E-mail", href: (c) => `mailto:?subject=${enc(c.title)}&body=${enc(c.message)}` },
];

/** Compartilhamento do próprio aparelho (no celular mostra todos os apps). */
export const canNativeShare = () => typeof navigator !== "undefined" && typeof navigator.share === "function";

export async function nativeShare(c: ShareContent): Promise<boolean> {
  try {
    await navigator.share({ title: c.title, text: c.text, url: c.url });
    return true;
  } catch {
    return false; // cancelado ou não suportado
  }
}

export async function copyLink(c: ShareContent): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(c.message);
    return true;
  } catch {
    return false;
  }
}
