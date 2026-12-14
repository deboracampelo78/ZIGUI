import { MascotFace, Wordmark } from "../brand/Mascot";
import { useAuth } from "../session/userSession";
import { useSheet } from "./Sheets";
import { Avatar, PlanBadge } from "./ui";
import DownloadButton from "./DownloadButton";

/**
 * Topo: marca à esquerda; à direita o botão "Baixar no celular" (some quando já está instalado)
 * e, para quem já entrou com Google, o avatar + selo Free/Pro para abrir a conta.
 */
export default function TopBar() {
  const { user } = useAuth();
  const openSheet = useSheet();

  return (
    <header className="topbar">
      <span className="topbar__brand" aria-label="Zigui">
        <MascotFace size={30} title="" />
        <Wordmark height={22} />
      </span>
      <div className="topbar__actions">
        <DownloadButton />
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
