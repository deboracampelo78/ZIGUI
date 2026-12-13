import { useEffect, useState } from "react";
import QRCode from "qrcode";

import Mascot from "../brand/Mascot";
import { platform, promptInstall, useInstallState } from "../install";
import { tap } from "./ui";

/** Ícone "Compartilhar" do iPhone (quadrado com seta para cima). */
function ShareIcon() {
  return (
    <svg className="install__inline" viewBox="0 0 24 24" width="20" height="20" aria-label="Compartilhar">
      <path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M6 11H5v10h14V11h-1" fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Conteúdo da janela "Baixar no celular", conforme o aparelho. */
export default function InstallSheet({ onDone }: { onDone: () => void }) {
  const where = platform();
  const state = useInstallState();
  const [qr, setQr] = useState<string | null>(null);
  const url = window.location.origin;

  useEffect(() => {
    if (where !== "desktop") return;
    QRCode.toDataURL(url, { margin: 1, width: 400, color: { dark: "#2E2566", light: "#FFFFFF" } })
      .then(setQr)
      .catch(() => setQr(null));
  }, [where, url]);

  return (
    <>
      <Mascot mood="happy" size={84} className="sheet__mascot" title="Zigui comemorando" />
      <h2 className="sheet__title install__title">Leve o ZIGUI no celular</h2>
      <p className="muted install__lead">Fica na tela inicial como um app, abre na hora e funciona até sem internet.</p>

      {where === "desktop" && (
        <>
          <div className="install__qr">
            {qr ? <img src={qr} alt={`QR code para abrir ${url}`} width={200} height={200} /> : <p className="small muted">{url}</p>}
          </div>
          <ol className="install__steps">
            <li>Abra a <strong>câmera do celular</strong> e aponte para o código.</li>
            <li>Toque no link que aparecer.</li>
            <li>No ZIGUI, toque em <strong>Baixar no celular</strong>.</li>
          </ol>
          {state === "ready" && (
            <button className="btn btn--ghost btn--block" onClick={() => { tap(); void promptInstall().then(onDone); }}>
              Ou instalar neste computador
            </button>
          )}
        </>
      )}

      {where === "ios" && (
        <ol className="install__steps">
          <li>Abra este site no <strong>Safari</strong>.</li>
          <li>Toque em <strong>Compartilhar</strong> <ShareIcon /> na barra de baixo.</li>
          <li>Role e toque em <strong>Adicionar à Tela de Início</strong>.</li>
          <li>Toque em <strong>Adicionar</strong>. Pronto!</li>
        </ol>
      )}

      {where === "android" && (
        <ol className="install__steps">
          <li>Toque no menu <strong>⋮</strong> do navegador (no canto de cima).</li>
          <li>Toque em <strong>Instalar app</strong> ou <strong>Adicionar à tela inicial</strong>.</li>
          <li>Confirme. Pronto!</li>
        </ol>
      )}

      <button className="btn btn--block" onClick={onDone}>Entendi</button>
    </>
  );
}
