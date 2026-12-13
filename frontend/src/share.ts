/**
 * Enviar um ZIGUI para alguém: monta o link curto (/z/<situação>, abre direto aquele Pulso,
 * sem login, com boas-vindas) e a mensagem.
 */
import type { StateConfig } from "./zigui";

export const GIFT_PARAM = "presente";

export interface ShareContent {
  url: string;
  title: string;
  linkName: string; // texto do link clicável (ex.: "▶ Quero meditar")
  text: string; // mensagem sem o link
  message: string; // mensagem completa, com o link
}

export function shareContent(config: StateConfig): ShareContent {
  const url = `${window.location.origin}/z/${config.id}`;
  const title = `ZIGUI · ${config.label}`;
  const text = `Te enviei um ZIGUI 🧘 "${config.label}": meio minutinho de respiro guiado.`;
  return { url, title, linkName: `▶ ${config.label}`, text, message: `${text} ${url}` };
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
    // Janela "Compartilhar no Teams": escolhe a pessoa, grupo ou canal e envia direto.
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

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Copia a mensagem. Onde dá para colar texto formatado (Teams, Outlook, Gmail…) vira um link
 * clicável com o nome do ZIGUI, sem a URL aparecendo; nos outros, cola o texto com o link curto.
 */
export async function copyMessage(c: ShareContent): Promise<boolean> {
  // Só o nome do ZIGUI aparece, clicável: "Te enviei um ZIGUI 🧘 ▶ Quero meditar · meio minutinho…"
  const html =
    `Te enviei um ZIGUI 🧘 <a href="${escapeHtml(c.url)}"><b>${escapeHtml(c.linkName)}</b></a>` +
    ` · meio minutinho de respiro guiado.`;
  try {
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([c.message], { type: "text/plain" }),
        }),
      ]);
      return true;
    }
  } catch {
    /* tenta só texto */
  }
  try {
    await navigator.clipboard.writeText(c.message);
    return true;
  } catch {
    return false;
  }
}
