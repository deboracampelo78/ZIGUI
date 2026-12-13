import { MascotFace, Wordmark } from "../brand/Mascot";
import { platform, promptInstall, useInstallState } from "../install";
import { useAuth } from "../session/userSession";
import { useSheet } from "./Sheets";
import { Avatar, PlanBadge, tap } from "./ui";

/**
 * Topo: marca à esquerda; à direita o botão "Baixar no celular" (some quando já está instalado)
 * e, para quem já entrou com Google, o avatar + selo Free/Pro para abrir a conta.
 */
export default function TopBar() {
  const { user } = useAuth();
  const openSheet = useSheet();
  const install = useInstallState();

  async function download() {
    tap();
    // No celular com janela nativa disponível, instala direto; senão mostra o passo a passo / QR code.
    if (install === "ready" && platform() !== "desktop" && (await promptInstall())) return;
    openSheet({ kind: "install" });
  }

  return (
    <header className="topbar">
      <span className="topbar__brand" aria-label="Zigui">
        <MascotFace size={30} title="" />
        <Wordmark height={22} />
      </span>
      <div className="topbar__actions">
        {install !== "installed" && (
          <button className="download-btn" onClick={() => void download()}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <rect x="6" y="2.5" width="12" height="19" rx="3" fill="none" stroke="currentColor" strokeWidth="2" />
              <path d="M12 7v7m-3-3 3 3 3-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Baixar no celular
          </button>
        )}
        {user && (
          <button className="topbar__account" onClick={() => openSheet({ kind: "account" })} aria-label="Sua conta">
            <PlanBadge plan={user.plan} />
            <Avatar name={user.name} src={user.avatar} size={30} />
          </button>
        )}
      </div>
    </header>
  );
}
