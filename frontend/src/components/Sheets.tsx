import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { errorText } from "../api";
import GoogleButton from "../session/GoogleButton";
import { useAuth } from "../session/userSession";
import Mascot from "../brand/Mascot";
import type { StateConfig } from "../zigui";
import InstallSheet from "./InstallSheet";
import ScenePicker from "./ScenePicker";
import ShareContentView from "./ShareSheet";
import { Avatar, PlanBadge } from "./ui";

type SheetRequest = (
  | { kind: "account" }
  | { kind: "pro"; feature: string }
  | { kind: "share"; config: StateConfig }
  | { kind: "install" }
  | { kind: "scene"; config: StateConfig; onPick: (scene: string) => void }
) & { onClose?: () => void };

const SheetContext = createContext<(req: SheetRequest) => void>(() => undefined);

/** Abre a janela de conta (login/perfil), a de recurso Pro (login → upgrade) ou a de enviar um ZIGUI. */
export const useSheet = () => useContext(SheetContext);

const sheetLabel = (req: SheetRequest) =>
  req.kind === "account" ? "Conta" : req.kind === "pro" ? req.feature : req.kind === "install" ? "Baixar no celular" : req.kind === "scene" ? "Escolha a cena" : "Enviar ZIGUI";

export function SheetProvider({ children }: { children: ReactNode }) {
  const [req, setReq] = useState<SheetRequest | null>(null);
  const reqRef = useRef(req);
  reqRef.current = req;
  const close = useCallback(() => {
    reqRef.current?.onClose?.();
    setReq(null);
  }, []);
  return (
    <SheetContext.Provider value={setReq}>
      {children}
      {req && (
        <Sheet onClose={close} label={sheetLabel(req)}>
          {req.kind === "account" && <AccountContent onDone={close} />}
          {req.kind === "pro" && <ProContent feature={req.feature} onDone={close} />}
          {req.kind === "share" && <ShareContentView config={req.config} />}
          {req.kind === "install" && <InstallSheet onDone={close} />}
          {req.kind === "scene" && (
            <ScenePicker
              config={req.config}
              onPick={(scene) => {
                setReq(null); // escolheu: fecha sem chamar onClose (não é "desistir")
                req.onPick(scene);
              }}
            />
          )}
        </Sheet>
      )}
    </SheetContext.Provider>
  );
}

function Sheet({ children, onClose, label }: { children: ReactNode; onClose: () => void; label: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-label={label}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose(); // clique fora do conteúdo
      }}
    >
      <div className="sheet__body">
        <button className="sheet__close" onClick={onClose} aria-label="Fechar">×</button>
        {children}
      </div>
    </dialog>
  );
}

function LoginPitch({ title, text, onDone }: { title: string; text: string; onDone: () => void }) {
  return (
    <>
      <Mascot mood="calm" size={88} className="sheet__mascot" title="Zigui" />
      <h2 className="sheet__title">{title}</h2>
      <p className="muted">{text}</p>
      <GoogleButton onSuccess={onDone} />
      <p className="small muted">Seus ZIGUIs deste aparelho vão junto para a sua conta. Nada se perde.</p>
    </>
  );
}

function AccountContent({ onDone }: { onDone: () => void }) {
  const { user, logout, deleteAccount } = useAuth();
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!user) {
    return (
      <LoginPitch
        title="Entrar com Google"
        text="Opcional. Entre para guardar seus ZIGUIs na nuvem, usar em outros aparelhos e acessar recursos Pro."
        onDone={onDone}
      />
    );
  }
  return (
    <>
      <div className="account">
        <Avatar name={user.name} src={user.avatar} size={56} />
        <div>
          <p className="account__name">{user.name} <PlanBadge plan={user.plan} /></p>
          <p className="small muted">{user.email}</p>
        </div>
      </div>
      <p className="small muted">Seus ZIGUIs estão sincronizados com a sua conta.</p>
      <button className="btn btn--ghost btn--block" onClick={() => logout().then(onDone)}>Sair</button>

      <details className="danger-zone">
        <summary>Excluir minha conta</summary>
        <p className="small">Apaga sua conta e todos os seus ZIGUIs da nuvem. Não pode ser desfeito.</p>
        <label htmlFor="confirm-delete" className="small">Digite <strong>EXCLUIR</strong> para confirmar</label>
        <input id="confirm-delete" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
        <button
          className="btn btn--danger btn--block"
          disabled={confirm !== "EXCLUIR"}
          onClick={() => deleteAccount().then(onDone, (e) => setError(errorText(e)))}
        >
          Excluir conta definitivamente
        </button>
        {error && <p className="error" role="alert">{error}</p>}
      </details>
    </>
  );
}

function ProContent({ feature, onDone }: { feature: string; onDone: () => void }) {
  const { isAuthenticated, plan } = useAuth();
  if (!isAuthenticated) {
    return (
      <LoginPitch
        title={`${feature} é um recurso Pro`}
        text="Entre com Google para começar. Depois você poderá ativar o Pro na sua conta."
        onDone={() => undefined /* continua aberto e mostra o passo de upgrade */}
      />
    );
  }
  if (plan === "pro") {
    return (
      <>
        <h2 className="sheet__title">{feature}</h2>
        <p className="muted">Você é Pro! Este recurso está sendo construído e aparece aqui em breve.</p>
        <button className="btn btn--block" onClick={onDone}>Ok</button>
      </>
    );
  }
  return (
    <>
      <Mascot mood="happy" size={88} className="sheet__mascot" title="Zigui comemorando" />
      <h2 className="sheet__title">Zigui Pro <PlanBadge plan="pro" /></h2>
      <p className="muted">
        O <strong>{feature}</strong> mostra quando e como você mais precisa de um respiro, a partir dos seus ZIGUIs.
      </p>
      <p className="muted">O plano Pro chega em breve. Seus ZIGUIs já estão sendo guardados para isso.</p>
      <button className="btn btn--block" onClick={onDone}>Entendi</button>
    </>
  );
}
