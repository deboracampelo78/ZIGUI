/**
 * "Baixar no celular": instalação do PWA.
 *
 * - Android/Chrome/Edge: o navegador avisa (evento `beforeinstallprompt`) que dá para instalar;
 *   guardamos esse aviso e, ao tocar no botão, abrimos a janela nativa "Instalar app".
 * - iPhone/iPad: não existe essa janela; mostramos o passo a passo (Compartilhar → Tela de Início).
 * - Computador: mostramos um QR code para abrir o ZIGUI no celular.
 * - Já instalado (abrindo como app): o botão some.
 */
import { useSyncExternalStore } from "react";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: InstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // nós decidimos quando mostrar
    deferred = e as InstallPromptEvent;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    installed = true;
    deferred = null;
    emit();
  });
}

export type Platform = "ios" | "android" | "desktop";

export function platform(): Platform {
  const ua = navigator.userAgent;
  // iPadOS se apresenta como Mac, mas tem toque.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  if (/Android|Mobile/.test(ua)) return "android";
  return "desktop";
}

export function isStandalone(): boolean {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** Abre a janela nativa de instalação, se o navegador ofereceu uma. */
export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  const e = deferred;
  deferred = null;
  emit();
  await e.prompt();
  const { outcome } = await e.userChoice;
  return outcome === "accepted";
}

const snapshot = () => (installed || isStandalone() ? "installed" : deferred ? "ready" : "manual");

/** "installed" (esconder botão), "ready" (dá para abrir a janela nativa) ou "manual" (mostrar instruções). */
export function useInstallState(): "installed" | "ready" | "manual" {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    snapshot,
    () => "manual",
  );
}
