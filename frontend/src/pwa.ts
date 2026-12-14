/**
 * Atualização automática do app instalado.
 *
 * O ZIGUI funciona offline, então o navegador guarda uma cópia. Sem isto, a versão nova só
 * aparecia depois de fechar e abrir o app algumas vezes. Agora ele procura versão nova ao abrir,
 * sempre que a pessoa volta para ele e a cada 30 minutos; achando, instala e recarrega sozinho
 * (registerType "autoUpdate" no vite.config.ts).
 */
import { registerSW } from "virtual:pwa-register";

const CHECK_EVERY_MS = 30 * 60 * 1000;

registerSW({
  immediate: true,
  onRegisteredSW(_url, registration) {
    if (!registration) return;
    const check = () => {
      if (navigator.onLine) void registration.update().catch(() => undefined);
    };
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") check();
    });
    window.setInterval(check, CHECK_EVERY_MS);
  },
});
