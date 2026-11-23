import { useEffect, useRef, useState } from "react";

import { errorText } from "../api";
import { useAuth } from "./userSession";

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;

/** Botão oficial "Entrar com Google" (Google Identity Services), ligado ao login já existente. */
export default function GoogleButton({ onSuccess }: { onSuccess?: () => void }) {
  const { loginWithGoogle } = useAuth();
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;

  useEffect(() => {
    if (!CLIENT_ID) return;
    let tries = 0;
    // O script do Google carrega de forma assíncrona: espera ficar disponível.
    const timer = window.setInterval(() => {
      tries += 1;
      const gsi = window.google?.accounts.id;
      if (gsi && ref.current) {
        window.clearInterval(timer);
        gsi.initialize({
          client_id: CLIENT_ID,
          ux_mode: "popup",
          callback: async ({ credential }) => {
            setBusy(true);
            setError(null);
            try {
              await loginWithGoogle(credential);
              onSuccessRef.current?.();
            } catch (e) {
              setError(errorText(e));
            } finally {
              setBusy(false);
            }
          },
        });
        gsi.renderButton(ref.current, {
          theme: "filled_black", size: "large", shape: "pill", text: "continue_with", width: 260, locale: "pt-BR",
        });
      } else if (tries > 100) {
        window.clearInterval(timer);
        setError("Não foi possível carregar o login do Google. Verifique sua conexão.");
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [loginWithGoogle]);

  if (!CLIENT_ID) {
    return <p className="error">Login com Google não configurado (VITE_GOOGLE_CLIENT_ID em frontend/.env).</p>;
  }
  return (
    <div className="google-btn" aria-busy={busy}>
      <div ref={ref} />
      {busy && <p className="muted small">Entrando…</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
