import { MascotFace, Wordmark } from "../brand/Mascot";
import { useAuth } from "../session/userSession";
import { useSheet } from "./Sheets";
import { Avatar, PlanBadge } from "./ui";

/**
 * Topo discreto: marca à esquerda. Sem botão "Entrar": o login com Google continua existindo
 * (pelo recurso Pro), e quem já entrou vê o avatar + selo Free/Pro para abrir a conta.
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
      {user && (
        <button className="topbar__account" onClick={() => openSheet({ kind: "account" })} aria-label="Sua conta">
          <PlanBadge plan={user.plan} />
          <Avatar name={user.name} src={user.avatar} size={30} />
        </button>
      )}
    </header>
  );
}
