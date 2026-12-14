import { platform, promptInstall, useInstallState } from "../install";
import { useSheet } from "./Sheets";
import { tap } from "./ui";

/**
 * Ação do botão "Baixar no celular" (topo e fim do ZIGUI).
 * No celular com janela nativa disponível, instala direto; senão mostra o passo a passo / QR code.
 * `visible` é falso quando o app já está instalado.
 */
export function useDownloadApp() {
  const state = useInstallState();
  const openSheet = useSheet();

  async function download() {
    tap();
    if (state === "ready" && platform() !== "desktop" && (await promptInstall())) return;
    openSheet({ kind: "install" });
  }

  return { visible: state !== "installed", download };
}
